import { BasicResponseDto } from '@maintainerr/contracts';
import { Injectable } from '@nestjs/common';
import { connectionTestConfig } from '../lib/connectionTest';
import { SettingsDataService } from '../../../modules/settings/settings-data.service';
import {
  formatConnectionFailureMessage,
  logConnectionTestError,
} from '../../../utils/connection-error';
import {
  MaintainerrLogger,
  MaintainerrLoggerFactory,
} from '../../logging/logs.service';
import {
  createDownloadClient,
  DownloadClientConnection,
} from './download-client.factory';
import {
  DownloadClient,
  DownloadClientTorrent,
} from './download-client.interface';

/**
 * Seed-time floor for a download the client does not limit. The fallback ratio
 * alone lets a tracker's seed-time rule be broken the moment the ratio is met,
 * so both must hold before such a download is removed.
 */
const FALLBACK_SEEDING_HOURS = 23;

/**
 * Seed time after which such a download is removed at any ratio, so one that
 * nobody downloads does not seed forever. 14 days is the seed-time rule
 * trackers have reported (#3678, https://features.maintainerr.info/posts/259).
 */
const FALLBACK_MAX_SEEDING_DAYS = 14;

/**
 * Talks to the configured download client to clean up completed downloads for
 * media Radarr/Sonarr removes. Client-specific behavior lives behind the
 * DownloadClient contract.
 */
@Injectable()
export class DownloadClientApiService {
  api: DownloadClient | undefined;

  constructor(
    private readonly settings: SettingsDataService,
    private readonly logger: MaintainerrLogger,
    private readonly loggerFactory: MaintainerrLoggerFactory,
  ) {
    logger.setContext(DownloadClientApiService.name);
  }

  public init() {
    // Clear the cached client on every settings change so we never act against
    // a stale URL or stale credentials.
    this.api = undefined;

    if (!this.settings.download_client_url) {
      return;
    }

    this.api = createDownloadClient(
      {
        type: this.settings.download_client_type,
        url: this.settings.download_client_url,
        username: this.settings.download_client_username,
        password: this.settings.download_client_password,
        apiKey: this.settings.download_client_api_key,
      },
      this.loggerFactory.createLogger(),
    );
  }

  public async testConnection(
    params: DownloadClientConnection,
  ): Promise<BasicResponseDto> {
    const api = createDownloadClient(params, this.loggerFactory.createLogger());

    try {
      const version = await api.getVersion(connectionTestConfig());

      if (!version) {
        throw new Error(
          'Unexpected response from the download client. Verify the URL points to the selected client API.',
        );
      }

      return { status: 'OK', code: 1, message: version };
    } catch (error) {
      logConnectionTestError(this.logger, 'Download client', error);

      return {
        status: 'NOK',
        code: 0,
        message: formatConnectionFailureMessage(
          error,
          'Failed to connect to the download client. Verify URL and credentials.',
        ),
      };
    }
  }

  /**
   * Remove the completed downloads identified by the given download-client ids
   * (Radarr/Sonarr `downloadId`s - for a torrent client these are infohashes).
   * No-op when no download client is configured. Best-effort: each download is
   * handled independently and a failure never throws into the caller - the
   * media has already been deleted from the *arr at this point, so this cleanup
   * is a side effect.
   *
   * Whether a download has finished seeding is decided by the download client's
   * own ratio / seed-time limits. Only when the client enforces no limit do
   * Maintainerr's fallbacks apply.
   *
   * Cross-seed protection (inspired by qbit_manage): when deleting data, a
   * download whose content path is shared by another download is removed
   * entry-only (data kept), so cross-seeded downloads keep working.
   */
  public async removeDownloads(downloadIds: string[]): Promise<void> {
    if (!this.api || downloadIds.length === 0) {
      return;
    }

    const fallbackRatio = this.settings.download_client_fallback_ratio ?? 0.5;
    const deleteData = this.settings.download_client_delete_data ?? true;

    // Only needed when we'd delete data; one list read, reused for every hash.
    const contentPathCounts = deleteData
      ? await this.getContentPathCounts()
      : null;

    const seen = new Set<string>();
    for (const downloadId of downloadIds) {
      const hash = downloadId?.trim().toLowerCase();
      if (!hash || seen.has(hash)) {
        continue;
      }
      seen.add(hash);

      try {
        const torrent = await this.api.getTorrentByHash(hash);
        if (!torrent) {
          // Not in the download client (already removed, a different client, or
          // a manual import that never had a download) - nothing to clean up.
          continue;
        }

        if (!this.shouldRemove(torrent, fallbackRatio)) {
          this.logger.log(
            torrent.reachedSeedingGoal === false
              ? `Keeping download '${torrent.name}' seeding: its download-client seeding goal isn't met yet`
              : `Keeping download '${torrent.name}' seeding: the download client enforces no limit, and at ratio ${torrent.ratio} after ${(torrent.seedingTime / 3600).toFixed(1)}h it meets neither fallback (ratio ${fallbackRatio} after ${FALLBACK_SEEDING_HOURS}h, or ${FALLBACK_MAX_SEEDING_DAYS} days at any ratio). This check only runs when media is deleted.`,
          );
          continue;
        }

        const isCrossSeeded =
          deleteData &&
          !!torrent.content_path &&
          (contentPathCounts?.get(torrent.content_path) ?? 0) > 1;
        const deleteDataForThis = deleteData && !isCrossSeeded;

        await this.api.deleteTorrents([hash], deleteDataForThis);

        if (isCrossSeeded) {
          this.logger.log(
            `Removed download '${torrent.name}' but kept its data: another download is cross-seeding the same files (${torrent.content_path})`,
          );
        } else {
          this.logger.log(
            `Removed download '${torrent.name}' from the download client${
              deleteDataForThis ? ' (including downloaded data)' : ''
            }`,
          );
        }
      } catch (error) {
        this.logger.warn(
          `Failed to remove download with hash ${hash} from the download client`,
        );
        this.logger.debug(error);
      }
    }
  }

  /**
   * Count how many downloads share each content path, so cross-seeded data is
   * never deleted out from under another download. Best-effort: on failure we
   * return an empty map and fall back to the user's delete-data setting.
   */
  private async getContentPathCounts(): Promise<Map<string, number>> {
    const counts = new Map<string, number>();
    try {
      const torrents = (await this.api?.getTorrents()) ?? [];
      for (const torrent of torrents) {
        const path = torrent.content_path?.trim();
        if (!path) {
          continue;
        }
        counts.set(path, (counts.get(path) ?? 0) + 1);
      }
    } catch (error) {
      this.logger.warn(
        'Could not read the download list for cross-seed detection; proceeding with the configured delete-data setting',
      );
      this.logger.debug(error);
    }
    return counts;
  }

  /**
   * Defer to the download client's own seeding goal; only when it enforces no
   * limit (`reachedSeedingGoal === null`) apply Maintainerr's fallbacks: the
   * fallback ratio after the seed-time floor, or any ratio after the maximum
   * seed time. The client normalizes an unbounded ratio to Infinity, so a
   * plain `>=` covers that case too.
   */
  private shouldRemove(
    torrent: DownloadClientTorrent,
    fallbackRatio: number,
  ): boolean {
    if (torrent.reachedSeedingGoal !== null) {
      return torrent.reachedSeedingGoal;
    }
    return (
      torrent.seedingTime >= FALLBACK_MAX_SEEDING_DAYS * 86400 ||
      (torrent.ratio >= fallbackRatio &&
        torrent.seedingTime >= FALLBACK_SEEDING_HOURS * 3600)
    );
  }
}
