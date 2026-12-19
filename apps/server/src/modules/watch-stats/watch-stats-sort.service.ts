import {
  compareNumericWithTitleFallback,
  MediaItem,
  MediaItemType,
  MediaServerType,
  MediaSortOrder,
  PagedResult,
  WatchStatsSortField,
} from '@maintainerr/contracts';
import {
  BadGatewayException,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { chunk } from 'lodash';
import { readWholeLibrary } from '../api/media-server/library-contents.util';
import { MediaItemEnrichmentService } from '../api/media-server/media-item-enrichment.service';
import { MediaServerFactory } from '../api/media-server/media-server.factory';
import { StreamystatsApiService } from '../api/streamystats-api/streamystats-api.service';
import {
  keepPlaysOfShowOrSeason,
  TracearrApiService,
  TracearrHistoryIndex,
} from '../api/tracearr-api/tracearr-api.service';
import { CollectionsService } from '../collections/collections.service';
import { MaintainerrLogger } from '../logging/logs.service';
import { SettingsDataService } from '../settings/settings-data.service';

// Streamystats answers one item per request, so its totals are kept: later
// pages reuse them, and sorting a listing again from the top re-reads the ones
// older than this.
const STREAMYSTATS_TOTALS_TTL_MS = 5 * 60_000;
const STREAMYSTATS_CONCURRENCY = 4;

interface Totals {
  plays: number;
  // Milliseconds from Tracearr, seconds from Streamystats. A ranking only ever
  // compares totals of one source.
  watchTime: number;
}

export interface WatchStatsSortQuery {
  sort: WatchStatsSortField;
  sortOrder: MediaSortOrder;
  offset: number;
  limit: number;
}

/**
 * Undefined when the plays cannot be told, as in the Tracearr rule getter: an
 * item added before Tracearr's history starts is not proven unplayed.
 */
const tracearrTotals = (
  index: TracearrHistoryIndex,
  item: MediaItem,
): Totals | undefined => {
  const plays =
    item.type === 'movie' || item.type === 'episode'
      ? (index.rowsByRatingKey.get(item.id) ?? [])
      : keepPlaysOfShowOrSeason(
          index.rowsByShowRatingKey.get(
            (item.type === 'show' ? item.id : item.parentId) ?? '',
          ) ?? [],
          item,
        );
  if (
    !plays ||
    (plays.length === 0 &&
      !(item.addedAt?.getTime() >= index.earliestStartedAt))
  ) {
    return undefined;
  }

  return {
    plays: plays.length,
    watchTime: plays.reduce(
      (total, play) => total + (play.duration_ms ?? 0),
      0,
    ),
  };
};

/**
 * Pages of a library, collection or exclusion list ranked by a statistics
 * service's plays or watch time, for the views that browse them.
 */
@Injectable()
export class WatchStatsSortService {
  private streamystatsReads: {
    api?: StreamystatsApiService['api'];
    byId: Map<string, { totals?: Totals; readAt: number }>;
  } = { byId: new Map() };

  constructor(
    private readonly mediaServerFactory: MediaServerFactory,
    private readonly enrichment: MediaItemEnrichmentService,
    private readonly collections: CollectionsService,
    private readonly tracearr: TracearrApiService,
    private readonly streamystats: StreamystatsApiService,
    private readonly settings: SettingsDataService,
    private readonly logger: MaintainerrLogger,
  ) {
    logger.setContext(WatchStatsSortService.name);
  }

  async getLibraryPage(
    libraryId: string,
    type: MediaItemType | undefined,
    query: WatchStatsSortQuery,
  ): Promise<PagedResult<MediaItem>> {
    this.assertSourceConfigured(query.sort);
    const mediaServer = await this.mediaServerFactory.getService();
    const items = await readWholeLibrary(
      mediaServer,
      libraryId,
      type,
      `${query.sort}.${query.sortOrder}`,
      this.logger,
    );
    const ranked = await this.rank(items, (item) => item, query);

    return {
      items: await this.enrichment.enrichItems(
        ranked.slice(query.offset, query.offset + query.limit),
      ),
      totalSize: ranked.length,
      offset: query.offset,
      limit: query.limit,
    };
  }

  async getCollectionMediaPage(
    collectionId: number,
    query: WatchStatsSortQuery,
  ) {
    this.assertSourceConfigured(query.sort);
    // A media-side sort hydrates the whole collection before paging it.
    const all =
      await this.collections.getCollectionMediaWithServerDataAndPaging(
        collectionId,
        { size: Number.MAX_SAFE_INTEGER, sort: 'title', sortOrder: 'asc' },
      );
    return this.rankPage(all, query);
  }

  async getExclusionsPage(collectionId: number, query: WatchStatsSortQuery) {
    this.assertSourceConfigured(query.sort);
    const all =
      await this.collections.getCollectionExclusionsWithServerDataAndPaging(
        collectionId,
        { size: Number.MAX_SAFE_INTEGER, sort: 'title', sortOrder: 'asc' },
      );
    return this.rankPage(all, query);
  }

  private assertSourceConfigured(sort: WatchStatsSortField): void {
    if (sort.startsWith('tracearr')) {
      if (!this.tracearr.api) {
        throw new NotFoundException('Tracearr is not configured');
      }
    } else if (
      !this.streamystats.api ||
      this.settings.media_server_type !== MediaServerType.JELLYFIN
    ) {
      throw new NotFoundException(
        'Streamystats is not configured for the active media server',
      );
    }
  }

  private async rankPage<T extends { mediaData?: MediaItem }>(
    all: { items: T[] } | undefined,
    query: WatchStatsSortQuery,
  ): Promise<{ totalSize: number; items: T[] }> {
    if (!all) {
      throw new ServiceUnavailableException('The listing could not be read');
    }

    const ranked = await this.rank(
      all.items.filter((row) => row.mediaData),
      (row) => row.mediaData,
      query,
    );
    return {
      totalSize: ranked.length,
      items: ranked.slice(query.offset, query.offset + query.limit),
    };
  }

  /** The first page re-reads the source, so the pages after it rank alike. */
  private async rank<T>(
    rows: T[],
    mediaOf: (row: T) => MediaItem,
    { sort, sortOrder, offset }: WatchStatsSortQuery,
  ): Promise<T[]> {
    const items = rows.map(mediaOf);
    const totals = sort.startsWith('tracearr')
      ? await this.readTracearrTotals(items, offset === 0)
      : await this.readStreamystatsTotals(items, offset === 0);
    const metric: keyof Totals = sort.endsWith('WatchTime')
      ? 'watchTime'
      : 'plays';

    return [...rows].sort((left, right) =>
      compareNumericWithTitleFallback(
        mediaOf(left),
        mediaOf(right),
        (item) => totals.get(item.id)?.[metric],
        sortOrder === 'desc' ? -1 : 1,
      ),
    );
  }

  private async readTracearrTotals(
    items: MediaItem[],
    refresh: boolean,
  ): Promise<Map<string, Totals | undefined>> {
    // One history sweep answers every item; it only reads what is new since
    // the last one.
    if (refresh || !this.tracearr.getHistoryIndex()) {
      await this.tracearr.prefetchHistory();
    }
    const index = this.tracearr.getHistoryIndex();
    if (!index) {
      throw new BadGatewayException('Tracearr history could not be read');
    }

    return new Map(items.map((item) => [item.id, tracearrTotals(index, item)]));
  }

  private async readStreamystatsTotals(
    items: MediaItem[],
    refresh: boolean,
  ): Promise<Map<string, Totals | undefined>> {
    const api = this.streamystats.api;
    // Checked once here: every item read needs it, and would warn without it.
    if ((await this.streamystats.getResolvedServerId()) == null) {
      throw new BadGatewayException(
        'Streamystats has no server matching the configured Jellyfin server',
      );
    }

    if (this.streamystatsReads.api !== api) {
      this.streamystatsReads = { api, byId: new Map() };
    }
    const { byId } = this.streamystatsReads;
    const now = Date.now();
    if (refresh) {
      for (const [id, read] of byId) {
        if (now - read.readAt > STREAMYSTATS_TOTALS_TTL_MS) {
          byId.delete(id);
        }
      }
    }

    const unread = items.filter((item) => !byId.has(item.id));
    for (const batch of chunk(unread, STREAMYSTATS_CONCURRENCY)) {
      await Promise.all(
        batch.map(async (item) => {
          // A season holds no session of its own, so it has no total to
          // rank by, as in the Streamystats rule getter. Fresh reads keep
          // a whole library out of the shared, bounded response cache.
          const details =
            item.type === 'season'
              ? null
              : await this.streamystats.getItemDetails(item.id, {
                  fresh: true,
                });
          byId.set(item.id, {
            readAt: now,
            totals: details
              ? {
                  plays: details.totalViews,
                  watchTime: details.totalWatchTime,
                }
              : undefined,
          });
        }),
      );
    }

    return new Map(items.map((item) => [item.id, byId.get(item.id)?.totals]));
  }
}
