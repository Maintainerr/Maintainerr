import {
  MediaItem,
  TracearrHistoryItem,
  WatchStatsSortField,
} from '@maintainerr/contracts';
import { BadGatewayException, NotFoundException } from '@nestjs/common';
import { createMediaItem } from '../../../test/utils/data';
import { MediaItemEnrichmentService } from '../api/media-server/media-item-enrichment.service';
import { MediaServerFactory } from '../api/media-server/media-server.factory';
import { IMediaServerService } from '../api/media-server/media-server.interface';
import {
  TracearrApiService,
  TracearrHistoryIndex,
} from '../api/tracearr-api/tracearr-api.service';
import { MaintainerrLogger } from '../logging/logs.service';
import { WatchStatsSortService } from './watch-stats-sort.service';

const HISTORY_START = new Date('2026-01-01T00:00:00.000Z');

const play = (
  id: string,
  properties: Partial<TracearrHistoryItem>,
): TracearrHistoryItem =>
  ({
    id,
    started_at: HISTORY_START.toISOString(),
    duration_ms: 1000,
    ...properties,
  }) as TracearrHistoryItem;

const historyIndex = (plays: TracearrHistoryItem[]): TracearrHistoryIndex => {
  const index: TracearrHistoryIndex = {
    rowsById: new Map(plays.map((row) => [row.id, row])),
    rowsByRatingKey: new Map(),
    rowsByShowRatingKey: new Map(),
    rowsByMovie: new Map(),
    earliestStartedAt: HISTORY_START.getTime(),
    unfinishedChainIds: new Set(),
  };
  for (const row of plays) {
    for (const [map, key] of [
      [index.rowsByRatingKey, row.rating_key],
      [index.rowsByShowRatingKey, row.grandparent_rating_key],
    ] as const) {
      if (key) {
        map.set(key, [...(map.get(key) ?? []), row]);
      }
    }
  }
  return index;
};

const item = (
  id: string,
  type: MediaItem['type'],
  addedAt: string,
  properties: Partial<MediaItem> = {},
) =>
  createMediaItem({
    id,
    type,
    title: `Item ${id}`,
    addedAt: new Date(addedAt),
    ...properties,
  });

describe('WatchStatsSortService', () => {
  let mediaServer: jest.Mocked<IMediaServerService>;
  let tracearr: jest.Mocked<TracearrApiService>;
  let service: WatchStatsSortService;

  beforeEach(() => {
    mediaServer = {
      getLibraryContents: jest.fn(),
    } as unknown as jest.Mocked<IMediaServerService>;
    tracearr = {
      api: {},
      getHistoryIndex: jest.fn(),
      prefetchHistory: jest.fn().mockResolvedValue(undefined),
    } as unknown as jest.Mocked<TracearrApiService>;

    service = new WatchStatsSortService(
      {
        getService: jest.fn().mockResolvedValue(mediaServer),
      } as unknown as MediaServerFactory,
      {
        enrichItems: jest.fn(async (items: MediaItem[]) => items),
      } as unknown as MediaItemEnrichmentService,
      tracearr,
      {
        setContext: jest.fn(),
        debug: jest.fn(),
        warn: jest.fn(),
      } as unknown as MaintainerrLogger,
    );
  });

  describe('Tracearr', () => {
    const twice = item('twice', 'movie', '2026-02-01');
    const neverPlayed = item('never-played', 'movie', '2026-02-01');
    // Added before Tracearr recorded anything, so no play proves nothing.
    const beforeHistory = item('before-history', 'movie', '2025-06-01');
    const show = item('show', 'show', '2026-02-01');

    beforeEach(() => {
      mediaServer.getLibraryContents.mockResolvedValue({
        items: [beforeHistory, neverPlayed, show, twice],
        totalSize: 4,
        offset: 0,
        limit: 250,
      });
      tracearr.getHistoryIndex.mockReturnValue(
        historyIndex([
          play('1', { rating_key: 'twice' }),
          play('2', { rating_key: 'twice' }),
          play('3', {
            rating_key: 'episode',
            grandparent_rating_key: 'show',
            duration_ms: 5000,
          }),
        ]),
      );
    });

    it.each<[WatchStatsSortField, 'asc' | 'desc', MediaItem[]]>([
      ['tracearrPlays', 'desc', [twice, show, neverPlayed, beforeHistory]],
      ['tracearrPlays', 'asc', [neverPlayed, show, twice, beforeHistory]],
      ['tracearrWatchTime', 'desc', [show, twice, neverPlayed, beforeHistory]],
    ])(
      'ranks the whole library by %s %s, an unknown total last',
      async (sort, sortOrder, expected) => {
        const page = await service.getLibraryPage('lib', 'movie', {
          sort,
          sortOrder,
          offset: 0,
          limit: 10,
        });

        expect(page.items.map(({ id }) => id)).toEqual(
          expected.map(({ id }) => id),
        );
        expect(page.totalSize).toBe(4);
      },
    );

    it('is refused while Tracearr is not configured', async () => {
      tracearr.api = undefined;

      await expect(
        service.getLibraryPage('lib', 'movie', {
          sort: 'tracearrPlays',
          sortOrder: 'desc',
          offset: 0,
          limit: 10,
        }),
      ).rejects.toBeInstanceOf(NotFoundException);
      expect(mediaServer.getLibraryContents).not.toHaveBeenCalled();
    });

    it('fails rather than ranking without a history sweep', async () => {
      tracearr.getHistoryIndex.mockReturnValue(undefined);

      await expect(
        service.getLibraryPage('lib', 'movie', {
          sort: 'tracearrPlays',
          sortOrder: 'desc',
          offset: 0,
          limit: 10,
        }),
      ).rejects.toBeInstanceOf(BadGatewayException);
    });
  });
});
