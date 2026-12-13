import {
  BasicResponseDto,
  StreamystatsItemDetails,
  streamystatsItemDetailsSchema,
  streamystatsWatchlistItemIdsResponseSchema,
  streamystatsWatchlistsResponseSchema,
} from '@maintainerr/contracts';
import { Injectable } from '@nestjs/common';
import { isAxiosError } from 'axios';
import { assertApiKey, connectionTestConfig } from '../lib/connectionTest';
import { SettingsDataService } from '../../../modules/settings/settings-data.service';
import {
  formatConnectionFailureMessage,
  logConnectionTestError,
} from '../../../utils/connection-error';
import {
  MaintainerrLogger,
  MaintainerrLoggerFactory,
} from '../../logging/logs.service';
import cacheManager from '../lib/cache';
import {
  STREAMYSTATS_CACHE_ID,
  WATCHLIST_HTTP_TTL_S,
  WATCHLIST_MEMBERSHIP_CACHE_KEY,
} from './streamystats-api.constants';
import { StreamystatsApi } from './helpers/streamystats-api.helper';

interface StreamystatsVersionInfo {
  currentVersion: string;
  latestVersion: string;
  hasUpdate: boolean;
  buildTime: number;
}

interface StreamystatsServer {
  id: number;
  url?: string | null;
  name?: string | null;
}

/**
 * Public-watchlist membership for the configured Jellyfin server: for each
 * Jellyfin item ID, the owner Jellyfin user IDs whose public lists contain it.
 */
export interface StreamystatsWatchlistMembership {
  ownersByItemId: Record<string, string[]>;
}

@Injectable()
export class StreamystatsApiService {
  api: StreamystatsApi | undefined;
  private resolvedServerId: number | null = null;

  constructor(
    private readonly settings: SettingsDataService,
    private readonly logger: MaintainerrLogger,
    private readonly loggerFactory: MaintainerrLoggerFactory,
  ) {
    logger.setContext(StreamystatsApiService.name);
  }

  public init() {
    // Always clear cached client + resolved serverId so consumers don't
    // operate against stale Streamystats URL or stale Jellyfin credentials
    // after any settings change.
    this.api = undefined;
    this.resolvedServerId = null;
    cacheManager
      .getCache(STREAMYSTATS_CACHE_ID)
      ?.data.del(WATCHLIST_MEMBERSHIP_CACHE_KEY);

    if (!this.settings.streamystats_url || !this.settings.jellyfin_api_key) {
      return;
    }

    this.api = new StreamystatsApi(
      {
        url: this.settings.streamystats_url,
        apiKey: this.settings.jellyfin_api_key,
      },
      this.loggerFactory.createLogger(),
    );
  }

  public async getItemDetails(
    itemId: string,
    options?: { fresh?: boolean },
  ): Promise<StreamystatsItemDetails | null> {
    // /api/get-item-details/[itemId] only accepts the internal Streamystats
    // serverId (not serverName/serverUrl). Resolve it via /api/servers once
    // and cache for subsequent calls.
    const serverId = await this.resolveServerId();
    if (serverId == null) {
      this.logger.warn(
        'Skipping Streamystats item details: could not resolve Streamystats serverId for the configured Jellyfin server.',
      );
      return null;
    }

    try {
      const path = `/api/get-item-details/${itemId}`;
      const config = { params: { serverId: String(serverId) } };
      const raw = options?.fresh
        ? await this.api.getWithoutCache<unknown>(path, config)
        : await this.api.get<unknown>(path, config);
      if (raw == null) {
        return null;
      }

      const parsed = streamystatsItemDetailsSchema.safeParse(raw);
      if (!parsed.success) {
        this.logger.warn(
          'Streamystats item details payload did not match expected schema',
        );
        this.logger.debug(parsed.error);
        return null;
      }
      return parsed.data;
    } catch (error) {
      this.logger.log("Couldn't fetch Streamystats item details");
      this.logger.debug(error);
      return null;
    }
  }

  /**
   * Resolve which public Streamystats watchlists each Jellyfin item belongs to.
   * Returns null when it can't be determined (not configured or unreachable)
   * so callers can skip rather than treat absence as "not watchlisted".
   *
   * The watchlist endpoints authenticate via Jellyfin's MediaBrowser token
   * scheme - unlike the item-details endpoint, the `Bearer` header is rejected
   * - so each call overrides the Authorization header accordingly.
   */
  public async getWatchlistMembership(): Promise<StreamystatsWatchlistMembership | null> {
    if (!this.api || !this.settings.jellyfin_api_key) {
      return null;
    }

    // Reuse the snapshot built earlier in this rule-group run. The shared
    // Streamystats cache is flushed between runs, so this is rebuilt each run.
    const cache = cacheManager.getCache(STREAMYSTATS_CACHE_ID)?.data;
    const cached = cache?.get<StreamystatsWatchlistMembership>(
      WATCHLIST_MEMBERSHIP_CACHE_KEY,
    );
    if (cached) {
      return cached;
    }

    const config = {
      headers: { Authorization: this.mediaBrowserAuthHeader() },
    };

    try {
      const watchlists = await this.api.get<unknown>(
        '/api/watchlists',
        config,
        WATCHLIST_HTTP_TTL_S,
      );
      // The HTTP helper swallows request failures and returns undefined; treat
      // that as transient (skip) rather than a schema mismatch.
      if (watchlists == null) {
        return null;
      }

      const parsed = streamystatsWatchlistsResponseSchema.safeParse(watchlists);
      if (!parsed.success) {
        this.logger.warn(
          'Streamystats watchlists payload did not match expected schema',
        );
        this.logger.debug(parsed.error);
        return null;
      }

      const ownersByItemId: Record<string, string[]> = {};
      for (const watchlist of parsed.data.data) {
        const detail = await this.api.get<unknown>(
          `/api/watchlists/${watchlist.id}`,
          { ...config, params: { format: 'ids' } },
          WATCHLIST_HTTP_TTL_S,
        );
        // A failed read (undefined, as above) leaves the membership unknown:
        // skip rather than read the list's items as on no list.
        if (detail == null) {
          return null;
        }
        const detailParsed =
          streamystatsWatchlistItemIdsResponseSchema.safeParse(detail);
        if (!detailParsed.success) {
          this.logger.debug(
            `Skipping Streamystats watchlist "${watchlist.name ?? watchlist.id}": unexpected item payload`,
          );
          continue;
        }

        for (const itemId of detailParsed.data.data.items) {
          const owners = (ownersByItemId[itemId] ??= []);
          if (!owners.includes(watchlist.userId)) {
            owners.push(watchlist.userId);
          }
        }
      }

      const value: StreamystatsWatchlistMembership = { ownersByItemId };
      cache?.set(WATCHLIST_MEMBERSHIP_CACHE_KEY, value);
      return value;
    } catch (error) {
      this.logger.log("Couldn't fetch Streamystats watchlists");
      this.logger.debug(error);
      return null;
    }
  }

  private mediaBrowserAuthHeader(
    apiKey = this.settings.jellyfin_api_key,
  ): string {
    return `MediaBrowser Token="${apiKey}"`;
  }

  public async testConnection(
    params: ConstructorParameters<typeof StreamystatsApi>[0],
  ): Promise<BasicResponseDto> {
    const api = new StreamystatsApi(
      { url: params.url },
      this.loggerFactory.createLogger(),
    );

    try {
      assertApiKey(params.apiKey);
      const config = connectionTestConfig();
      const response = await api.getRawWithoutCache<StreamystatsVersionInfo>(
        '/api/version',
        config,
      );

      const version = response?.data?.currentVersion;
      if (!version) {
        throw new Error(
          'Unexpected response from Streamystats. Verify the URL points to a Streamystats instance.',
        );
      }

      const watchlists = await api
        .getRawWithoutCache<unknown>('/api/watchlists', {
          ...config,
          headers: {
            Authorization: this.mediaBrowserAuthHeader(params.apiKey),
          },
        })
        .catch((error: unknown) => {
          // Before v2.18.1, Streamystats accepts only Jellyfin user tokens here,
          // so a valid server API key is rejected too.
          if (isAxiosError(error) && error.response?.status === 401) {
            throw new Error(
              'Streamystats rejected the Jellyfin API key. It needs Streamystats v2.18.1 or newer (images on ghcr.io), connected to this Jellyfin server.',
            );
          }
          throw error;
        });
      if (
        !streamystatsWatchlistsResponseSchema.safeParse(watchlists.data).success
      ) {
        throw new Error('Unexpected response');
      }

      return {
        status: 'OK',
        code: 1,
        message: version,
      };
    } catch (error) {
      logConnectionTestError(this.logger, 'Streamystats', error);

      return {
        status: 'NOK',
        code: 0,
        message: formatConnectionFailureMessage(
          error,
          'Failed to connect to Streamystats. Verify URL and that the service is running.',
        ),
      };
    }
  }

  public async getResolvedServerId(): Promise<number | null> {
    return this.resolveServerId();
  }

  private async resolveServerId(): Promise<number | null> {
    if (this.resolvedServerId != null) {
      return this.resolvedServerId;
    }
    if (!this.api) {
      return null;
    }

    try {
      const servers =
        await this.api.getWithoutCache<StreamystatsServer[]>('/api/servers');
      if (!Array.isArray(servers)) {
        return null;
      }

      const targetName = this.settings.jellyfin_server_name?.toLowerCase();
      const targetUrl = this.settings.jellyfin_url?.replace(/\/+$/, '');

      // Match by URL first (more unique than name, which can collide).
      // Fall back to name only when no URL match exists.
      const byUrl = targetUrl
        ? servers.find(
            (server) => server.url?.replace(/\/+$/, '') === targetUrl,
          )
        : undefined;
      const match =
        byUrl ??
        (targetName
          ? servers.find((server) => server.name?.toLowerCase() === targetName)
          : undefined);

      if (match) {
        this.resolvedServerId = match.id;
        return match.id;
      }
    } catch (error) {
      this.logger.debug(error);
    }
    return null;
  }
}
