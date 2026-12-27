import { MediaItem, MediaServerFeature } from '@maintainerr/contracts';
import {
  BadRequestException,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { MaintainerrLogger } from '../../logging/logs.service';
import { MediaItemEnrichmentService } from './media-item-enrichment.service';
import { createMediaItem } from '../../../../test/utils/data';
import { TracearrApiService } from '../tracearr-api/tracearr-api.service';
import { MediaServerController } from './media-server.controller';
import { MediaServerFactory } from './media-server.factory';
import { IMediaServerService } from './media-server.interface';

/**
 * MediaServerController Tests
 *
 * These tests focus on actual logic in the controller:
 * - Pagination offset calculation
 * - Input validation for visibility settings
 *
 * Pass-through methods (getUsers, getLibraries, etc.) are not tested
 * as they contain no logic - they just delegate to the service.
 */
describe('MediaServerController', () => {
  let controller: MediaServerController;
  let mockMediaServerFactory: jest.Mocked<MediaServerFactory>;
  let mockMediaServerService: jest.Mocked<IMediaServerService>;
  let logger: jest.Mocked<MaintainerrLogger>;
  let mediaItemEnrichmentService: jest.Mocked<MediaItemEnrichmentService>;
  let tracearrApiService: jest.Mocked<TracearrApiService>;

  beforeEach(() => {
    mockMediaServerService = {
      getLibraries: jest.fn().mockResolvedValue([]),
      getStatus: jest.fn().mockResolvedValue(undefined),
      getLibraryContents: jest.fn().mockResolvedValue({
        items: [],
        totalSize: 0,
        offset: 0,
        limit: 50,
      }),
      searchContent: jest.fn().mockResolvedValue([]),
      searchLibraryContents: jest.fn().mockResolvedValue([]),
      getMetadata: jest.fn().mockResolvedValue(undefined),
      getChildrenMetadata: jest.fn(),
      isSetup: jest.fn().mockReturnValue(false),
      supportsFeature: jest.fn().mockReturnValue(false),
      updateCollectionVisibility: jest.fn().mockResolvedValue(undefined),
    } as unknown as jest.Mocked<IMediaServerService>;

    mockMediaServerFactory = {
      getService: jest.fn().mockResolvedValue(mockMediaServerService),
    } as unknown as jest.Mocked<MediaServerFactory>;

    logger = {
      setContext: jest.fn(),
      warn: jest.fn(),
    } as unknown as jest.Mocked<MaintainerrLogger>;

    mediaItemEnrichmentService = {
      enrichItems: jest.fn().mockImplementation(async (items) => items),
      getMaintainerrStatusDetails: jest.fn().mockResolvedValue({
        excludedFrom: [],
        manuallyAddedTo: [],
      }),
    } as unknown as jest.Mocked<MediaItemEnrichmentService>;

    tracearrApiService = {
      withPlayTotals: jest.fn(),
    } as unknown as jest.Mocked<TracearrApiService>;

    controller = new MediaServerController(
      mockMediaServerFactory,
      logger,
      mediaItemEnrichmentService,
      tracearrApiService,
    );
  });

  describe('getStorageSummary', () => {
    const file = (path: string, sizeBytes?: number) => [{ path, sizeBytes }];
    const mediaItem = (
      id: string,
      type: MediaItem['type'],
      files?: { path: string; sizeBytes?: number }[],
    ) =>
      ({
        id,
        type,
        mediaSources: files ? [{ id, duration: 0, files }] : [],
      }) as unknown as MediaItem;

    // A child list the media server does not have fails, as an adapter does:
    // it throws when asked to, and otherwise answers an empty list. Only
    // children of the kind that was asked for come back.
    const serve = (children: Record<string, MediaItem[] | undefined>) => {
      mockMediaServerService.getMetadata.mockResolvedValue(
        mediaItem('show', 'show'),
      );
      mockMediaServerService.getChildrenMetadata.mockImplementation(
        async (id, type, throwOnError) => {
          if (!children[id] && throwOnError) throw new Error('unavailable');
          return (children[id] ?? []).filter((child) => child.type === type);
        },
      );
    };

    it('adds up every season, a file two episodes share once', async () => {
      serve({
        show: [mediaItem('specials', 'season'), mediaItem('s1', 'season')],
        specials: [mediaItem('sp1', 'episode', file('/tv/S00E01.mkv', 100))],
        s1: [
          mediaItem('e1', 'episode', file('/tv/S01E01-E02.mkv', 500)),
          mediaItem('e2', 'episode', file('/tv/S01E01-E02.mkv', 500)),
          mediaItem('e3', 'episode', file('/tv/S01E03.mkv', 0)),
        ],
      });

      expect(await controller.getStorageSummary('show')).toEqual({
        complete: true,
        allFilesListed: true,
        sizeBytes: 600,
        fileCount: 3,
      });
    });

    it.each([
      [
        'an episode has no size',
        [
          mediaItem('e1', 'episode', file('/tv/e1.mkv', 100)),
          mediaItem('e2', 'episode', file('/tv/e2.mkv')),
        ],
        {
          complete: false,
          allFilesListed: true,
          sizeBytes: 100,
          fileCount: 2,
        },
      ],
      [
        'only the first of two episodes that share a file has its size',
        [
          mediaItem('e1', 'episode', file('/tv/e1-e2.mkv', 100)),
          mediaItem('e2', 'episode', file('/tv/e1-e2.mkv')),
        ],
        { complete: true, allFilesListed: true, sizeBytes: 100, fileCount: 1 },
      ],
      [
        'an episode has no files',
        [
          mediaItem('e1', 'episode', file('/tv/e1.mkv', 100)),
          mediaItem('e2', 'episode'),
        ],
        {
          complete: false,
          allFilesListed: false,
          sizeBytes: 100,
          fileCount: 1,
        },
      ],
      [
        'no size is known',
        [mediaItem('e1', 'episode', file('/tv/e1.mkv'))],
        {
          complete: false,
          allFilesListed: true,
          sizeBytes: null,
          fileCount: 1,
        },
      ],
      [
        'the show has no episodes',
        [],
        { complete: true, allFilesListed: true, sizeBytes: 0, fileCount: 0 },
      ],
    ])('says what is known when %s', async (_case, episodes, expected) => {
      serve({ show: [mediaItem('s1', 'season')], s1: episodes });

      expect(await controller.getStorageSummary('show')).toEqual(expected);
    });

    it('fails when a season cannot be read, instead of answering less', async () => {
      serve({
        show: [mediaItem('s1', 'season'), mediaItem('s2', 'season')],
        s1: [mediaItem('e1', 'episode', file('/tv/e1.mkv', 100))],
      });

      await expect(controller.getStorageSummary('show')).rejects.toThrow();
    });

    it('fails when the item itself cannot be read', async () => {
      serve({ show: [] });
      mockMediaServerService.getMetadata.mockResolvedValue(undefined);

      await expect(controller.getStorageSummary('show')).rejects.toThrow(
        NotFoundException,
      );
    });
  });

  describe('getLibraryContent - Pagination Logic', () => {
    it('should use default pagination (page 1, limit 50, offset 0)', async () => {
      await controller.getLibraryContent('lib1');

      expect(mockMediaServerService.getLibraryContents).toHaveBeenCalledWith(
        'lib1',
        { offset: 0, limit: 50, type: undefined },
      );
      expect(mediaItemEnrichmentService.enrichItems).toHaveBeenCalledWith([]);
    });

    it('should calculate offset correctly for page 3 with limit 25', async () => {
      await controller.getLibraryContent('lib1', 3, 25);

      // offset = (page - 1) * limit = (3 - 1) * 25 = 50
      expect(mockMediaServerService.getLibraryContents).toHaveBeenCalledWith(
        'lib1',
        { offset: 50, limit: 25, type: undefined },
      );
    });

    it('passes studio sorting to a supporting media server', async () => {
      mockMediaServerService.supportsFeature.mockReturnValue(true);

      await controller.getLibraryContent(
        'lib1',
        1,
        50,
        'movie',
        'studio',
        'asc',
      );

      expect(mockMediaServerService.supportsFeature).toHaveBeenCalledWith(
        MediaServerFeature.LIBRARY_STUDIO_SORT,
      );
      expect(mockMediaServerService.getLibraryContents).toHaveBeenCalledWith(
        'lib1',
        {
          offset: 0,
          limit: 50,
          type: 'movie',
          sort: 'studio',
          sortOrder: 'asc',
        },
      );
    });

    it('rejects studio sorting on a media server without native support', async () => {
      mockMediaServerService.supportsFeature.mockReturnValue(false);

      await expect(
        controller.getLibraryContent('lib1', 1, 50, 'movie', 'studio', 'asc'),
      ).rejects.toThrow(
        'Studio sorting is not supported by the configured media server.',
      );
      expect(mockMediaServerService.getLibraryContents).not.toHaveBeenCalled();
    });

    it('should sort excluded items server-side before paging', async () => {
      const alpha = {
        id: '1',
        title: 'Alpha',
        guid: 'guid-1',
        type: 'show',
        addedAt: new Date(),
        providerIds: {},
        mediaSources: [],
        library: { id: 'lib1', title: 'Shows' },
      } satisfies MediaItem;
      const zulu = {
        id: '2',
        title: 'Zulu',
        guid: 'guid-2',
        type: 'show',
        addedAt: new Date(),
        providerIds: {},
        mediaSources: [],
        library: { id: 'lib1', title: 'Shows' },
      } satisfies MediaItem;
      const bravo = {
        id: '3',
        title: 'Bravo',
        guid: 'guid-3',
        type: 'show',
        addedAt: new Date(),
        providerIds: {},
        mediaSources: [],
        library: { id: 'lib1', title: 'Shows' },
      } satisfies MediaItem;

      mockMediaServerService.getLibraryContents
        .mockResolvedValueOnce({
          items: [alpha, zulu],
          totalSize: 3,
          offset: 0,
          limit: 250,
        })
        .mockResolvedValueOnce({
          items: [bravo],
          totalSize: 3,
          offset: 2,
          limit: 250,
        });

      mediaItemEnrichmentService.enrichItems.mockResolvedValueOnce([
        alpha,
        { ...zulu, maintainerrExclusionId: 42 },
        { ...bravo, maintainerrExclusionId: 84 },
      ]);

      const result = await controller.getLibraryContent(
        'lib1',
        1,
        2,
        'show',
        'excluded',
        'desc',
      );

      expect(mockMediaServerService.getLibraryContents).toHaveBeenNthCalledWith(
        1,
        'lib1',
        {
          offset: 0,
          limit: 250,
          type: 'show',
          sort: 'title',
          sortOrder: 'asc',
        },
      );
      expect(mockMediaServerService.getLibraryContents).toHaveBeenNthCalledWith(
        2,
        'lib1',
        {
          offset: 2,
          limit: 250,
          type: 'show',
          sort: 'title',
          sortOrder: 'asc',
        },
      );
      expect(mediaItemEnrichmentService.enrichItems).toHaveBeenCalledWith([
        alpha,
        zulu,
        bravo,
      ]);
      expect(result).toEqual({
        items: [
          { ...zulu, maintainerrExclusionId: 42 },
          { ...bravo, maintainerrExclusionId: 84 },
        ],
        totalSize: 3,
        offset: 0,
        limit: 2,
      });
    });

    it.each([
      ['tracearrPlays', 'desc', ['short', 'long', 'never', 'unknown']],
      ['tracearrPlays', 'asc', ['never', 'long', 'short', 'unknown']],
      ['tracearrWatchTime', 'desc', ['long', 'short', 'never', 'unknown']],
    ] as const)(
      'sorts a library by %s %s, an unknown total last',
      async (sort, sortOrder, expected) => {
        const items = ['never', 'short', 'long', 'unknown'].map((id) =>
          createMediaItem({ id, title: id, type: 'movie' }),
        );
        const totals = {
          never: { tracearrPlays: 0, tracearrWatchTimeMs: 0 },
          short: { tracearrPlays: 9, tracearrWatchTimeMs: 90 },
          long: { tracearrPlays: 1, tracearrWatchTimeMs: 6000 },
        };
        mockMediaServerService.getLibraryContents.mockResolvedValue({
          items,
          totalSize: 4,
          offset: 0,
          limit: 250,
        });
        tracearrApiService.withPlayTotals.mockImplementation(async (all) =>
          all.map((item) => ({ ...item, ...totals[item.id] })),
        );

        const result = await controller.getLibraryContent(
          'lib1',
          1,
          50,
          'movie',
          sort,
          sortOrder,
        );

        expect(result.items.map(({ id }) => id)).toEqual(expected);
      },
    );

    describe('every library as one list', () => {
      const libraryItems = {
        movies: [
          createMediaItem({
            id: 'alpha',
            title: 'Alpha',
            type: 'movie',
            addedAt: new Date('2026-01-01'),
          }),
          createMediaItem({
            id: 'delta',
            title: 'Delta',
            type: 'movie',
            addedAt: new Date('2026-04-01'),
          }),
        ],
        shows: [
          createMediaItem({
            id: 'bravo',
            title: 'Bravo',
            type: 'show',
            addedAt: new Date('2026-03-01'),
          }),
          createMediaItem({
            id: 'charlie',
            title: 'Charlie',
            type: 'show',
            addedAt: new Date('2026-02-01'),
          }),
        ],
      };

      beforeEach(() => {
        mockMediaServerService.getLibraries.mockResolvedValue([
          { id: 'movies', title: 'Movies', type: 'movie' },
          { id: 'shows', title: 'Shows', type: 'show' },
        ]);
        mockMediaServerService.getLibraryContents.mockImplementation(
          async (id: string, options?: { type?: string }) => {
            // An adapter drops rows of another kind, so the wrong type is empty.
            const items = libraryItems[id].filter(
              (item: MediaItem) => item.type === options?.type,
            );
            return { items, totalSize: items.length, offset: 0, limit: 250 };
          },
        );
        mediaItemEnrichmentService.enrichItems.mockImplementation(
          async (items) =>
            items.map((item) =>
              item.id === 'delta'
                ? { ...item, maintainerrExclusionId: 1 }
                : item,
            ),
        );
      });

      it.each([
        [undefined, undefined, ['alpha', 'bravo', 'charlie', 'delta']],
        ['title', 'desc', ['delta', 'charlie', 'bravo', 'alpha']],
        ['addedAt', 'desc', ['delta', 'bravo', 'charlie', 'alpha']],
        ['excluded', 'desc', ['delta', 'alpha', 'bravo', 'charlie']],
      ] as const)(
        'sorts across them by %s %s',
        async (sort, order, expected) => {
          const ids: string[] = [];
          for (const page of [1, 2]) {
            const result = await controller.getLibraryContent(
              'all',
              page,
              2,
              undefined,
              sort,
              order,
            );
            expect(result.totalSize).toBe(4);
            ids.push(...result.items.map(({ id }) => id));
          }

          expect(ids).toEqual(expected);
        },
      );

      it('fails when one library cannot be read, instead of leaving it out', async () => {
        mockMediaServerService.getLibraryContents.mockImplementation(
          async (id: string) => {
            if (id === 'shows') throw new Error('unreachable');
            return {
              items: libraryItems.movies,
              totalSize: 2,
              offset: 0,
              limit: 250,
            };
          },
        );

        await expect(controller.getLibraryContent('all')).rejects.toThrow(
          'unreachable',
        );
      });
    });

    // A page comes back short when the adapter drops a row of a kind the query
    // did not ask for (#3550), so the next page re-reads the difference.
    it('does not duplicate the overlap after a short page', async () => {
      const showItem = (id: string, title: string): MediaItem => ({
        id,
        title,
        guid: `guid-${id}`,
        type: 'show',
        addedAt: new Date(),
        providerIds: {},
        mediaSources: [],
        library: { id: 'lib1', title: 'Shows' },
      });
      const alpha = showItem('1', 'Alpha');
      const zulu = showItem('2', 'Zulu');
      const bravo = showItem('3', 'Bravo');

      mockMediaServerService.getLibraryContents
        .mockResolvedValueOnce({
          items: [alpha, zulu],
          totalSize: 3,
          offset: 0,
          limit: 250,
        })
        .mockResolvedValueOnce({
          items: [zulu, bravo],
          totalSize: 3,
          offset: 2,
          limit: 250,
        });
      mediaItemEnrichmentService.enrichItems.mockResolvedValueOnce([
        alpha,
        zulu,
        bravo,
      ]);

      await controller.getLibraryContent('lib1', 1, 10, 'show', 'excluded');

      expect(mediaItemEnrichmentService.enrichItems).toHaveBeenCalledWith([
        alpha,
        zulu,
        bravo,
      ]);
    });

    it('keeps walking when a whole page was dropped rows', async () => {
      const bravo = {
        id: '3',
        title: 'Bravo',
        guid: 'guid-3',
        type: 'show',
        addedAt: new Date(),
        providerIds: {},
        mediaSources: [],
        library: { id: 'lib1', title: 'Shows' },
      } satisfies MediaItem;

      mockMediaServerService.getLibraryContents
        .mockResolvedValueOnce({
          items: [],
          totalSize: 600,
          offset: 0,
          limit: 250,
        })
        .mockResolvedValueOnce({
          items: [bravo],
          totalSize: 600,
          offset: 250,
          limit: 250,
        });
      mediaItemEnrichmentService.enrichItems.mockResolvedValueOnce([bravo]);

      await controller.getLibraryContent('lib1', 1, 10, 'show', 'excluded');

      expect(mockMediaServerService.getLibraryContents).toHaveBeenNthCalledWith(
        2,
        'lib1',
        expect.objectContaining({ offset: 250 }),
      );
      expect(mediaItemEnrichmentService.enrichItems).toHaveBeenCalledWith([
        bravo,
      ]);
    });
  });

  describe('getOverviewBootstrap', () => {
    it('should return libraries with the first library content in one response', async () => {
      const library = {
        id: 'shows-library',
        title: 'Shows',
        type: 'show',
      };
      const item = {
        id: 'show-1',
        title: 'Show 1',
        guid: 'guid-show-1',
        type: 'show',
        addedAt: new Date(),
        providerIds: { tmdb: ['1'] },
        mediaSources: [],
        library: { id: 'shows-library', title: 'Shows' },
      } satisfies MediaItem;

      mockMediaServerService.getLibraries.mockResolvedValue([library] as any);
      mockMediaServerService.getLibraryContents.mockResolvedValue({
        items: [item],
        totalSize: 1,
        offset: 0,
        limit: 30,
      });

      const result = await controller.getOverviewBootstrap(30);

      expect(mockMediaServerService.getLibraries).toHaveBeenCalledTimes(1);
      expect(mockMediaServerService.getLibraryContents).toHaveBeenCalledWith(
        'shows-library',
        {
          offset: 0,
          limit: 30,
          type: 'show',
          sort: undefined,
          sortOrder: undefined,
        },
      );
      expect(mediaItemEnrichmentService.enrichItems).toHaveBeenCalledWith([
        item,
      ]);
      expect(result).toEqual({
        libraries: [library],
        selectedLibraryId: 'shows-library',
        content: {
          items: [item],
          totalSize: 1,
          offset: 0,
          limit: 30,
        },
      });
    });

    it('should return an empty bootstrap payload when there are no libraries', async () => {
      mockMediaServerService.getLibraries.mockResolvedValue([]);

      const result = await controller.getOverviewBootstrap(30);

      expect(mockMediaServerService.getLibraryContents).not.toHaveBeenCalled();
      expect(result).toEqual({
        libraries: [],
        selectedLibraryId: undefined,
        content: {
          items: [],
          totalSize: 0,
          offset: 0,
          limit: 30,
        },
      });
    });
  });

  describe('getLibraries - Unreachable Detection', () => {
    it('throws ServiceUnavailableException when configured but unreachable', async () => {
      mockMediaServerService.getLibraries.mockResolvedValue([]);
      mockMediaServerService.isSetup.mockReturnValue(true);
      mockMediaServerService.getStatus.mockResolvedValue(undefined);

      await expect(controller.getLibraries()).rejects.toThrow(
        ServiceUnavailableException,
      );
    });

    it('returns an empty list when the server is reachable but has zero libraries', async () => {
      mockMediaServerService.getLibraries.mockResolvedValue([]);
      mockMediaServerService.isSetup.mockReturnValue(true);
      mockMediaServerService.getStatus.mockResolvedValue({
        machineId: 'm1',
        version: '1',
      });

      await expect(controller.getLibraries()).resolves.toEqual([]);
    });
  });

  describe('updateCollectionVisibility - Validation Logic', () => {
    it('should throw BadRequestException when libraryId is missing', async () => {
      const settings = {
        collectionId: 'coll1',
        recommended: true,
      } as any;

      await expect(
        controller.updateCollectionVisibility(settings),
      ).rejects.toThrow(BadRequestException);
    });

    it('should throw BadRequestException when collectionId is missing', async () => {
      const settings = {
        libraryId: '1',
        recommended: true,
      } as any;

      await expect(
        controller.updateCollectionVisibility(settings),
      ).rejects.toThrow(BadRequestException);
    });

    it('should throw BadRequestException when no visibility settings provided', async () => {
      const settings = {
        libraryId: '1',
        collectionId: 'coll1',
      } as any;

      await expect(
        controller.updateCollectionVisibility(settings),
      ).rejects.toThrow(BadRequestException);
    });

    it('should accept valid settings with sharedHome', async () => {
      const settings = {
        libraryId: '1',
        collectionId: 'coll1',
        sharedHome: false,
      };

      await controller.updateCollectionVisibility(settings);

      expect(
        mockMediaServerService.updateCollectionVisibility,
      ).toHaveBeenCalledWith(settings);
    });
  });

  describe('getMaintainerrStatusDetails', () => {
    it('should load details using metadata parent relations when available', async () => {
      mockMediaServerService.getMetadata.mockResolvedValue({
        id: 'episode-1',
        parentId: 'season-1',
        grandparentId: 'show-1',
      } as MediaItem);

      await controller.getMaintainerrStatusDetails('episode-1');

      expect(
        mediaItemEnrichmentService.getMaintainerrStatusDetails,
      ).toHaveBeenCalledWith({
        id: 'episode-1',
        parentId: 'season-1',
        grandparentId: 'show-1',
      });
    });

    it('should warn when metadata is unavailable and fall back to direct item lookup', async () => {
      mockMediaServerService.getMetadata.mockResolvedValue(undefined);

      await controller.getMaintainerrStatusDetails('missing-item');

      expect(logger.warn).toHaveBeenCalledWith(
        'Metadata was not found for media item missing-item; Maintainerr status details may omit parent-level exclusions.',
      );
      expect(
        mediaItemEnrichmentService.getMaintainerrStatusDetails,
      ).toHaveBeenCalledWith({
        id: 'missing-item',
      });
    });
  });

  describe('searchContent - Parent Metadata', () => {
    it('should attach parent metadata for episode results', async () => {
      const episode = {
        id: 'episode-1',
        title: 'Episode 1',
        guid: 'guid-1',
        type: 'episode',
        addedAt: new Date(),
        providerIds: { tmdb: [] },
        mediaSources: [],
        library: { id: 'library-1', title: 'Library' },
        grandparentId: 'show-1',
      } satisfies MediaItem;
      const show = {
        id: 'show-1',
        title: 'Show',
        guid: 'guid-show',
        type: 'show',
        addedAt: new Date(),
        providerIds: { tmdb: ['123'] },
        mediaSources: [],
        library: { id: 'library-1', title: 'Library' },
      } satisfies MediaItem;

      mockMediaServerService.searchContent.mockResolvedValue([episode]);
      mockMediaServerService.getMetadata.mockResolvedValue(show);

      const result = await controller.searchContent('test');

      expect(mockMediaServerService.searchContent).toHaveBeenCalledWith('test');
      expect(mediaItemEnrichmentService.enrichItems).toHaveBeenCalledWith([
        episode,
      ]);
      expect(mockMediaServerService.getMetadata).toHaveBeenCalledWith('show-1');
      expect(result).toEqual([{ ...episode, parentItem: show }]);
    });
  });
});
