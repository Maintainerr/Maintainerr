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
} from '@nestjs/common';
import { readWholeLibrary } from '../api/media-server/library-contents.util';
import { MediaItemEnrichmentService } from '../api/media-server/media-item-enrichment.service';
import { MediaServerFactory } from '../api/media-server/media-server.factory';
import {
  keepPlaysOfShowOrSeason,
  TracearrApiService,
  TracearrHistoryIndex,
} from '../api/tracearr-api/tracearr-api.service';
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
 * Pages of a library ranked by Tracearr's plays or watch time, for the
 * Overview.
 */
@Injectable()
export class WatchStatsSortService {
  constructor(
    private readonly mediaServerFactory: MediaServerFactory,
    private readonly enrichment: MediaItemEnrichmentService,
    private readonly tracearr: TracearrApiService,
    private readonly logger: MaintainerrLogger,
  ) {
    logger.setContext(WatchStatsSortService.name);
  }

  async getLibraryPage(
    libraryId: string,
    type: MediaItemType | undefined,
    { sort, sortOrder, offset, limit }: WatchStatsSortQuery,
  ): Promise<PagedResult<MediaItem>> {
    if (!this.tracearr.api) {
      throw new NotFoundException('Tracearr is not configured');
    }
    const mediaServer = await this.mediaServerFactory.getService();
    const items = await readWholeLibrary(
      mediaServer,
      libraryId,
      type,
      `${sort}.${sortOrder}`,
      this.logger,
    );
    // The first page re-reads the history, so the pages after it rank alike.
    const totals = await this.readTracearrTotals(items, offset === 0);
    const metric: keyof Totals =
      sort === 'tracearrWatchTime' ? 'watchTime' : 'plays';
    const ranked = [...items].sort((left, right) =>
      compareNumericWithTitleFallback(
        left,
        right,
        (item) => totals.get(item.id)?.[metric],
        sortOrder === 'desc' ? -1 : 1,
      ),
    );

    return {
      items: await this.enrichment.enrichItems(
        ranked.slice(offset, offset + limit),
      ),
      totalSize: ranked.length,
      offset,
      limit,
    };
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
