import {
  MediaCollection,
  MediaItem,
  MediaItemType,
  MediaUser,
  ServarrAction,
  WatchRecord,
} from '@maintainerr/contracts';
import { Mocked, TestBed } from '@suites/unit';
import { createRuleGroupDto } from '../../../../test/utils/data';

import cacheManager from '../../api/lib/cache';
import { EmbyAdapterService } from '../../api/media-server/emby/emby-adapter.service';
import { MaintainerrLogger } from '../../logging/logs.service';
import { ArrLookupCache } from '../helpers/arr-lookup-cache';
import { EmbyGetterService } from './emby-getter.service';
import { MetadataRuleValueService } from './metadata-rule-value.service';

const createMediaItem = (overrides: Partial<MediaItem> = {}): MediaItem => ({
  id: 'emby-item-123',
  title: 'Test Movie',
  type: 'movie' as MediaItemType,
  guid: 'emby-guid-123',
  addedAt: new Date('2024-01-15'),
  providerIds: { tmdb: ['12345'], imdb: ['tt1234567'] },
  mediaSources: [],
  library: { id: 'lib-1', title: 'Movies' },
  ...overrides,
});

const createMediaUser = (overrides: Partial<MediaUser> = {}): MediaUser => ({
  id: 'user-1',
  name: 'TestUser',
  ...overrides,
});

const createMediaCollection = (
  overrides: Partial<MediaCollection> = {},
): MediaCollection => ({
  id: 'collection-1',
  title: 'Collection One',
  childCount: 1,
  ...overrides,
});

const createWatchRecord = (
  overrides: Partial<WatchRecord> = {},
): WatchRecord => ({
  userId: 'user-1',
  itemId: 'emby-item-123',
  watchedAt: new Date('2024-06-15'),
  ...overrides,
});

const ALL_EPISODES_SEEN_SINCE_ADDED_PROP_ID = 49;
const WATCHERS_SINCE_ADDED_PROP_ID = 50;

describe('EmbyGetterService', () => {
  let embyGetterService: EmbyGetterService;
  let embyAdapter: Mocked<EmbyAdapterService>;
  let metadataRuleValueService: Mocked<MetadataRuleValueService>;

  beforeEach(async () => {
    const { unit, unitRef } =
      await TestBed.solitary(EmbyGetterService).compile();

    embyGetterService = unit;
    embyAdapter = unitRef.get(EmbyAdapterService);
    metadataRuleValueService = unitRef.get(MetadataRuleValueService);
    unitRef.get(MaintainerrLogger);
    embyAdapter.isSetup.mockReturnValue(true);
  });

  afterEach(() => {
    cacheManager.getCache('emby')?.flush();
    jest.clearAllMocks();
  });

  describe('metadata-backed properties', () => {
    // studios (46), franchise_name (52), franchise_nextReleaseDate (54).
    // The item's own metadata resolves, so a property that misses its route
    // reaches the unhandled-property default (null) and fails the test.
    it.each([46, 52, 54])(
      'preserves undefined for property %i so a failed lookup stays transient',
      async (propId) => {
        embyAdapter.getMetadata.mockResolvedValue(createMediaItem());
        metadataRuleValueService.getStudios.mockResolvedValue(undefined);
        metadataRuleValueService.getFranchiseValue.mockResolvedValue(undefined);

        await expect(
          embyGetterService.get(propId, createMediaItem(), 'movie'),
        ).resolves.toBeUndefined();
      },
    );
  });

  describe('user-backed rules', () => {
    it('maps Emby user ids to names while preserving unknown and blank-name fallbacks', async () => {
      const mediaItem = createMediaItem();

      embyAdapter.getMetadata.mockResolvedValue(mediaItem);
      embyAdapter.getItemSeenBy.mockResolvedValue([
        'blank-user',
        'missing-user',
        'named-user',
      ]);
      embyAdapter.getUsers.mockResolvedValue([
        createMediaUser({ id: 'blank-user', name: '  ' }),
        createMediaUser({ id: 'named-user', name: 'Alice' }),
      ]);

      const response = await embyGetterService.get(
        1,
        mediaItem,
        'movie',
        createRuleGroupDto({ dataType: 'movie' }),
      );

      expect(response).toEqual(['blank-user', 'missing-user', 'Alice']);
    });
  });

  describe('error handling', () => {
    it('returns undefined when metadata cannot be read', async () => {
      // getMetadata answers undefined for a failed read as well as a missing
      // item, so this must stay the transient signal - null would let
      // NOT_EXISTS match on a blip.
      embyAdapter.getMetadata.mockResolvedValue(undefined);

      const response = await embyGetterService.get(
        0,
        createMediaItem(),
        'movie',
        createRuleGroupDto({ dataType: 'movie' }),
      );

      expect(response).toBeUndefined();
    });

    // A settings save clears the client mid-run. The playlist count must then
    // be unread, which holds the show, never "in no playlist".
    it('answers undefined for playlists while the client is cleared (id 20)', async () => {
      const show = createMediaItem({ id: 'show-1', type: 'show' });
      const group = createRuleGroupDto({ dataType: 'show' });
      embyAdapter.getMetadata.mockResolvedValue(show);
      embyAdapter.getPlaylists.mockResolvedValue([]);
      // What a cleared adapter answers: [] unless asked to throw. Cleared
      // before the season list, then between it and the episode lists.
      for (const seasonsRead of [false, true]) {
        embyAdapter.getChildrenMetadata.mockImplementation(
          async (_parentId, childType, throwOnError) => {
            if (seasonsRead && childType === 'season') {
              return [createMediaItem({ id: 'season-1', type: 'season' })];
            }
            if (throwOnError) throw new Error('Emby API not initialized');
            return [];
          },
        );

        await expect(
          embyGetterService.get(20, show, 'show', group),
        ).resolves.toBeUndefined();
      }

      embyAdapter.isSetup.mockReturnValue(false);
      await expect(
        embyGetterService.get(20, show, 'show', group),
      ).resolves.toBeUndefined();
    });

    // The run's lookup cache keeps one playlist snapshot for the whole run (#4232).
    it('reads playlists through the run lookup cache (id 21)', async () => {
      const movie = createMediaItem({ id: 'movie-1', type: 'movie' });
      const run = new ArrLookupCache();
      embyAdapter.getMetadata.mockResolvedValue(movie);
      embyAdapter.getPlaylists.mockResolvedValue([
        { id: 'playlist-1', title: 'Sample Playlist', itemCount: 1 },
      ]);
      embyAdapter.getPlaylistItems.mockResolvedValue([movie]);

      await expect(
        embyGetterService.get(
          21,
          movie,
          'movie',
          createRuleGroupDto({ dataType: 'movie' }),
          run,
        ),
      ).resolves.toEqual(['Sample Playlist']);
      expect(embyAdapter.getPlaylists).toHaveBeenCalledWith('', run);
      expect(embyAdapter.getPlaylistItems).toHaveBeenCalledWith(
        'playlist-1',
        run,
      );
    });

    // A season or episode reads these from its show or season. One that cannot
    // be read is a failed read: answering a value would drop the item from its
    // collection on a blip.
    it.each([
      ['genre', 11, 'season'],
      ['rating_imdbShow', 35, 'episode'],
      ['sw_seasonLastEpisodeAiredAt', 29, 'episode'],
    ] as const)(
      'answers undefined for %s when the parent cannot be read',
      async (name, id, type) => {
        const item = createMediaItem({
          id: 'item-1',
          type,
          parentId: 'parent-1',
          grandparentId: 'show-1',
        });
        embyAdapter.getMetadata.mockImplementation(async (itemId) =>
          itemId === 'item-1' ? item : undefined,
        );

        await expect(
          embyGetterService.get(
            id,
            item,
            type,
            createRuleGroupDto({ dataType: type }),
          ),
        ).resolves.toBeUndefined();
      },
    );

    // Without the newest season's episodes an older date is left, which would
    // put a show that still airs into a collection.
    it.each([
      ['show', 27, 'show-1'],
      ['show', 27, 'season-2'],
      ['episode', 29, 'season-2'],
    ] as const)(
      '%s (id %i): reads when the last episode aired, but not without the list under %s',
      async (type, id, failing) => {
        const item = createMediaItem({
          id: `${type}-1`,
          type,
          parentId: type === 'episode' ? 'season-2' : undefined,
        });
        let unread = '';
        embyAdapter.getMetadata.mockImplementation(async (itemId) =>
          itemId === item.id
            ? item
            : createMediaItem({ id: itemId, type: 'season' }),
        );
        embyAdapter.getChildrenMetadata.mockImplementation(
          async (parentId, childType, throwOnError) => {
            if (parentId === unread) {
              if (throwOnError) throw new Error('read failed');
              return [];
            }
            return childType === 'season'
              ? ['season-1', 'season-2'].map((season) =>
                  createMediaItem({ id: season, type: 'season' }),
                )
              : [
                  createMediaItem({
                    originallyAvailableAt: new Date(
                      parentId === 'season-1' ? '2020-02-01' : '2026-02-01',
                    ),
                  }),
                ];
          },
        );

        await expect(embyGetterService.get(id, item, type)).resolves.toEqual(
          new Date('2026-02-01'),
        );
        unread = failing;
        await expect(
          embyGetterService.get(id, item, type),
        ).resolves.toBeUndefined();
      },
    );

    it("counts the parents' favorites even when they cannot be read (id 41)", async () => {
      const episode = createMediaItem({
        id: 'ep-1',
        type: 'episode',
        parentId: 'season-1',
        grandparentId: 'show-1',
      });
      embyAdapter.getMetadata.mockImplementation(async (itemId) =>
        itemId === 'ep-1' ? episode : undefined,
      );
      embyAdapter.getItemFavoritedBy.mockImplementation(async (itemId) =>
        itemId === 'show-1' ? ['user-1'] : [],
      );
      embyAdapter.getUsers.mockResolvedValue([
        createMediaUser({ id: 'user-1', name: 'Alice' }),
      ]);

      await expect(
        embyGetterService.get(
          41,
          episode,
          'episode',
          createRuleGroupDto({ dataType: 'episode' }),
        ),
      ).resolves.toEqual(['Alice']);
    });
  });

  describe('since-added watcher rules (ids 49 and 50)', () => {
    const cutoff = new Date('2024-06-01T00:00:00.000Z');
    const after = new Date('2024-06-02T00:00:00.000Z');
    const record = (userId: string, itemId: string, watchedAt?: Date) =>
      createWatchRecord({ userId, itemId, watchedAt });

    const setTarget = (type: 'show' | 'season') => {
      const target = createMediaItem({
        id: `${type}-1`,
        type,
        addedAt: cutoff,
      });
      embyAdapter.getMetadata.mockResolvedValue(target);
      embyAdapter.getUsers.mockResolvedValue([
        createMediaUser({ id: 'alice', name: 'Alice' }),
        createMediaUser({ id: 'bob', name: 'Bob' }),
      ]);
      return target;
    };

    const get = (propertyId: number, target: MediaItem) =>
      embyGetterService.get(
        propertyId,
        target,
        target.type,
        createRuleGroupDto({ dataType: 'show' }),
      );

    it.each(['show', 'season'] as const)(
      'unions views strictly after the %s was added from the per-episode records',
      async (type) => {
        const target = setTarget(type);
        embyAdapter.getDescendantEpisodeWatchHistory.mockResolvedValue({
          'episode-1': [
            record('alice', 'episode-1', after),
            record('bob', 'episode-1', cutoff),
          ],
          'episode-2': [
            record('bob', 'episode-2', new Date('2024-05-31T00:00:00.000Z')),
          ],
        });

        await expect(
          get(WATCHERS_SINCE_ADDED_PROP_ID, target),
        ).resolves.toEqual(['Alice']);
        expect(
          embyAdapter.getDescendantEpisodeWatchHistory,
        ).toHaveBeenCalledWith(target.id, type);
        expect(embyAdapter.getDescendantEpisodeWatchers).not.toHaveBeenCalled();
      },
    );

    it('intersects post-add views across every episode', async () => {
      const target = setTarget('show');
      embyAdapter.getDescendantEpisodeWatchHistory.mockResolvedValue({
        'episode-1': [
          record('alice', 'episode-1', after),
          record('bob', 'episode-1', after),
        ],
        'special-1': [record('alice', 'special-1', after)],
      });

      await expect(
        get(ALL_EPISODES_SEEN_SINCE_ADDED_PROP_ID, target),
      ).resolves.toEqual(['Alice']);
    });

    it.each([
      ALL_EPISODES_SEEN_SINCE_ADDED_PROP_ID,
      WATCHERS_SINCE_ADDED_PROP_ID,
    ])(
      'bounds property %i by the target addedAt, not the episode addedAt',
      async (propertyId) => {
        const target = setTarget('season');
        // Upgraded episode: Emby recreated it after the retained watch.
        embyAdapter.getChildrenMetadata.mockResolvedValue([
          createMediaItem({
            id: 'episode-1',
            type: 'episode',
            addedAt: new Date('2024-07-01T00:00:00.000Z'),
          }),
        ]);
        embyAdapter.getDescendantEpisodeWatchHistory.mockResolvedValue({
          'episode-1': [record('alice', 'episode-1', after)],
        });

        await expect(get(propertyId, target)).resolves.toEqual(['Alice']);
      },
    );

    it.each([['invalid', new Date('invalid')]])(
      'returns undefined when the target addedAt is %s',
      async (_, addedAt) => {
        const target = setTarget('season');
        embyAdapter.getMetadata.mockResolvedValue({ ...target, addedAt });
        embyAdapter.getDescendantEpisodeWatchHistory.mockResolvedValue({
          'episode-1': [record('alice', 'episode-1', after)],
        });

        for (const id of [
          ALL_EPISODES_SEEN_SINCE_ADDED_PROP_ID,
          WATCHERS_SINCE_ADDED_PROP_ID,
        ]) {
          await expect(get(id, target)).resolves.toBeUndefined();
        }
      },
    );

    it.each([
      ['fails on a malformed watch date', new Date('invalid'), undefined],
    ])('%s', async (_, watchedAt, expected) => {
      const target = setTarget('season');
      embyAdapter.getDescendantEpisodeWatchHistory.mockResolvedValue({
        'episode-1': [record('alice', 'episode-1', watchedAt)],
      });

      for (const id of [
        ALL_EPISODES_SEEN_SINCE_ADDED_PROP_ID,
        WATCHERS_SINCE_ADDED_PROP_ID,
      ]) {
        await expect(get(id, target)).resolves.toEqual(expected);
      }
    });

    it('returns an empty list for a target with no episodes', async () => {
      const target = setTarget('season');
      embyAdapter.getDescendantEpisodeWatchHistory.mockResolvedValue({});

      for (const id of [
        ALL_EPISODES_SEEN_SINCE_ADDED_PROP_ID,
        WATCHERS_SINCE_ADDED_PROP_ID,
      ]) {
        await expect(get(id, target)).resolves.toEqual([]);
      }
    });
  });

  describe('collection rules', () => {
    it('trims collection names and excludes the rule and manual collections', async () => {
      const mediaItem = createMediaItem({
        id: 'movie-collections-1',
        type: 'movie',
      });
      const ruleGroup = createRuleGroupDto({
        dataType: 'movie',
        libraryId: mediaItem.library.id,
        name: ' movie cleanup ',
        collection: {
          type: 'movie',
          libraryId: mediaItem.library.id,
          title: 'Movie Cleanup',
          isActive: true,
          arrAction: ServarrAction.DELETE,
          manualCollectionName: ' manual picks ',
        },
      });

      embyAdapter.getMetadata.mockResolvedValue(mediaItem);
      embyAdapter.getCollections.mockResolvedValue([
        createMediaCollection({
          id: 'collection-existing',
          title: ' Existing Collection ',
        }),
        createMediaCollection({ id: 'collection-duplicate-a', title: 'Saga' }),
        createMediaCollection({
          id: 'collection-duplicate-b',
          title: ' saga ',
        }),
        createMediaCollection({
          id: 'collection-own',
          title: ' Movie Cleanup ',
        }),
        createMediaCollection({
          id: 'collection-manual',
          title: ' Manual Picks ',
        }),
      ]);
      embyAdapter.getCollectionChildren.mockResolvedValue([mediaItem]);

      const names = await embyGetterService.get(
        19,
        mediaItem,
        'movie',
        ruleGroup,
      );
      const count = await embyGetterService.get(
        6,
        mediaItem,
        'movie',
        ruleGroup,
      );

      expect(names).toEqual(['Existing Collection', 'Saga', 'saga']);
      expect(count).toBe(3);
      expect(embyAdapter.getCollections).toHaveBeenCalledTimes(1);
    });

    // Emby only lists a collection under the library holding its content, and
    // a season's own library id is its show.
    it("counts a season's show collection from the rule group's library (id 25)", async () => {
      const season = createMediaItem({
        id: 'season-1',
        type: 'season',
        parentId: 'show-1',
        library: { id: 'show-1', title: '' },
      });
      embyAdapter.getMetadata.mockResolvedValue(season);
      embyAdapter.getCollections.mockImplementation(async (libraryId) =>
        libraryId === 'lib-series'
          ? [createMediaCollection({ id: 'keep', title: 'Keep' })]
          : [],
      );
      embyAdapter.getCollectionChildren.mockResolvedValue([
        createMediaItem({ id: 'show-1', type: 'show' }),
      ]);

      await expect(
        embyGetterService.get(
          25,
          season,
          'season',
          createRuleGroupDto({ dataType: 'season', libraryId: 'lib-series' }),
        ),
      ).resolves.toBe(1);
    });

    it('dedupes parent-backed collection names case-sensitively after trimming', async () => {
      const episodeItem = createMediaItem({
        id: 'episode-collections-1',
        type: 'episode' as MediaItemType,
        parentId: 'season-1',
        grandparentId: 'show-1',
      });
      const seasonItem = createMediaItem({
        id: 'season-1',
        type: 'season' as MediaItemType,
        parentId: 'show-1',
      });
      const showItem = createMediaItem({
        id: 'show-1',
        type: 'show' as MediaItemType,
      });

      embyAdapter.getMetadata.mockImplementation(async (itemId: string) => {
        if (itemId === 'episode-collections-1') return episodeItem;
        if (itemId === 'season-1') return seasonItem;
        if (itemId === 'show-1') return showItem;
        return undefined;
      });
      embyAdapter.getCollections.mockResolvedValue([
        createMediaCollection({ id: 'collection-episode', title: ' Episode ' }),
        createMediaCollection({ id: 'collection-season-a', title: 'Season' }),
        createMediaCollection({ id: 'collection-season-b', title: ' season ' }),
        createMediaCollection({
          id: 'collection-season-c',
          title: 'Season ',
        }),
        createMediaCollection({ id: 'collection-show', title: 'Show' }),
        createMediaCollection({
          id: 'collection-own',
          title: ' Show Cleanup ',
        }),
      ]);
      embyAdapter.getCollectionChildren.mockImplementation(
        async (collectionId: string) => {
          if (collectionId === 'collection-episode') return [episodeItem];
          if (collectionId === 'collection-season-a') return [seasonItem];
          if (collectionId === 'collection-season-b') return [seasonItem];
          if (collectionId === 'collection-season-c') return [seasonItem];
          if (collectionId === 'collection-show') return [showItem];
          if (collectionId === 'collection-own') return [episodeItem];
          return [];
        },
      );

      const ruleGroup = createRuleGroupDto({
        dataType: 'episode',
        libraryId: episodeItem.library.id,
        name: ' show cleanup ',
      });

      const names = await embyGetterService.get(
        26,
        episodeItem,
        'episode',
        ruleGroup,
      );
      const count = await embyGetterService.get(
        25,
        episodeItem,
        'episode',
        ruleGroup,
      );

      expect(names).toEqual(['Episode', 'Season', 'season', 'Show']);
      expect(count).toBe(4);
    });

    it('ignores excluded collections when computing sibling watch dates', async () => {
      const mediaItem = createMediaItem({
        id: 'movie-siblings-1',
        type: 'movie',
      });
      const siblingItem = createMediaItem({
        id: 'movie-sibling',
        type: 'movie',
      });
      const excludedSibling = createMediaItem({
        id: 'movie-excluded-sibling',
        type: 'movie',
      });
      const ruleGroup = createRuleGroupDto({
        dataType: 'movie',
        libraryId: mediaItem.library.id,
        name: ' sibling cleanup ',
        collection: {
          type: 'movie',
          libraryId: mediaItem.library.id,
          title: 'Sibling Cleanup',
          isActive: true,
          arrAction: ServarrAction.DELETE,
          manualCollectionName: ' manual siblings ',
        },
      });

      embyAdapter.getMetadata.mockResolvedValue(mediaItem);
      embyAdapter.getCollections.mockResolvedValue([
        createMediaCollection({ id: 'collection-keep', title: 'Keepers' }),
        createMediaCollection({
          id: 'collection-own',
          title: ' Sibling Cleanup ',
        }),
        createMediaCollection({
          id: 'collection-manual',
          title: ' Manual Siblings ',
        }),
      ]);
      embyAdapter.getCollectionChildren.mockImplementation(
        async (collectionId: string) => {
          if (collectionId === 'collection-keep') {
            return [mediaItem, siblingItem];
          }
          return [excludedSibling];
        },
      );
      embyAdapter.getWatchHistory.mockImplementation(async (itemId: string) => {
        if (itemId === 'movie-sibling') {
          return [createWatchRecord({ watchedAt: new Date('2024-04-01') })];
        }
        return [createWatchRecord({ watchedAt: new Date('2024-01-01') })];
      });

      const response = await embyGetterService.get(
        45,
        mediaItem,
        'movie',
        ruleGroup,
      );

      expect(response).toEqual(new Date('2024-04-01'));
      expect(embyAdapter.getCollectionChildren).toHaveBeenCalledTimes(1);
      expect(embyAdapter.getCollectionChildren).toHaveBeenCalledWith(
        'collection-keep',
      );
      expect(embyAdapter.getWatchHistory).not.toHaveBeenCalledWith(
        'movie-excluded-sibling',
      );
    });
  });

  describe('lastPlayedAt (id 47)', () => {
    it('returns a movie playback attempt date', async () => {
      const mediaItem = createMediaItem({ id: 'movie-1', type: 'movie' });
      embyAdapter.getMetadata.mockResolvedValue(mediaItem);
      embyAdapter.getLastPlayedAt.mockResolvedValue(
        new Date('2024-06-01T00:00:00.000Z'),
      );

      await expect(
        embyGetterService.get(47, mediaItem, 'movie'),
      ).resolves.toEqual(new Date('2024-06-01T00:00:00.000Z'));
    });

    it('aggregates the newest episode playback attempt for a show', async () => {
      const show = createMediaItem({ id: 'show-1', type: 'show' });
      const season = createMediaItem({ id: 'season-1', type: 'season' });
      const firstEpisode = createMediaItem({
        id: 'episode-1',
        type: 'episode',
      });
      const secondEpisode = createMediaItem({
        id: 'episode-2',
        type: 'episode',
      });
      embyAdapter.getMetadata.mockResolvedValue(show);
      embyAdapter.getChildrenMetadata.mockImplementation(
        async (itemId: string) =>
          itemId === 'show-1' ? [season] : [firstEpisode, secondEpisode],
      );
      embyAdapter.getLastPlayedAt.mockImplementation(async (itemId: string) =>
        itemId === 'episode-1'
          ? new Date('2024-06-03T00:00:00.000Z')
          : new Date('2024-06-02T00:00:00.000Z'),
      );

      await expect(embyGetterService.get(47, show, 'show')).resolves.toEqual(
        new Date('2024-06-03T00:00:00.000Z'),
      );
      expect(embyAdapter.getChildrenMetadata).toHaveBeenCalledWith(
        'show-1',
        'season',
        true,
      );
    });

    it('returns null for a season with no playback history', async () => {
      const season = createMediaItem({ id: 'season-1', type: 'season' });
      embyAdapter.getMetadata.mockResolvedValue(season);
      embyAdapter.getChildrenMetadata.mockResolvedValue([
        createMediaItem({ id: 'episode-1', type: 'episode' }),
      ]);
      embyAdapter.getLastPlayedAt.mockResolvedValue(null);

      await expect(
        embyGetterService.get(47, season, 'season'),
      ).resolves.toBeNull();
    });

    it('returns undefined when a playback lookup fails', async () => {
      const mediaItem = createMediaItem({ id: 'movie-1', type: 'movie' });
      embyAdapter.getMetadata.mockResolvedValue(mediaItem);
      embyAdapter.getLastPlayedAt.mockRejectedValue(new Error('lookup failed'));

      await expect(
        embyGetterService.get(47, mediaItem, 'movie'),
      ).resolves.toBeUndefined();
    });
  });

  describe('sw_lastViewedAtThroughSeason (id 48)', () => {
    const getSeasonViewDate = (
      seasonIndex: number | undefined,
      arrLookupCache?: ArrLookupCache,
    ) => {
      const season = createMediaItem({
        id: `season-${seasonIndex}`,
        type: 'season',
        index: seasonIndex,
        parentId: 'show-1',
      });
      embyAdapter.getMetadata.mockResolvedValue(season);

      return embyGetterService.get(
        48,
        season,
        'season',
        undefined,
        arrLookupCache,
      );
    };

    it('returns null when applied to a non-season item', async () => {
      const show = createMediaItem({ id: 'show-1', type: 'show' });
      embyAdapter.getMetadata.mockResolvedValue(show);

      await expect(embyGetterService.get(48, show, 'show')).resolves.toBeNull();
    });

    const mockShow = (
      seasons: MediaItem[],
      histories: Record<string, WatchRecord[]>,
    ) => {
      embyAdapter.getChildrenMetadata.mockImplementation(
        async (parentId: string, childType?: MediaItemType) => {
          if (parentId === 'show-1' && childType === 'season') return seasons;
          return Object.keys(histories)
            .filter((itemId) => itemId.startsWith(`${parentId}-episode`))
            .map((itemId) => createMediaItem({ id: itemId, type: 'episode' }));
        },
      );
      embyAdapter.getWatchHistory.mockImplementation(
        async (itemId: string) => histories[itemId] ?? [],
      );
    };

    it('reads only current episodes in numbered regular seasons through the target', async () => {
      mockShow(
        [
          createMediaItem({ id: 'specials', type: 'season', index: 0 }),
          createMediaItem({ id: 'season-1', type: 'season', index: 1 }),
          createMediaItem({ id: 'season-2', type: 'season', index: 2 }),
          createMediaItem({ id: 'season-3', type: 'season', index: 3 }),
          createMediaItem({
            id: 'season-unknown',
            type: 'season',
            index: undefined,
          }),
        ],
        {
          'deleted-episode': [
            createWatchRecord({ watchedAt: new Date('2026-08-01') }),
          ],
          'specials-episode': [
            createWatchRecord({ watchedAt: new Date('2026-06-01') }),
          ],
          'season-1-episode': [
            createWatchRecord({ watchedAt: new Date('2026-04-20') }),
          ],
          'season-2-episode': [
            createWatchRecord({ watchedAt: new Date('2026-03-01') }),
          ],
          'season-3-episode': [
            createWatchRecord({ watchedAt: new Date('2026-07-01') }),
          ],
        },
      );

      await expect(getSeasonViewDate(2)).resolves.toEqual(
        new Date('2026-04-20'),
      );
      expect(embyAdapter.getChildrenMetadata).toHaveBeenCalledWith(
        'show-1',
        'season',
        true,
      );
      for (const seasonId of ['season-1', 'season-2']) {
        expect(embyAdapter.getChildrenMetadata).toHaveBeenCalledWith(
          seasonId,
          'episode',
          true,
        );
      }
      for (const seasonId of ['specials', 'season-3', 'season-unknown']) {
        expect(embyAdapter.getChildrenMetadata).not.toHaveBeenCalledWith(
          seasonId,
          'episode',
          true,
        );
      }
    });

    it.each(['season', 'episode'] as const)(
      'returns undefined for a qualifying %s with no id',
      async (missingIdOn) => {
        const seasonId = missingIdOn === 'season' ? '' : 'season-1';
        const episodeId = missingIdOn === 'episode' ? '' : 'episode-1';
        embyAdapter.getChildrenMetadata.mockImplementation(
          async (parentId: string, childType?: MediaItemType) =>
            parentId === 'show-1' && childType === 'season'
              ? [createMediaItem({ id: seasonId, type: 'season', index: 1 })]
              : [createMediaItem({ id: episodeId, type: 'episode' })],
        );
        embyAdapter.getWatchHistory.mockImplementation(
          async (itemId: string) =>
            itemId === episodeId
              ? [
                  createWatchRecord({
                    itemId,
                    watchedAt: new Date('2026-04-20'),
                  }),
                ]
              : [],
        );

        await expect(getSeasonViewDate(1)).resolves.toBeUndefined();
      },
    );

    it('uses only specials for Season 0', async () => {
      mockShow(
        [
          createMediaItem({ id: 'specials', type: 'season', index: 0 }),
          createMediaItem({ id: 'season-1', type: 'season', index: 1 }),
        ],
        {
          'specials-episode': [
            createWatchRecord({ watchedAt: new Date('2026-02-01') }),
          ],
          'season-1-episode': [
            createWatchRecord({ watchedAt: new Date('2026-03-01') }),
          ],
        },
      );

      await expect(getSeasonViewDate(0)).resolves.toEqual(
        new Date('2026-02-01'),
      );
      expect(embyAdapter.getChildrenMetadata).not.toHaveBeenCalledWith(
        'season-1',
        'episode',
        true,
      );
    });

    it('returns null when completed views have no dates', async () => {
      mockShow(
        [createMediaItem({ id: 'season-1', type: 'season', index: 1 })],
        {
          'season-1-episode': [createWatchRecord({ watchedAt: undefined })],
        },
      );

      await expect(getSeasonViewDate(1)).resolves.toBeNull();
    });

    it('returns undefined when a later qualifying episode has an invalid watch date', async () => {
      mockShow(
        [createMediaItem({ id: 'season-1', type: 'season', index: 1 })],
        {
          'season-1-episode-1': [
            createWatchRecord({ watchedAt: new Date('2026-01-01') }),
          ],
          'season-1-episode-2': [
            createWatchRecord({ watchedAt: new Date('invalid') }),
          ],
        },
      );

      await expect(getSeasonViewDate(1)).resolves.toBeUndefined();
    });
  });
});
