import {
  compareNumericWithTitleFallback,
  MediaItem,
  MediaItemType,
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
import { readWholeLibrary } from '../api/media-server/library-contents.util';
import { MediaItemEnrichmentService } from '../api/media-server/media-item-enrichment.service';
import { MediaServerFactory } from '../api/media-server/media-server.factory';
import {
  keepPlaysOfShowOrSeason,
  TracearrApiService,
  TracearrHistoryIndex,
} from '../api/tracearr-api/tracearr-api.service';
import { CollectionsService } from '../collections/collections.service';
import { MaintainerrLogger } from '../logging/logs.service';

interface Totals {
  plays: number;
  /** Milliseconds. */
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
 * Pages of a library, collection or exclusion list ranked by Tracearr's plays
 * or watch time, for the views that browse them.
 */
@Injectable()
export class WatchStatsSortService {
  constructor(
    private readonly mediaServerFactory: MediaServerFactory,
    private readonly enrichment: MediaItemEnrichmentService,
    private readonly collections: CollectionsService,
    private readonly tracearr: TracearrApiService,
    private readonly logger: MaintainerrLogger,
  ) {
    logger.setContext(WatchStatsSortService.name);
  }

  async getLibraryPage(
    libraryId: string,
    type: MediaItemType | undefined,
    query: WatchStatsSortQuery,
  ): Promise<PagedResult<MediaItem>> {
    this.assertConfigured();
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
    this.assertConfigured();
    // A media-side sort hydrates the whole collection before paging it.
    const all =
      await this.collections.getCollectionMediaWithServerDataAndPaging(
        collectionId,
        { size: Number.MAX_SAFE_INTEGER, sort: 'title', sortOrder: 'asc' },
      );
    return this.rankPage(all, query);
  }

  async getExclusionsPage(collectionId: number, query: WatchStatsSortQuery) {
    this.assertConfigured();
    const all =
      await this.collections.getCollectionExclusionsWithServerDataAndPaging(
        collectionId,
        { size: Number.MAX_SAFE_INTEGER, sort: 'title', sortOrder: 'asc' },
      );
    return this.rankPage(all, query);
  }

  private assertConfigured(): void {
    if (!this.tracearr.api) {
      throw new NotFoundException('Tracearr is not configured');
    }
  }

  private async rankPage<T extends { mediaData?: MediaItem }>(
    all: { items: T[] } | undefined,
    query: WatchStatsSortQuery,
  ): Promise<{ totalSize: number; items: T[] }> {
    if (!all) {
      throw new ServiceUnavailableException('The listing could not be read');
    }

    // A row the media server no longer answers for has nothing to rank by,
    // but stays listed, last: an exclusion of a movie that is gone must still
    // be found to be removed.
    const ranked = [
      ...(await this.rank(
        all.items.filter((row) => row.mediaData),
        (row) => row.mediaData,
        query,
      )),
      ...all.items.filter((row) => !row.mediaData),
    ];
    return {
      totalSize: ranked.length,
      items: ranked.slice(query.offset, query.offset + query.limit),
    };
  }

  /** The first page re-reads the history, so the pages after it rank alike. */
  private async rank<T>(
    rows: T[],
    mediaOf: (row: T) => MediaItem,
    { sort, sortOrder, offset }: WatchStatsSortQuery,
  ): Promise<T[]> {
    const totals = await this.readTracearrTotals(
      rows.map(mediaOf),
      offset === 0,
    );
    const metric: keyof Totals =
      sort === 'tracearrWatchTime' ? 'watchTime' : 'plays';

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
}
