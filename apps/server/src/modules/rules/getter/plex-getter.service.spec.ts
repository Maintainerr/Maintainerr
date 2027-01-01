import { MediaItem } from '@maintainerr/contracts';
import { Mocked, TestBed } from '@suites/unit';
import {
  createMediaItem,
  createRuleGroupDto,
} from '../../../../test/utils/data';
import { PlexAdapterService } from '../../api/media-server/plex/plex-adapter.service';
import {
  PlexCollection,
  PlexPlaylist,
} from '../../api/plex-api/interfaces/collection.interface';
import {
  PlexLibraryItem,
  PlexSeenBy,
  SimplePlexUser,
} from '../../api/plex-api/interfaces/library.interfaces';
import {
  Media,
  PlexMetadata,
} from '../../api/plex-api/interfaces/media.interface';
import { PlexApiService } from '../../api/plex-api/plex-api.service';
import { ArrLookupCache } from '../helpers/arr-lookup-cache';
import { MetadataRuleValueService } from './metadata-rule-value.service';
import { PlexGetterService } from './plex-getter.service';

const SEEN_BY_PROP_ID = 1;
const VIEWCOUNT_PROP_ID = 5;
const ISWATCHED_PROP_ID = 43;
const ALL_EPISODES_SEEN_SINCE_ADDED_PROP_ID = 49;
const WATCHERS_SINCE_ADDED_PROP_ID = 50;
const PLEX_ITEM_ID = 'plex-item-123';

const makeMedia = (overrides: Partial<Media> = {}): Media => ({
  id: 1,
  duration: 7_200_000,
  bitrate: 12_000,
  width: 1920,
  height: 1080,
  aspectRatio: 1.78,
  audioChannels: 6,
  audioCodec: 'aac',
  videoCodec: 'h264',
  videoResolution: '1080',
  container: 'mkv',
  videoFrameRate: '24p',
  videoProfile: 'high',
  ...overrides,
});

const makeMetadata = (overrides: Partial<PlexMetadata> = {}): PlexMetadata => ({
  ratingKey: '12345',
  guid: 'plex://movie/movieuuid',
  type: 'movie',
  title: 'Fixture Movie',
  Guid: [],
  index: 1,
  leafCount: 0,
  viewedLeafCount: 0,
  addedAt: 1_700_000_000,
  updatedAt: 1_700_000_100,
  media: [],
  Media: [makeMedia()],
  originallyAvailableAt: '2024-01-01',
  ...overrides,
});

const makeLibraryItem = (
  overrides: Partial<PlexLibraryItem> = {},
): PlexLibraryItem => ({
  ratingKey: 'child-1',
  title: 'Child Item',
  guid: 'plex://movie/childuuid',
  addedAt: 1_700_000_000,
  updatedAt: 1_700_000_100,
  type: 'movie',
  Media: [makeMedia()],
  librarySectionTitle: 'Movies',
  librarySectionID: 1,
  librarySectionKey: '1',
  summary: 'Child summary',
  viewCount: 0,
  skipCount: 0,
  lastViewedAt: 0,
  year: 2024,
  duration: 7_200_000,
  originallyAvailableAt: '2024-01-01',
  ...overrides,
});

const makeWatchEntry = (overrides: Partial<PlexSeenBy> = {}): PlexSeenBy => ({
  ...makeLibraryItem(),
  historyKey: 'history-1',
  key: '/library/metadata/history-1',
  ratingKey: '12345',
  title: 'Fixture Movie',
  thumb: '/thumb.jpg',
  viewedAt: 1_700_010_000,
  accountID: 1,
  deviceID: 1,
  ...overrides,
});

const makePlexUser = (
  overrides: Partial<SimplePlexUser> = {},
): SimplePlexUser => ({
  plexId: 1,
  username: 'alice',
  ...overrides,
});

const makeCollection = (
  overrides: Partial<PlexCollection> = {},
): PlexCollection => ({
  ratingKey: 'collection-1',
  key: '/library/collections/collection-1',
  guid: 'plex://collection/collectionuuid',
  type: 'collection',
  title: 'Fixture Collection',
  subtype: 'movie',
  summary: 'Collection summary',
  index: 1,
  ratingCount: 1,
  thumb: '/collection.jpg',
  addedAt: 1_700_000_000,
  updatedAt: 1_700_000_100,
  childCount: '1',
  maxYear: '2024',
  minYear: '2024',
  ...overrides,
});

const makePlaylist = (overrides: Partial<PlexPlaylist> = {}): PlexPlaylist => ({
  ratingKey: 'playlist-1',
  key: '/playlists/playlist-1/items',
  guid: 'plex://playlist/playlistuuid',
  type: 'playlist',
  title: 'Fixture Playlist',
  summary: 'Playlist summary',
  smart: false,
  playlistType: 'video',
  composite: '/composite.jpg',
  viewCount: 0,
  lastViewedAt: 0,
  duration: 7_200_000,
  leafCount: 1,
  addedAt: 1_700_000_000,
  updatedAt: 1_700_000_100,
  itemCount: 1,
  ...overrides,
});

describe('PlexGetterService', () => {
  let service: PlexGetterService;
  let plexApi: Mocked<PlexApiService>;
  let plexAdapter: Mocked<PlexAdapterService>;
  let metadataRuleValueService: Mocked<MetadataRuleValueService>;

  beforeEach(async () => {
    const { unit, unitRef } =
      await TestBed.solitary(PlexGetterService).compile();

    service = unit;
    plexApi = unitRef.get(PlexApiService);
    plexAdapter = unitRef.get(PlexAdapterService);
    metadataRuleValueService = unitRef.get(MetadataRuleValueService);
  });

  afterEach(() => {
    jest.clearAllMocks();
  });

  describe('watch state rules', () => {
    let libItem: MediaItem;

    beforeEach(() => {
      libItem = createMediaItem({ type: 'movie', viewCount: 0 });
      plexApi.getMetadata.mockResolvedValue(makeMetadata());
    });

    it('should return the adapter view count for the viewCount rule', async () => {
      plexAdapter.getWatchState.mockResolvedValue({
        viewCount: 7,
        isWatched: true,
      });

      const result = await service.get(
        VIEWCOUNT_PROP_ID,
        libItem,
        'movie',
        createRuleGroupDto({ dataType: 'movie' }),
      );

      expect(result).toBe(7);
      // Watch state is never served from the run snapshot (#3352) - it is the
      // current-state read that feeds deletions.
      expect(plexAdapter.getWatchState).toHaveBeenCalledWith('12345', 0);
    });

    it('should return the adapter watched state for the isWatched rule', async () => {
      plexAdapter.getWatchState.mockResolvedValue({
        viewCount: 0,
        isWatched: false,
      });

      const result = await service.get(
        ISWATCHED_PROP_ID,
        libItem,
        'movie',
        createRuleGroupDto({ dataType: 'movie' }),
      );

      expect(result).toBe(false);
      expect(plexAdapter.getWatchState).toHaveBeenCalledWith('12345', 0);
    });
  });

  describe('exhaustive Plex rule property getters', () => {
    it.each([
      {
        id: 0,
        name: 'addDate',
        expected: new Date(1_700_000_000 * 1000),
      },
      {
        id: 2,
        name: 'releaseDate',
        expected: new Date('2024-02-03'),
      },
      { id: 3, name: 'rating_user', expected: 9.1 },
      {
        id: 4,
        name: 'people',
        expected: ['Director One', 'Actor Two'],
      },
      { id: 8, name: 'fileVideoResolution', expected: '2160' },
      { id: 9, name: 'fileBitrate', expected: 28_000 },
      { id: 10, name: 'fileVideoCodec', expected: 'hevc' },
      { id: 22, name: 'rating_critics', expected: 6.5 },
      { id: 23, name: 'rating_audience', expected: 8.4 },
    ])('returns metadata-backed value for $name (id $id)', async (rule) => {
      const metadata = makeMetadata({
        originallyAvailableAt: '2024-02-03',
        userRating: 9.1,
        Role: [
          {
            id: 1,
            filter: 'actor=1',
            tag: 'Director One',
            role: 'Director',
            thumb: '/director.jpg',
          },
          {
            id: 2,
            filter: 'actor=2',
            tag: 'Actor Two',
            role: 'Lead',
            thumb: '/actor.jpg',
          },
        ],
        Media: [
          makeMedia({
            bitrate: 28_000,
            videoCodec: 'hevc',
            videoResolution: '2160',
          }),
        ],
        Genre: [
          { id: 1, filter: 'genre=1', tag: 'Drama' },
          { id: 2, filter: 'genre=2', tag: 'Sci-Fi' },
        ],
        rating: 6.5,
        audienceRating: 8.4,
        Label: [{ tag: 'Keep' }, { tag: 'Family' }],
      });
      plexApi.getMetadata.mockResolvedValue(metadata);

      const result = await service.get(
        rule.id,
        createMediaItem({ id: metadata.ratingKey, type: 'movie' }),
        'movie',
        createRuleGroupDto({ dataType: 'movie' }),
      );

      expect(result).toEqual(rule.expected);
      // A plain read: augmentation flags make Plex queue work per item (#3976).
      expect(plexApi.getMetadata).toHaveBeenCalledWith(metadata.ratingKey);
    });

    it('returns the item lastViewedAt when no history row records that view (id 7)', async () => {
      const lastViewedAt = new Date(1_730_000_000 * 1000);
      plexApi.getMetadata.mockResolvedValue(makeMetadata());
      plexApi.getWatchHistory.mockResolvedValue([]);

      const result = await service.get(
        7,
        createMediaItem({ type: 'movie', lastViewedAt }),
        'movie',
        createRuleGroupDto({ dataType: 'movie' }),
      );

      expect(result).toEqual(lastViewedAt);
    });

    // Plex writes a history row only for a completed view, so lastPlayedAt
    // reads the item field alone rather than merging history.
    it('reads lastPlayedAt from the item alone (id 47)', async () => {
      const lastViewedAt = new Date(1_730_000_000 * 1000);
      plexApi.getMetadata.mockResolvedValue(makeMetadata());

      const result = await service.get(
        47,
        createMediaItem({ type: 'movie', lastViewedAt }),
        'movie',
        createRuleGroupDto({ dataType: 'movie' }),
      );

      expect(result).toEqual(lastViewedAt);
      expect(plexApi.getWatchHistory).not.toHaveBeenCalled();
    });

    it('prefers a newer history date over the item lastViewedAt (id 7)', async () => {
      plexApi.getMetadata.mockResolvedValue(makeMetadata());
      plexApi.getWatchHistory.mockResolvedValue([
        makeWatchEntry({ viewedAt: 1_740_000_000 }),
      ]);

      const result = await service.get(
        7,
        createMediaItem({
          type: 'movie',
          lastViewedAt: new Date(1_730_000_000 * 1000),
        }),
        'movie',
        createRuleGroupDto({ dataType: 'movie' }),
      );

      expect(result).toEqual(new Date(1_740_000_000 * 1000));
    });

    it('returns the newest direct watch-history date for lastViewedAt (id 7)', async () => {
      plexApi.getMetadata.mockResolvedValue(makeMetadata());
      plexApi.getWatchHistory.mockResolvedValue([
        makeWatchEntry({ viewedAt: 1_700_000_000 }),
        makeWatchEntry({ viewedAt: 1_720_000_000 }),
        makeWatchEntry({ viewedAt: 1_710_000_000 }),
      ]);

      const ruleGroup = createRuleGroupDto({ dataType: 'movie' });
      const result = await service.get(
        7,
        createMediaItem({ type: 'movie' }),
        'movie',
        ruleGroup,
      );

      expect(result).toEqual(new Date(1_720_000_000 * 1000));
      expect(plexApi.getWatchHistory).toHaveBeenCalledWith(
        '12345',
        true,
        'movie',
        ruleGroup.libraryId,
      );
    });

    it('filters collection counts by rule and manual collection names case-insensitively (id 6)', async () => {
      plexApi.getMetadata.mockResolvedValue(
        makeMetadata({
          Collection: [
            { tag: ' Keep ' },
            { tag: ' CLEANUP GROUP ' },
            { tag: ' manual shelf ' },
          ],
        }),
      );

      const result = await service.get(
        6,
        createMediaItem({ type: 'movie' }),
        'movie',
        createRuleGroupDto({
          dataType: 'movie',
          name: ' cleanup group ',
          collection: {
            manualCollectionName: ' Manual Shelf ',
          } as ReturnType<typeof createRuleGroupDto>['collection'],
        }),
      );

      expect(result).toBe(1);
    });

    it('trims collection names without deduping duplicate values (id 19)', async () => {
      plexApi.getMetadata.mockResolvedValue(
        makeMetadata({
          Collection: [
            { tag: ' Space Saga ' },
            { tag: 'space saga' },
            { tag: ' Space Saga ' },
          ],
        }),
      );

      const result = await service.get(
        19,
        createMediaItem({ type: 'movie' }),
        'movie',
        createRuleGroupDto({ dataType: 'movie' }),
      );

      expect(result).toEqual(['Space Saga', 'space saga', 'Space Saga']);
    });

    it('uses show metadata for episode genre and labels through parent-backed rules (ids 11 and 24)', async () => {
      const episode = makeMetadata({
        ratingKey: 'episode-1',
        type: 'episode',
        grandparentRatingKey: 'show-1',
      });
      const show = makeMetadata({
        ratingKey: 'show-1',
        type: 'show',
        Genre: [{ id: 1, filter: 'genre=1', tag: 'Mystery' }],
        Label: [{ tag: 'Shared Show Label' }],
      });
      plexApi.getMetadata.mockImplementation(async (ratingKey) =>
        ratingKey === 'show-1' ? show : episode,
      );

      const libItem = createMediaItem({ id: 'episode-1', type: 'episode' });

      await expect(
        service.get(
          11,
          libItem,
          'episode',
          createRuleGroupDto({ dataType: 'show' }),
        ),
      ).resolves.toEqual(['Mystery']);
      await expect(
        service.get(
          24,
          libItem,
          'episode',
          createRuleGroupDto({ dataType: 'show' }),
        ),
      ).resolves.toEqual(['Shared Show Label']);
    });

    // A season or episode reads these from its show or season. One that cannot
    // be read is a failed read: answering a value would drop the item from its
    // collection on a blip.
    it.each([
      ['genre', 11, 'season', 'show-1'],
      ['rating_imdbShow', 35, 'episode', 'show-1'],
      ['sw_seasonLastEpisodeAiredAt', 29, 'episode', 'season-1'],
      ['sw_collections_including_parent', 25, 'season', 'show-1'],
      ['sw_collections_including_parent', 25, 'episode', 'show-1'],
    ] as const)(
      'answers undefined for %s (id %i) on a %s when %s cannot be read',
      async (name, id, type, unreadable) => {
        const item = makeMetadata(
          type === 'season'
            ? { ratingKey: 'item-1', type, parentRatingKey: 'show-1' }
            : {
                ratingKey: 'item-1',
                type,
                parentRatingKey: 'season-1',
                grandparentRatingKey: 'show-1',
              },
        );
        plexApi.getMetadata.mockImplementation(async (ratingKey) =>
          ratingKey === 'item-1'
            ? item
            : ratingKey === unreadable
              ? undefined
              : makeMetadata({ ratingKey }),
        );

        await expect(
          service.get(
            id,
            createMediaItem({ id: 'item-1', type }),
            type,
            createRuleGroupDto({ dataType: type }),
          ),
        ).resolves.toBeUndefined();
      },
    );

    it('returns all Plex users that watched every episode in corrected user order (id 12)', async () => {
      plexApi.getMetadata.mockResolvedValue(
        makeMetadata({ ratingKey: 'season-1', type: 'season' }),
      );
      plexApi.getCorrectedUsers.mockResolvedValue([
        makePlexUser({ plexId: 2, username: 'bob' }),
        makePlexUser({ plexId: 1, username: 'alice' }),
        makePlexUser({ plexId: 3, username: 'charlie' }),
      ]);
      plexApi.getChildrenMetadata.mockResolvedValue([
        makeMetadata({ ratingKey: 'episode-1', type: 'episode' }),
        makeMetadata({ ratingKey: 'episode-2', type: 'episode' }),
      ]);
      plexApi.getWatchHistory.mockImplementation(async (ratingKey) => {
        if (ratingKey === 'episode-1') {
          return [
            makeWatchEntry({ accountID: 1 }),
            makeWatchEntry({ accountID: 2 }),
            makeWatchEntry({ accountID: 999 }),
          ];
        }

        return [
          makeWatchEntry({ accountID: 2 }),
          makeWatchEntry({ accountID: 1 }),
        ];
      });

      const result = await service.get(
        12,
        createMediaItem({ type: 'season' }),
        'season',
        createRuleGroupDto({ dataType: 'show' }),
      );

      expect(result).toEqual(['bob', 'alice']);
    });

    it.each([{ propertyId: 12, targetType: 'show' }] as const)(
      'returns no users for property $propertyId when an empty $targetType has no current episodes',
      async ({ propertyId, targetType }) => {
        plexApi.getMetadata.mockResolvedValue(
          makeMetadata({ ratingKey: `${targetType}-1`, type: targetType }),
        );
        plexApi.getCorrectedUsers.mockResolvedValue([
          makePlexUser({ plexId: 1, username: 'alice' }),
          makePlexUser({ plexId: 2, username: 'bob' }),
        ]);
        plexApi.getChildrenMetadata.mockResolvedValue([]);

        const result = await service.get(
          propertyId,
          createMediaItem({ type: targetType }),
          targetType,
          createRuleGroupDto({ dataType: 'show' }),
        );

        expect(result).toEqual([]);
      },
    );

    it('requires a post-add view of every available episode, including specials (id 49)', async () => {
      plexApi.getMetadata.mockResolvedValue(
        makeMetadata({
          ratingKey: 'show-1',
          type: 'show',
          addedAt: 1_700_000_000,
        }),
      );
      plexApi.getCorrectedUsers.mockResolvedValue([
        makePlexUser({ plexId: 2, username: 'bob' }),
        makePlexUser({ plexId: 1, username: 'alice' }),
        makePlexUser({ plexId: 3, username: 'charlie' }),
      ]);
      plexApi.getChildrenMetadata.mockImplementation(async (ratingKey) => {
        if (ratingKey === 'show-1') {
          return [
            makeMetadata({
              ratingKey: 'season-0',
              type: 'season',
              index: 0,
            }),
            makeMetadata({
              ratingKey: 'season-1',
              type: 'season',
              index: 1,
            }),
          ];
        }
        if (ratingKey === 'season-0') {
          return [
            makeMetadata({
              ratingKey: 'special-1',
              type: 'episode',
              index: 1,
            }),
          ];
        }
        return [
          makeMetadata({
            ratingKey: 'episode-1',
            type: 'episode',
            index: 1,
          }),
          makeMetadata({
            ratingKey: 'episode-2',
            type: 'episode',
            index: 2,
          }),
        ];
      });
      plexApi.getWatchHistory.mockImplementation(async (ratingKey) => {
        if (ratingKey === 'special-1') {
          return [
            makeWatchEntry({ accountID: 1, viewedAt: 1_700_000_001 }),
            makeWatchEntry({ accountID: 2, viewedAt: 1_700_000_000 }),
          ];
        }
        return [
          makeWatchEntry({ accountID: 1, viewedAt: 1_700_000_001 }),
          makeWatchEntry({ accountID: 2, viewedAt: 1_700_000_001 }),
        ];
      });

      const result = await service.get(
        ALL_EPISODES_SEEN_SINCE_ADDED_PROP_ID,
        createMediaItem({ type: 'show' }),
        'show',
        createRuleGroupDto({ dataType: 'show' }),
      );

      expect(result).toEqual(['alice']);
      expect(plexApi.getChildrenMetadata).toHaveBeenCalledWith('season-0');
    });

    it.each([
      ALL_EPISODES_SEEN_SINCE_ADDED_PROP_ID,
      WATCHERS_SINCE_ADDED_PROP_ID,
    ])(
      'bounds property %i by the target addedAt, not the episode addedAt',
      async (propertyId) => {
        plexApi.getMetadata.mockResolvedValue(
          makeMetadata({
            ratingKey: 'season-1',
            type: 'season',
            addedAt: 1_700_000_000,
          }),
        );
        plexApi.getCorrectedUsers.mockResolvedValue([
          makePlexUser({ plexId: 1, username: 'alice' }),
        ]);
        // Re-imported episode: newer than the view it retained.
        plexApi.getChildrenMetadata.mockResolvedValue([
          makeMetadata({
            ratingKey: 'episode-1',
            type: 'episode',
            addedAt: 1_800_000_000,
          }),
        ]);
        plexApi.getWatchHistory.mockResolvedValue([
          makeWatchEntry({ accountID: 1, viewedAt: 1_700_000_001 }),
        ]);

        const result = await service.get(
          propertyId,
          createMediaItem({ type: 'season' }),
          'season',
          createRuleGroupDto({ dataType: 'show' }),
        );

        expect(result).toEqual(['alice']);
      },
    );

    it('returns newest show watch date according to the latest season and episode indexes (id 13)', async () => {
      plexApi.getMetadata.mockResolvedValue(
        makeMetadata({ ratingKey: 'show-1', type: 'show' }),
      );
      plexApi.getWatchHistory.mockResolvedValue([
        makeWatchEntry({
          parentIndex: 1,
          index: 10,
          viewedAt: 1_730_000_000,
        }),
        makeWatchEntry({
          parentIndex: 2,
          index: 1,
          viewedAt: 1_720_000_000,
        }),
        makeWatchEntry({
          parentIndex: 2,
          index: 2,
          viewedAt: 1_710_000_000,
        }),
      ]);

      const ruleGroup = createRuleGroupDto({ dataType: 'show' });
      const result = await service.get(
        13,
        createMediaItem({ type: 'show' }),
        'show',
        ruleGroup,
      );

      expect(result).toEqual(new Date(1_710_000_000 * 1000));
      expect(plexApi.getWatchHistory).toHaveBeenCalledWith(
        'show-1',
        true,
        'show',
        ruleGroup.libraryId,
      );
    });

    it('returns season episode counts, watched episode counts, and total views from child metadata and history (ids 14, 15, 17)', async () => {
      plexApi.getMetadata.mockResolvedValue(
        makeMetadata({ ratingKey: 'season-1', type: 'season' }),
      );
      plexApi.getChildrenMetadata.mockResolvedValue([
        makeMetadata({ ratingKey: 'episode-1', type: 'episode' }),
        makeMetadata({ ratingKey: 'episode-2', type: 'episode' }),
      ]);
      plexApi.getWatchHistory.mockImplementation(async (ratingKey) =>
        ratingKey === 'episode-1'
          ? [makeWatchEntry({ accountID: 1 }), makeWatchEntry({ accountID: 2 })]
          : [makeWatchEntry({ accountID: 1 })],
      );

      const libItem = createMediaItem({ type: 'season' });
      const ruleGroup = createRuleGroupDto({ dataType: 'show' });

      await expect(service.get(14, libItem, 'season', ruleGroup)).resolves.toBe(
        2,
      );
      await expect(service.get(15, libItem, 'season', ruleGroup)).resolves.toBe(
        2,
      );
      await expect(service.get(17, libItem, 'season', ruleGroup)).resolves.toBe(
        3,
      );
    });

    it('returns last added and aired episode dates for show and season-scoped rules (ids 16, 27, 29)', async () => {
      const show = makeMetadata({ ratingKey: 'show-1', type: 'show' });
      const seasonOne = makeMetadata({
        ratingKey: 'season-1',
        type: 'season',
        index: 1,
      });
      const seasonTwo = makeMetadata({
        ratingKey: 'season-2',
        type: 'season',
        index: 2,
      });
      const episode = makeMetadata({
        ratingKey: 'episode-1',
        type: 'episode',
        parentRatingKey: 'season-2',
      });
      const finalEpisodes = [
        makeMetadata({
          ratingKey: 'episode-2-1',
          type: 'episode',
          index: 1,
          addedAt: 1_710_000_000,
          originallyAvailableAt: '2024-04-10',
        }),
        makeMetadata({
          ratingKey: 'episode-2-2',
          type: 'episode',
          index: 2,
          addedAt: 1_720_000_000,
          originallyAvailableAt: '2024-04-17',
        }),
      ];
      plexApi.getMetadata.mockImplementation(async (ratingKey) => {
        if (ratingKey === 'episode-1') return episode;
        if (ratingKey === 'season-2') return seasonTwo;
        return show;
      });
      plexApi.getChildrenMetadata.mockImplementation(async (ratingKey) =>
        ratingKey === 'show-1' ? [seasonOne, seasonTwo] : finalEpisodes,
      );

      await expect(
        service.get(
          16,
          createMediaItem({ id: 'show-1', type: 'show' }),
          'show',
          createRuleGroupDto({ dataType: 'show' }),
        ),
      ).resolves.toEqual(new Date(1_720_000_000 * 1000));
      await expect(
        service.get(
          27,
          createMediaItem({ id: 'show-1', type: 'show' }),
          'show',
          createRuleGroupDto({ dataType: 'show' }),
        ),
      ).resolves.toEqual(new Date('2024-04-17'));
      await expect(
        service.get(
          29,
          createMediaItem({ id: 'episode-1', type: 'episode' }),
          'episode',
          createRuleGroupDto({ dataType: 'show' }),
        ),
      ).resolves.toEqual(new Date('2024-04-17'));
    });

    it('returns known show watchers in corrected user order while ignoring unknown accounts (id 18)', async () => {
      plexApi.getMetadata.mockResolvedValue(
        makeMetadata({ ratingKey: 'show-1', type: 'show' }),
      );
      plexApi.getCorrectedUsers.mockResolvedValue([
        makePlexUser({ plexId: 2, username: 'bob' }),
        makePlexUser({ plexId: 1, username: 'alice' }),
        makePlexUser({ plexId: 3, username: 'charlie' }),
      ]);
      plexApi.getWatchHistory.mockResolvedValue([
        makeWatchEntry({ accountID: 1 }),
        makeWatchEntry({ accountID: 999 }),
        makeWatchEntry({ accountID: 2 }),
        makeWatchEntry({ accountID: 1 }),
      ]);

      const ruleGroup = createRuleGroupDto({ dataType: 'show' });
      const result = await service.get(
        18,
        createMediaItem({ type: 'show' }),
        'show',
        ruleGroup,
      );

      expect(result).toEqual(['bob', 'alice']);
      expect(plexApi.getWatchHistory).toHaveBeenCalledWith(
        'show-1',
        true,
        'show',
        ruleGroup.libraryId,
      );
    });

    it.each(['show', 'season'] as const)(
      'returns only users with an episode view after the %s was added (id 50)',
      async (type) => {
        plexApi.getMetadata.mockResolvedValue(
          makeMetadata({
            ratingKey: `${type}-1`,
            type,
            addedAt: 1_700_000_000,
          }),
        );
        plexApi.getCorrectedUsers.mockResolvedValue([
          makePlexUser({ plexId: 2, username: 'bob' }),
          makePlexUser({ plexId: 1, username: 'alice' }),
          makePlexUser({ plexId: 3, username: 'charlie' }),
        ]);
        plexApi.getWatchHistory.mockResolvedValue([
          makeWatchEntry({ accountID: 1, viewedAt: 1_700_000_001 }),
          makeWatchEntry({ accountID: 2, viewedAt: 1_700_000_000 }),
          makeWatchEntry({ accountID: 3, viewedAt: 1_699_999_999 }),
          makeWatchEntry({ accountID: 999, viewedAt: 1_700_000_002 }),
        ]);

        const ruleGroup = createRuleGroupDto({ dataType: 'show' });
        const result = await service.get(
          WATCHERS_SINCE_ADDED_PROP_ID,
          createMediaItem({ type }),
          type,
          ruleGroup,
        );

        expect(result).toEqual(['alice']);
        expect(plexApi.getWatchHistory).toHaveBeenCalledWith(
          `${type}-1`,
          true,
          type,
          ruleGroup.libraryId,
        );
      },
    );

    it.each([
      ALL_EPISODES_SEEN_SINCE_ADDED_PROP_ID,
      WATCHERS_SINCE_ADDED_PROP_ID,
    ])(
      'returns undefined for post-add watcher property %i when addedAt is absent',
      async (propertyId) => {
        plexApi.getMetadata.mockResolvedValue(
          makeMetadata({
            ratingKey: 'season-1',
            type: 'season',
            addedAt: undefined as unknown as number,
          }),
        );
        plexApi.getCorrectedUsers.mockResolvedValue([
          makePlexUser({ plexId: 1, username: 'alice' }),
        ]);
        plexApi.getChildrenMetadata.mockResolvedValue([
          makeMetadata({ ratingKey: 'episode-1', type: 'episode' }),
        ]);
        plexApi.getWatchHistory.mockResolvedValue([
          makeWatchEntry({ accountID: 1, viewedAt: 1_700_000_001 }),
        ]);

        const result = await service.get(
          propertyId,
          createMediaItem({ type: 'season' }),
          'season',
          createRuleGroupDto({ dataType: 'show' }),
        );

        expect(result).toBeUndefined();
      },
    );

    it.each([
      ALL_EPISODES_SEEN_SINCE_ADDED_PROP_ID,
      WATCHERS_SINCE_ADDED_PROP_ID,
    ])(
      'returns undefined for post-add watcher property %i when viewedAt is invalid',
      async (propertyId) => {
        plexApi.getMetadata.mockResolvedValue(
          makeMetadata({
            ratingKey: 'season-1',
            type: 'season',
            addedAt: 1_700_000_000,
          }),
        );
        plexApi.getCorrectedUsers.mockResolvedValue([
          makePlexUser({ plexId: 1, username: 'alice' }),
        ]);
        plexApi.getChildrenMetadata.mockResolvedValue([
          makeMetadata({ ratingKey: 'episode-1', type: 'episode' }),
        ]);
        plexApi.getWatchHistory.mockResolvedValue([
          makeWatchEntry({ accountID: 1, viewedAt: Number.NaN }),
        ]);

        const result = await service.get(
          propertyId,
          createMediaItem({ type: 'season' }),
          'season',
          createRuleGroupDto({ dataType: 'show' }),
        );

        expect(result).toBeUndefined();
      },
    );

    it('dedupes playlists by ratingKey for show-level count and names, then trims names (ids 20 and 21)', async () => {
      plexApi.getMetadata.mockResolvedValue(
        makeMetadata({ ratingKey: 'show-1', type: 'show' }),
      );
      plexApi.getChildrenMetadata.mockImplementation(async (ratingKey) => {
        if (ratingKey === 'show-1') {
          return [
            makeMetadata({ ratingKey: 'season-1', type: 'season', index: 1 }),
          ];
        }

        return [
          makeMetadata({ ratingKey: 'episode-1', type: 'episode', index: 1 }),
          makeMetadata({ ratingKey: 'episode-2', type: 'episode', index: 2 }),
        ];
      });
      plexApi.getPlaylists.mockImplementation(async (ratingKey) => {
        if (ratingKey === 'episode-1') {
          return [
            makePlaylist({ ratingKey: 'playlist-a', title: ' Road Trip ' }),
            makePlaylist({ ratingKey: 'playlist-b', title: 'Evening' }),
          ];
        }

        return [
          makePlaylist({ ratingKey: 'playlist-a', title: ' Duplicate Name ' }),
          makePlaylist({ ratingKey: 'playlist-c', title: ' Finale ' }),
        ];
      });

      const libItem = createMediaItem({ type: 'show' });
      const ruleGroup = createRuleGroupDto({ dataType: 'show' });

      await expect(service.get(20, libItem, 'show', ruleGroup)).resolves.toBe(
        3,
      );
      await expect(
        service.get(21, libItem, 'show', ruleGroup),
      ).resolves.toEqual(['Road Trip', 'Evening', 'Finale']);
    });

    it('trims direct movie playlist names without deduping duplicate values (id 21)', async () => {
      plexApi.getMetadata.mockResolvedValue(
        makeMetadata({ ratingKey: 'movie-1', type: 'movie' }),
      );
      plexApi.getPlaylists.mockResolvedValue([
        makePlaylist({ ratingKey: 'playlist-a', title: ' Road Trip ' }),
        makePlaylist({ ratingKey: 'playlist-b', title: 'Road Trip' }),
        makePlaylist({ ratingKey: 'playlist-c', title: ' Finale ' }),
      ]);

      const result = await service.get(
        21,
        createMediaItem({ id: 'movie-1', type: 'movie' }),
        'movie',
        createRuleGroupDto({ dataType: 'movie' }),
      );

      expect(result).toEqual(['Road Trip', 'Road Trip', 'Finale']);
    });

    // The run's lookup cache keeps one playlist snapshot for the whole run (#4232).
    it.each([
      [20, 'show'],
      [21, 'show'],
      [20, 'movie'],
      [21, 'movie'],
    ] as const)(
      'reads playlists through the run lookup cache (id %i, %s)',
      async (id, type) => {
        plexApi.getMetadata.mockResolvedValue(
          makeMetadata({ ratingKey: 'item-1', type }),
        );
        plexApi.getChildrenMetadata.mockImplementation(async (ratingKey) =>
          ratingKey === 'item-1'
            ? [makeMetadata({ ratingKey: 'season-1', type: 'season' })]
            : [makeMetadata({ ratingKey: 'episode-1', type: 'episode' })],
        );
        plexApi.getPlaylists.mockResolvedValue([makePlaylist()]);
        const run = new ArrLookupCache();

        await service.get(
          id,
          createMediaItem({ id: 'item-1', type }),
          type,
          createRuleGroupDto({ dataType: type }),
          run,
        );

        expect(plexApi.getPlaylists).toHaveBeenCalled();
        expect(
          plexApi.getPlaylists.mock.calls.every(([, memo]) => memo === run),
        ).toBe(true);
      },
    );

    it('returns watchlisted users and boolean watchlisted state using grandparent Plex GUIDs (ids 28 and 30)', async () => {
      const episode = makeMetadata({
        ratingKey: 'episode-1',
        type: 'episode',
        parentRatingKey: 'season-1',
        grandparentRatingKey: 'show-1',
        guid: 'plex://episode/episodeuuid',
      });
      const season = makeMetadata({
        ratingKey: 'season-1',
        type: 'season',
        guid: 'plex://season/seasonuuid',
      });
      const show = makeMetadata({
        ratingKey: 'show-1',
        type: 'show',
        guid: 'plex://show/showuuid',
      });
      plexApi.getMetadata.mockImplementation(async (ratingKey) => {
        if (ratingKey === 'season-1') return season;
        if (ratingKey === 'show-1') return show;
        return episode;
      });
      plexApi.getCorrectedUsers.mockResolvedValue([
        makePlexUser({ plexId: 1, username: 'alice', uuid: 'uuid-a' }),
        makePlexUser({ plexId: 2, username: 'bob', uuid: 'uuid-b' }),
        makePlexUser({ plexId: 3, username: 'charlie' }),
      ]);
      plexApi.getWatchlistIdsForUser.mockImplementation(async (uuid) =>
        uuid === 'uuid-a'
          ? [{ id: 'showuuid', key: '/showuuid', title: 'Show', type: 'show' }]
          : [],
      );

      const libItem = createMediaItem({ id: 'episode-1', type: 'episode' });
      const ruleGroup = createRuleGroupDto({ dataType: 'show' });

      await expect(
        service.get(28, libItem, 'episode', ruleGroup),
      ).resolves.toEqual(['alice']);
      await expect(
        service.get(30, libItem, 'episode', ruleGroup),
      ).resolves.toBe(true);
      expect(plexApi.getWatchlistIdsForUser).toHaveBeenCalledWith(
        'uuid-a',
        'alice',
      );
    });

    it('returns undefined for watchlist properties when no user has a plex.tv uuid (ids 28 and 30)', async () => {
      // plex.tv unreachable: getCorrectedUsers falls back to local accounts
      // without uuids. Must be transient (undefined), not a confirmed
      // empty/false answer (#3307).
      plexApi.getMetadata.mockResolvedValue(
        makeMetadata({
          ratingKey: 'movie-1',
          type: 'movie',
          guid: 'plex://movie/movieuuid',
        }),
      );
      plexApi.getCorrectedUsers.mockResolvedValue([
        makePlexUser({ plexId: 1, username: 'alice' }),
        makePlexUser({ plexId: 2, username: 'bob' }),
      ]);

      const libItem = createMediaItem({ id: 'movie-1', type: 'movie' });
      const ruleGroup = createRuleGroupDto({ dataType: 'movie' });

      await expect(
        service.get(28, libItem, 'movie', ruleGroup),
      ).resolves.toBeUndefined();
      await expect(
        service.get(30, libItem, 'movie', ruleGroup),
      ).resolves.toBeUndefined();
      expect(plexApi.getWatchlistIdsForUser).not.toHaveBeenCalled();
    });

    it('returns undefined for watchlist properties when a watchlist read fails (ids 28 and 30)', async () => {
      // getWatchlistIdsForUser resolves undefined on a failed community API
      // fetch; that must not collapse into "not watchlisted" (#3307).
      plexApi.getMetadata.mockResolvedValue(
        makeMetadata({
          ratingKey: 'movie-1',
          type: 'movie',
          guid: 'plex://movie/movieuuid',
        }),
      );
      plexApi.getCorrectedUsers.mockResolvedValue([
        makePlexUser({ plexId: 1, username: 'alice', uuid: 'uuid-a' }),
      ]);
      plexApi.getWatchlistIdsForUser.mockResolvedValue(undefined);

      const libItem = createMediaItem({ id: 'movie-1', type: 'movie' });
      const ruleGroup = createRuleGroupDto({ dataType: 'movie' });

      await expect(
        service.get(28, libItem, 'movie', ruleGroup),
      ).resolves.toBeUndefined();
      await expect(
        service.get(30, libItem, 'movie', ruleGroup),
      ).resolves.toBeUndefined();
    });

    // A read per item made plex.tv answer 429 (#4256).
    it('reads each watchlist once per run, a failed read included (id 28)', async () => {
      plexApi.getMetadata.mockResolvedValue(
        makeMetadata({
          ratingKey: 'movie-1',
          type: 'movie',
          guid: 'plex://movie/movieuuid',
        }),
      );
      plexApi.getCorrectedUsers.mockResolvedValue([
        makePlexUser({ plexId: 1, username: 'alice', uuid: 'uuid-a' }),
        makePlexUser({ plexId: 2, username: 'bob', uuid: 'uuid-b' }),
      ]);
      plexApi.getWatchlistIdsForUser.mockImplementation(async (uuid) =>
        uuid === 'uuid-a' ? [] : undefined,
      );
      const run = new ArrLookupCache();
      const read = () =>
        service.get(
          28,
          createMediaItem({ id: 'movie-1', type: 'movie' }),
          'movie',
          createRuleGroupDto({ dataType: 'movie' }),
          run,
        );

      await expect(Promise.all([read(), read()])).resolves.toEqual([
        undefined,
        undefined,
      ]);
      await expect(read()).resolves.toBeUndefined();
      expect(plexApi.getWatchlistIdsForUser).toHaveBeenCalledTimes(2);
    });

    it('skips users whose watchlist Plex will not share and keeps evaluating the rest (ids 28 and 30)', async () => {
      // getWatchlistIdsForUser resolves null for a private watchlist. That is
      // permanent, so it must not stall the rule the way a failed read does
      // (#3395).
      plexApi.getMetadata.mockResolvedValue(
        makeMetadata({
          ratingKey: 'movie-1',
          type: 'movie',
          guid: 'plex://movie/movieuuid',
        }),
      );
      plexApi.getCorrectedUsers.mockResolvedValue([
        makePlexUser({ plexId: 1, username: 'alice', uuid: 'uuid-a' }),
        makePlexUser({ plexId: 2, username: 'bob', uuid: 'uuid-b' }),
      ]);
      plexApi.getWatchlistIdsForUser.mockImplementation(async (uuid) =>
        uuid === 'uuid-a'
          ? null
          : [
              {
                id: 'movieuuid',
                key: '/movieuuid',
                title: 'Fixture Movie',
                type: 'movie',
              },
            ],
      );

      const libItem = createMediaItem({ id: 'movie-1', type: 'movie' });
      const ruleGroup = createRuleGroupDto({ dataType: 'movie' });

      await expect(
        service.get(28, libItem, 'movie', ruleGroup),
      ).resolves.toEqual(['bob']);
      await expect(service.get(30, libItem, 'movie', ruleGroup)).resolves.toBe(
        true,
      );
    });

    it('reports nobody when every watchlist is private (ids 28 and 30)', async () => {
      plexApi.getMetadata.mockResolvedValue(
        makeMetadata({
          ratingKey: 'movie-1',
          type: 'movie',
          guid: 'plex://movie/movieuuid',
        }),
      );
      plexApi.getCorrectedUsers.mockResolvedValue([
        makePlexUser({ plexId: 1, username: 'alice', uuid: 'uuid-a' }),
      ]);
      plexApi.getWatchlistIdsForUser.mockResolvedValue(null);

      const libItem = createMediaItem({ id: 'movie-1', type: 'movie' });
      const ruleGroup = createRuleGroupDto({ dataType: 'movie' });

      await expect(
        service.get(28, libItem, 'movie', ruleGroup),
      ).resolves.toEqual([]);
      await expect(service.get(30, libItem, 'movie', ruleGroup)).resolves.toBe(
        false,
      );
    });

    it('stays transient without querying plex.tv when the item has no plex guid (ids 28 and 30)', async () => {
      // Legacy-agent, unmatched and personal media carry a non-plex:// guid and
      // cannot be correlated with a watchlist. Answering "nobody" would let them
      // match a "not watchlisted" rule, so it stays transient - it just no
      // longer throws its way there.
      plexApi.getMetadata.mockResolvedValue(
        makeMetadata({
          ratingKey: 'movie-1',
          type: 'movie',
          guid: 'local://movie-1',
        }),
      );

      const libItem = createMediaItem({ id: 'movie-1', type: 'movie' });
      const ruleGroup = createRuleGroupDto({ dataType: 'movie' });

      await expect(
        service.get(28, libItem, 'movie', ruleGroup),
      ).resolves.toBeUndefined();
      await expect(
        service.get(30, libItem, 'movie', ruleGroup),
      ).resolves.toBeUndefined();
      expect(plexApi.getCorrectedUsers).not.toHaveBeenCalled();
      expect(plexApi.getWatchlistIdsForUser).not.toHaveBeenCalled();
    });

    it.each([
      { id: 31, name: 'rating_imdb', expected: 7.8 },
      { id: 32, name: 'rating_rottenTomatoesCritic', expected: 6.6 },
      { id: 33, name: 'rating_rottenTomatoesAudience', expected: 8.1 },
      { id: 34, name: 'rating_tmdb', expected: 7.4 },
    ])('returns external media rating for $name (id $id)', async (rule) => {
      plexApi.getMetadata.mockResolvedValue(
        makeMetadata({
          Rating: [
            { image: 'imdb://image.rating', type: 'audience', value: 7.8 },
            {
              image: 'rottentomatoes://critic.rating',
              type: 'critic',
              value: 6.6,
            },
            {
              image: 'rottentomatoes://audience.rating',
              type: 'audience',
              value: 8.1,
            },
            {
              image: 'themoviedb://audience.rating',
              type: 'audience',
              value: 7.4,
            },
          ],
        }),
      );

      const result = await service.get(
        rule.id,
        createMediaItem({ type: 'movie' }),
        'movie',
        createRuleGroupDto({ dataType: 'movie' }),
      );

      expect(result).toBe(rule.expected);
    });

    it.each([
      { id: 35, name: 'rating_imdbShow', expected: 8.8 },
      { id: 36, name: 'rating_rottenTomatoesCriticShow', expected: 7.2 },
      { id: 37, name: 'rating_rottenTomatoesAudienceShow', expected: 8.5 },
      { id: 38, name: 'rating_tmdbShow', expected: 8.3 },
    ])('returns grandparent show rating for $name (id $id)', async (rule) => {
      const episode = makeMetadata({
        ratingKey: 'episode-1',
        type: 'episode',
        grandparentRatingKey: 'show-1',
      });
      const show = makeMetadata({
        ratingKey: 'show-1',
        type: 'show',
        Rating: [
          { image: 'imdb://image.rating', type: 'audience', value: 8.8 },
          {
            image: 'rottentomatoes://critic.rating',
            type: 'critic',
            value: 7.2,
          },
          {
            image: 'rottentomatoes://audience.rating',
            type: 'audience',
            value: 8.5,
          },
          {
            image: 'themoviedb://audience.rating',
            type: 'audience',
            value: 8.3,
          },
        ],
      });
      plexApi.getMetadata.mockImplementation(async (ratingKey) =>
        ratingKey === 'show-1' ? show : episode,
      );

      const result = await service.get(
        rule.id,
        createMediaItem({ id: 'episode-1', type: 'episode' }),
        'episode',
        createRuleGroupDto({ dataType: 'show' }),
      );

      expect(result).toBe(rule.expected);
    });

    // A show has no show above it. Plex threw on the missing parent, and the
    // outer catch turned "does not apply" into the transient signal, stalling
    // the rule; Jellyfin and Emby already answer null here.
    it.each([35])(
      'returns null for show ratings evaluated on a show itself (id %i)',
      async (id) => {
        plexApi.getMetadata.mockResolvedValue(
          makeMetadata({ ratingKey: 'show-1', type: 'show', Rating: [] }),
        );

        await expect(
          service.get(
            id,
            createMediaItem({ id: 'show-1', type: 'show' }),
            'show',
            createRuleGroupDto({ dataType: 'show' }),
          ),
        ).resolves.toBeNull();
      },
    );

    it('counts regular and smart collections while excluding rule-managed regular collections (id 39)', async () => {
      plexApi.getMetadata.mockResolvedValue(
        makeMetadata({
          ratingKey: 'movie-1',
          type: 'movie',
          Collection: [
            { tag: ' Keepers ' },
            { tag: ' cleanup group ' },
            { tag: ' Manual Shelf ' },
          ],
        }),
      );
      plexApi.getCollections.mockResolvedValue([
        makeCollection({
          ratingKey: 'smart-1',
          title: 'Smart Keepers',
          smart: true,
        }),
        makeCollection({ ratingKey: 'normal-1', title: 'Normal Keepers' }),
      ]);
      plexApi.getCollectionChildren.mockResolvedValue([
        makeLibraryItem({ ratingKey: 'movie-1' }),
      ]);

      const result = await service.get(
        39,
        createMediaItem({ id: 'movie-1', type: 'movie' }),
        'movie',
        createRuleGroupDto({
          dataType: 'movie',
          libraryId: 'lib-1',
          name: 'Cleanup Group',
          collection: {
            manualCollectionName: 'manual shelf',
          } as ReturnType<typeof createRuleGroupDto>['collection'],
        }),
      );

      expect(result).toBe(2);
      expect(plexApi.getCollections).toHaveBeenCalledWith('lib-1', 'movie');
    });

    it('counts parent, grandparent, and smart collection memberships for episode rules (id 40)', async () => {
      const episode = makeMetadata({
        ratingKey: 'episode-1',
        type: 'episode',
        parentRatingKey: 'season-1',
        grandparentRatingKey: 'show-1',
        Collection: [{ tag: ' Episode Set ' }],
      });
      const season = makeMetadata({
        ratingKey: 'season-1',
        type: 'season',
        Collection: [{ tag: ' Season Set ' }],
      });
      const show = makeMetadata({
        ratingKey: 'show-1',
        type: 'show',
        Collection: [{ tag: ' Cleanup Group ' }],
      });
      plexApi.getMetadata.mockImplementation(async (ratingKey) => {
        if (ratingKey === 'season-1') return season;
        if (ratingKey === 'show-1') return show;
        return episode;
      });
      plexApi.getCollections.mockResolvedValue([
        makeCollection({
          ratingKey: 'smart-1',
          title: 'Smart Show',
          smart: true,
        }),
      ]);
      plexApi.getCollectionChildren.mockResolvedValue([
        makeLibraryItem({ ratingKey: 'episode-1' }),
        makeLibraryItem({ ratingKey: 'season-1' }),
        makeLibraryItem({ ratingKey: 'show-1' }),
      ]);

      const result = await service.get(
        40,
        createMediaItem({ id: 'episode-1', type: 'episode' }),
        'episode',
        createRuleGroupDto({
          dataType: 'show',
          libraryId: 'lib-1',
          name: ' cleanup group ',
        }),
      );

      expect(result).toBe(5);
      expect(plexApi.getCollections).toHaveBeenCalledWith('lib-1');
    });

    it('de-duplicates on raw value then trims when aggregating parent and smart collections (id 41)', async () => {
      const episode = makeMetadata({
        ratingKey: 'episode-1',
        type: 'episode',
        parentRatingKey: 'season-1',
        grandparentRatingKey: 'show-1',
        Collection: [{ tag: ' Space Saga ' }],
      });
      const season = makeMetadata({
        ratingKey: 'season-1',
        type: 'season',
        Collection: [{ tag: 'Space Saga' }, { tag: ' Season Set ' }],
      });
      const show = makeMetadata({
        ratingKey: 'show-1',
        type: 'show',
        Collection: [{ tag: 'Space Saga' }],
      });
      plexApi.getMetadata.mockImplementation(async (ratingKey) => {
        if (ratingKey === 'season-1') return season;
        if (ratingKey === 'show-1') return show;
        return episode;
      });
      plexApi.getCollections.mockResolvedValue([
        makeCollection({
          ratingKey: 'smart-1',
          title: 'Space Saga',
          smart: true,
        }),
      ]);
      plexApi.getCollectionChildren.mockResolvedValue([
        makeLibraryItem({ ratingKey: 'episode-1' }),
      ]);

      const result = await service.get(
        41,
        createMediaItem({ id: 'episode-1', type: 'episode' }),
        'episode',
        createRuleGroupDto({ dataType: 'show', libraryId: 'lib-1' }),
      );

      // Pre-refactor behaviour (#1630): dedupe runs on the RAW tag, so the
      // exact-equal 'Space Saga' from season, show and the smart collection
      // collapse to one - but the episode's ' Space Saga ' (whitespace variant)
      // survives the raw dedupe and only trims afterwards, leaving two entries.
      expect(result).toEqual(['Space Saga', 'Space Saga', 'Season Set']);
    });

    it('de-duplicates on raw value then trims when including smart collections (id 42)', async () => {
      plexApi.getMetadata.mockResolvedValue(
        makeMetadata({
          ratingKey: 'movie-1',
          type: 'movie',
          Collection: [
            { tag: 'Space Saga' },
            { tag: ' Space Saga ' },
            { tag: 'Movies' },
          ],
        }),
      );
      plexApi.getCollections.mockResolvedValue([
        makeCollection({
          ratingKey: 'smart-1',
          title: 'Space Saga',
          smart: true,
        }),
      ]);
      plexApi.getCollectionChildren.mockResolvedValue([
        makeLibraryItem({ ratingKey: 'movie-1' }),
      ]);

      const result = await service.get(
        42,
        createMediaItem({ id: 'movie-1', type: 'movie' }),
        'movie',
        createRuleGroupDto({ dataType: 'movie', libraryId: 'lib-1' }),
      );

      // The exact-equal 'Space Saga' (metadata + smart) collapse; the whitespace
      // variant ' Space Saga ' survives the raw dedupe -> a post-trim duplicate.
      expect(result).toEqual(['Space Saga', 'Space Saga', 'Movies']);
      expect(plexApi.getCollections).toHaveBeenCalledWith('lib-1', 'movie');
    });

    it('trims parent collection names without deduping when smart collections are not included (ids 25 and 26)', async () => {
      const episode = makeMetadata({
        ratingKey: 'episode-1',
        type: 'episode',
        parentRatingKey: 'season-1',
        grandparentRatingKey: 'show-1',
        Collection: [{ tag: ' Episode Set ' }],
      });
      const season = makeMetadata({
        ratingKey: 'season-1',
        type: 'season',
        Collection: [{ tag: 'Episode Set' }, { tag: ' Season Set ' }],
      });
      const show = makeMetadata({
        ratingKey: 'show-1',
        type: 'show',
        Collection: [{ tag: ' Cleanup Group ' }],
      });
      plexApi.getMetadata.mockImplementation(async (ratingKey) => {
        if (ratingKey === 'season-1') return season;
        if (ratingKey === 'show-1') return show;
        return episode;
      });

      const libItem = createMediaItem({ id: 'episode-1', type: 'episode' });
      const ruleGroup = createRuleGroupDto({
        dataType: 'show',
        name: 'cleanup group',
      });

      await expect(
        service.get(25, libItem, 'episode', ruleGroup),
      ).resolves.toBe(3);
      await expect(
        service.get(26, libItem, 'episode', ruleGroup),
      ).resolves.toEqual([
        'Episode Set',
        'Episode Set',
        'Season Set',
        'Cleanup Group',
      ]);
    });
  });

  describe('metadata-backed properties', () => {
    // studios (46), franchise_name (52), franchise_nextReleaseDate (54)
    it.each([46, 52, 54])(
      'preserves undefined for property %i so a failed lookup stays transient',
      async (propId) => {
        metadataRuleValueService.getStudios.mockResolvedValue(undefined);
        metadataRuleValueService.getFranchiseValue.mockResolvedValue(undefined);

        await expect(
          service.get(propId, createMediaItem({ type: 'movie' })),
        ).resolves.toBeUndefined();
      },
    );
  });

  describe('sw_markedWatchedEpisodes (id 45)', () => {
    const MARKED_WATCHED_PROP_ID = 45;

    it('returns Plex viewedLeafCount (watched state, including manual marks)', async () => {
      const libItem = createMediaItem({ id: PLEX_ITEM_ID, type: 'show' });
      plexApi.getMetadata.mockResolvedValue(
        makeMetadata({ type: 'show', leafCount: 22, viewedLeafCount: 22 }),
      );

      const result = await service.get(MARKED_WATCHED_PROP_ID, libItem);

      expect(result).toBe(22);
    });
  });

  describe('collection_siblings_lastViewedAt (id 44)', () => {
    const COLLECTION_SIBLINGS_PROP_ID = 44;

    it('returns the newest viewedAt across siblings, aggregating per-user history', async () => {
      plexApi.getMetadata.mockResolvedValue(
        makeMetadata({
          Collection: [{ tag: 'Franchise A Collection' }],
        }),
      );
      plexApi.getCollections.mockResolvedValue([
        makeCollection({
          ratingKey: 'coll-1',
          title: 'Franchise A Collection',
        }),
        makeCollection({ ratingKey: 'coll-2', title: 'Unrelated Collection' }),
      ]);
      plexApi.getCollectionChildren.mockResolvedValue([
        makeLibraryItem({ ratingKey: '12345' }),
        makeLibraryItem({ ratingKey: 'sibling-a' }),
        makeLibraryItem({ ratingKey: 'sibling-b' }),
      ]);
      plexApi.getWatchHistory.mockImplementation(async (rk) => {
        if (rk === '12345') {
          return [makeWatchEntry({ viewedAt: 1_700_000_000, accountID: 1 })];
        }
        if (rk === 'sibling-a') {
          // A non-admin user watched this sibling - only visible via history.
          return [makeWatchEntry({ viewedAt: 1_710_000_000, accountID: 2 })];
        }
        return [];
      });

      const libItem = createMediaItem({ type: 'movie' });
      const ruleGroup = createRuleGroupDto({
        dataType: 'movie',
        libraryId: 'lib-1',
        name: 'My cleanup group',
      });

      const result = await service.get(
        COLLECTION_SIBLINGS_PROP_ID,
        libItem,
        'movie',
        ruleGroup,
      );

      expect(result).toEqual(new Date(1_710_000_000 * 1000));
      expect(plexApi.getCollections).toHaveBeenCalledWith('lib-1', 'movie');
      expect(plexApi.getCollectionChildren).toHaveBeenCalledTimes(1);
      expect(plexApi.getCollectionChildren).toHaveBeenCalledWith('coll-1');
      expect(plexApi.getWatchHistory).toHaveBeenCalledWith(
        '12345',
        true,
        'movie',
        'lib-1',
      );
      expect(plexApi.getWatchHistory).toHaveBeenCalledWith(
        'sibling-a',
        true,
        'movie',
        'lib-1',
      );
      expect(plexApi.getWatchHistory).toHaveBeenCalledWith(
        'sibling-b',
        true,
        'movie',
        'lib-1',
      );
    });

    it('returns null when the movie is in no collections', async () => {
      plexApi.getMetadata.mockResolvedValue(makeMetadata({ Collection: [] }));

      const result = await service.get(
        COLLECTION_SIBLINGS_PROP_ID,
        createMediaItem({ type: 'movie' }),
        'movie',
        createRuleGroupDto({ dataType: 'movie', libraryId: 'lib-1' }),
      );

      expect(result).toBeNull();
      expect(plexApi.getCollections).not.toHaveBeenCalled();
      expect(plexApi.getWatchHistory).not.toHaveBeenCalled();
    });

    it("ignores the rule group's own managed collection", async () => {
      plexApi.getMetadata.mockResolvedValue(
        makeMetadata({
          Collection: [
            { tag: 'Franchise A Collection' },
            { tag: 'My cleanup group' },
          ],
        }),
      );
      plexApi.getCollections.mockResolvedValue([
        makeCollection({
          ratingKey: 'coll-1',
          title: 'Franchise A Collection',
        }),
        makeCollection({ ratingKey: 'coll-own', title: 'My cleanup group' }),
      ]);
      plexApi.getCollectionChildren.mockResolvedValue([
        makeLibraryItem({ ratingKey: '12345' }),
      ]);
      plexApi.getWatchHistory.mockResolvedValue([
        makeWatchEntry({ viewedAt: 1_690_000_000, accountID: 1 }),
      ]);

      const result = await service.get(
        COLLECTION_SIBLINGS_PROP_ID,
        createMediaItem({ type: 'movie' }),
        'movie',
        createRuleGroupDto({
          dataType: 'movie',
          libraryId: 'lib-1',
          name: 'My cleanup group',
        }),
      );

      expect(result).toEqual(new Date(1_690_000_000 * 1000));
      expect(plexApi.getCollectionChildren).toHaveBeenCalledTimes(1);
      expect(plexApi.getCollectionChildren).toHaveBeenCalledWith('coll-1');
    });
  });

  describe('seenBy (id 1)', () => {
    it('maps watch-history account ids to known Plex usernames', async () => {
      plexApi.getMetadata.mockResolvedValue(makeMetadata());
      plexApi.getCorrectedUsers.mockResolvedValue([
        makePlexUser({ plexId: 2, username: 'bob' }),
        makePlexUser({ plexId: 1, username: 'alice' }),
        makePlexUser({ plexId: 3, username: 'charlie' }),
      ]);
      plexApi.getWatchHistory.mockResolvedValue([
        makeWatchEntry({ accountID: 1 }),
        makeWatchEntry({ accountID: 999 }),
        makeWatchEntry({ accountID: 2 }),
      ]);

      const ruleGroup = createRuleGroupDto({ dataType: 'movie' });
      const result = await service.get(
        SEEN_BY_PROP_ID,
        createMediaItem({ type: 'movie' }),
        'movie',
        ruleGroup,
      );

      expect(result).toEqual(['bob', 'alice']);
      expect(plexApi.getWatchHistory).toHaveBeenCalledWith(
        '12345',
        true,
        'movie',
        ruleGroup.libraryId,
      );
    });

    it('returns [] for confirmed-empty history (no one has watched the item)', async () => {
      plexApi.getMetadata.mockResolvedValue(makeMetadata());
      plexApi.getCorrectedUsers.mockResolvedValue([
        makePlexUser({ plexId: 1, username: 'alice' }),
      ]);
      plexApi.getWatchHistory.mockResolvedValue([]);

      const result = await service.get(
        SEEN_BY_PROP_ID,
        createMediaItem({ type: 'movie' }),
      );

      expect(result).toEqual([]);
    });

    it('returns undefined when watch-history lookup fails so the comparator skips the item rather than misclassifying it as "viewed by no one"', async () => {
      plexApi.getMetadata.mockResolvedValue(makeMetadata());
      plexApi.getCorrectedUsers.mockResolvedValue([
        makePlexUser({ plexId: 1, username: 'alice' }),
      ]);
      plexApi.getWatchHistory.mockRejectedValue(new Error('plex unreachable'));

      const result = await service.get(
        SEEN_BY_PROP_ID,
        createMediaItem({ type: 'movie' }),
      );

      expect(result).toBeUndefined();
    });

    it('returns undefined when the plex.tv username enrichment fails so degraded names never mis-evaluate rules (#3307)', async () => {
      plexApi.getMetadata.mockResolvedValue(makeMetadata());
      plexApi.getCorrectedUsers.mockRejectedValue(
        new Error('plex.tv user data unavailable'),
      );
      plexApi.getWatchHistory.mockResolvedValue([
        makeWatchEntry({ accountID: 1 }),
      ]);

      const result = await service.get(
        SEEN_BY_PROP_ID,
        createMediaItem({ type: 'movie' }),
      );

      expect(result).toBeUndefined();
    });
  });

  describe('sw_lastWatched (id 13) - Newest episode view date', () => {
    const SW_LAST_WATCHED_PROP_ID = 13;

    const getLastWatched = () =>
      service.get(
        SW_LAST_WATCHED_PROP_ID,
        createMediaItem({ type: 'show' }),
        'show',
        createRuleGroupDto({ dataType: 'show' }),
      );

    it('uses the most recent view when the newest episode was watched more than once', async () => {
      plexApi.getMetadata.mockResolvedValue(
        makeMetadata({ ratingKey: 'show-1', type: 'show' }),
      );
      // getWatchHistory returns viewedAt-descending (the wrapper queries
      // sort=viewedAt:desc). The newest episode (s2e2) appears twice; the stable
      // descending sorts must keep the most recent view first, so its latest
      // view date wins rather than an older one.
      plexApi.getWatchHistory.mockResolvedValue([
        makeWatchEntry({ parentIndex: 2, index: 2, viewedAt: 1_700_000_900 }),
        makeWatchEntry({ parentIndex: 2, index: 1, viewedAt: 1_700_000_500 }),
        makeWatchEntry({ parentIndex: 2, index: 2, viewedAt: 1_700_000_100 }),
      ]);

      await expect(getLastWatched()).resolves.toEqual(
        new Date(1_700_000_900 * 1000),
      );
    });

    // #3083: getWatchHistory returns [] for a confirmed-empty history, and [] is
    // truthy - the getter must return null (never watched), not read viewedAt off
    // undefined and throw (which the outer catch would surface as a transient
    // undefined, wrongly preserving the item in its collection).
    it('returns null for a confirmed-empty history (never watched)', async () => {
      plexApi.getMetadata.mockResolvedValue(
        makeMetadata({ ratingKey: 'show-1', type: 'show' }),
      );
      plexApi.getWatchHistory.mockResolvedValue([]);

      await expect(getLastWatched()).resolves.toBeNull();
    });
  });

  describe('sw_lastViewedAtThroughSeason (id 48)', () => {
    const ruleGroup = createRuleGroupDto({ dataType: 'show' });
    const makeEpisodeWatchEntry = (
      overrides: Partial<PlexSeenBy> = {},
    ): PlexSeenBy => makeWatchEntry({ type: 'episode', ...overrides });

    const getSeasonViewDate = (
      seasonIndex: number | undefined,
      parentRatingKey = 'show-1',
    ) => {
      const ratingKey = `season-${seasonIndex}`;
      const season = makeMetadata({
        ratingKey,
        parentRatingKey,
        type: 'season',
        index: seasonIndex,
      });
      plexApi.getMetadata.mockImplementation(async (requestedRatingKey) =>
        requestedRatingKey === ratingKey ? season : undefined,
      );

      return service.get(
        48,
        createMediaItem({ id: ratingKey, type: 'season' }),
        'season',
        ruleGroup,
      );
    };

    it('returns null when applied to a non-season item', async () => {
      const show = makeMetadata({ ratingKey: 'show-1', type: 'show' });
      plexApi.getMetadata.mockResolvedValue(show);

      await expect(
        service.get(
          48,
          createMediaItem({ id: 'show-1', type: 'show' }),
          'show',
          ruleGroup,
        ),
      ).resolves.toBeNull();
    });

    it('returns the latest chronological view from the current or an earlier regular season', async () => {
      plexApi.getWatchHistory.mockResolvedValue([
        makeEpisodeWatchEntry({ parentIndex: 0, viewedAt: 1_750_000_000 }),
        makeEpisodeWatchEntry({
          ratingKey: 'deleted-episode',
          parentIndex: 1,
          viewedAt: 1_730_000_000,
        }),
        makeEpisodeWatchEntry({ parentIndex: 3, viewedAt: 1_720_000_000 }),
        makeEpisodeWatchEntry({ parentIndex: 4, viewedAt: Number.NaN }),
      ]);

      const result = await getSeasonViewDate(3);

      expect(result).toEqual(new Date(1_730_000_000 * 1000));
      expect(plexApi.getWatchHistory).toHaveBeenCalledWith(
        'show-1',
        true,
        'show',
        ruleGroup.libraryId,
      );
      expect(plexApi.getChildrenMetadata).not.toHaveBeenCalled();
    });

    it('uses only specials when evaluating Season 0', async () => {
      plexApi.getWatchHistory.mockResolvedValue([
        makeEpisodeWatchEntry({ parentIndex: 0, viewedAt: 1_730_000_000 }),
        makeEpisodeWatchEntry({ parentIndex: 1, viewedAt: 1_740_000_000 }),
      ]);

      const result = await getSeasonViewDate(0);

      expect(result).toEqual(new Date(1_730_000_000 * 1000));
    });

    it('returns null when there are no qualifying views', async () => {
      plexApi.getWatchHistory.mockResolvedValue([
        makeEpisodeWatchEntry({ parentIndex: 0, viewedAt: 1_730_000_000 }),
        makeEpisodeWatchEntry({ parentIndex: 3, viewedAt: 1_740_000_000 }),
      ]);

      const result = await getSeasonViewDate(2);

      expect(result).toBeNull();
    });

    it('returns undefined when Plex history cannot identify the viewed season', async () => {
      plexApi.getWatchHistory.mockResolvedValue([
        makeEpisodeWatchEntry({
          parentIndex: undefined,
          viewedAt: 1_730_000_000,
        }),
      ]);

      const result = await getSeasonViewDate(2);

      expect(result).toBeUndefined();
    });

    it.each([-1, 8_640_000_000_001])(
      'returns undefined for invalid qualifying view date %s',
      async (viewedAt) => {
        plexApi.getWatchHistory.mockResolvedValue([
          makeEpisodeWatchEntry({ parentIndex: 2, viewedAt }),
        ]);

        const result = await getSeasonViewDate(2);

        expect(result).toBeUndefined();
      },
    );
  });

  describe('sw_lastEpisodeAddedAt (id 16) - Last episode added at', () => {
    const ruleGroup = createRuleGroupDto({ dataType: 'show' });

    it('returns the newest episode added date across all seasons', async () => {
      plexApi.getMetadata.mockResolvedValue(
        makeMetadata({ ratingKey: 'show-1', type: 'show' }),
      );
      plexApi.getChildrenMetadata.mockImplementation(async (ratingKey) => {
        if (ratingKey === 'show-1') {
          return [
            makeMetadata({ ratingKey: 'season-1', type: 'season', index: 1 }),
            makeMetadata({ ratingKey: 'season-2', type: 'season', index: 2 }),
          ];
        }
        if (ratingKey === 'season-1') {
          return [
            makeMetadata({
              ratingKey: 'episode-1',
              type: 'episode',
              index: 1,
              addedAt: 1_768_000_000,
            }),
          ];
        }
        if (ratingKey === 'season-2') {
          return [
            makeMetadata({
              ratingKey: 'episode-2',
              type: 'episode',
              index: 1,
              addedAt: 1_700_000_000,
            }),
          ];
        }
        return [];
      });

      await expect(
        service.get(
          16,
          createMediaItem({ id: 'show-1', type: 'show' }),
          'show',
          ruleGroup,
        ),
      ).resolves.toEqual(new Date(1_768_000_000 * 1000));
    });

    it('returns the newest added date when an earlier episode in a season was added last', async () => {
      const season = makeMetadata({
        ratingKey: 'season-1',
        type: 'season',
        index: 1,
      });
      plexApi.getMetadata.mockResolvedValue(season);
      plexApi.getChildrenMetadata.mockResolvedValue([
        makeMetadata({
          ratingKey: 'episode-1',
          type: 'episode',
          index: 1,
          addedAt: 1_768_000_000,
        }),
        makeMetadata({
          ratingKey: 'episode-2',
          type: 'episode',
          index: 2,
          addedAt: 1_700_000_000,
        }),
      ]);

      await expect(
        service.get(
          16,
          createMediaItem({ id: 'season-1', type: 'season' }),
          'season',
          ruleGroup,
        ),
      ).resolves.toEqual(new Date(1_768_000_000 * 1000));
    });

    it('returns null when no episode has an added date', async () => {
      const season = makeMetadata({
        ratingKey: 'season-1',
        type: 'season',
        index: 1,
      });
      plexApi.getMetadata.mockResolvedValue(season);
      plexApi.getChildrenMetadata.mockResolvedValue([
        makeMetadata({
          ratingKey: 'episode-1',
          type: 'episode',
          index: 1,
          addedAt: undefined,
        }),
      ]);

      await expect(
        service.get(
          16,
          createMediaItem({ id: 'season-1', type: 'season' }),
          'season',
          ruleGroup,
        ),
      ).resolves.toBeNull();
    });
  });
});
