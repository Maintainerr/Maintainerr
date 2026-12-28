import { TracearrHistoryItem } from '@maintainerr/contracts';
import { Repository } from 'typeorm';
import {
  createCollection,
  createMediaItem,
  createMockLogger,
} from '../../../../test/utils/data';
import { MediaServerFactory } from '../../api/media-server/media-server.factory';
import {
  TracearrApiService,
  TracearrHistoryIndex,
} from '../../api/tracearr-api/tracearr-api.service';
import { Collection } from '../../collections/entities/collection.entities';
import { RuleDto } from '../dtos/rule.dto';
import { RuleGroupDto } from '../dtos/ruleGroup.dto';
import { TracearrGetterService } from './tracearr-getter.service';

const SEEN_BY = 0;
const ALL_EPISODES_SEEN_BY = 1;
const VIEW_COUNT = 3;
const LAST_VIEWED_AT = 4;
const AMOUNT_OF_VIEWS = 5;
const VIEWED_EPISODES = 6;
const LAST_WATCHED = 7;
const VIEW_COUNT_BY_USER = 9;
const WATCH_TIME_BY_USER = 10;
const LAST_VIEWED_AT_BY_USER = 11;
const LAST_PLAYED_AT = 12;
const WATCH_TIME = 13;

const USER_ID = '22222222-2222-4222-8222-222222222222';

const historyItem = (
  id: string,
  properties: Partial<TracearrHistoryItem> = {},
): TracearrHistoryItem => ({
  id,
  server_id: '11111111-1111-4111-8111-111111111111',
  server_type: 'jellyfin',
  media_type: 'episode',
  rating_key: 'episode-1',
  parent_rating_key: null,
  grandparent_rating_key: 'show-1',
  season_number: 1,
  episode_number: 1,
  percent_complete: 100,
  watched: true,
  started_at: '2026-01-01T00:00:00.000Z',
  stopped_at: '2026-01-01T01:00:00.000Z',
  user: { id: USER_ID },
  ...properties,
});

const createHistoryIndex = (
  rows: TracearrHistoryItem[],
): TracearrHistoryIndex =>
  TracearrApiService.prototype['createHistoryIndex'](
    new Map(rows.map((row) => [row.id, row])),
  );

const ruleGroup = { collection: { id: 1 } } as RuleGroupDto;

const createService = (
  rows: TracearrHistoryItem[],
  options: {
    watchedPercentOverride?: number | null;
    episodeIds?: string[];
    historyAvailable?: boolean;
    libraryItems?: string[];
    // Plex has a trash, Jellyfin and Emby don't.
    trash?: string[];
  } = {},
) => {
  const tracearrApi = {
    getHistoryIndex: jest
      .fn()
      .mockReturnValue(
        options.historyAvailable === false
          ? undefined
          : createHistoryIndex(rows),
      ),
    prefetchHistory: jest.fn().mockResolvedValue(undefined),
    getUsernamesByTracearrUserId: jest
      .fn()
      .mockReturnValue(new Map([[USER_ID, ['alice']]])),
    getEpisodeIds: jest.fn().mockResolvedValue(options.episodeIds ?? []),
  } as unknown as jest.Mocked<TracearrApiService>;
  const collectionRepository = {
    findOne: jest.fn().mockResolvedValue(
      createCollection({
        tautulliWatchedPercentOverride: options.watchedPercentOverride ?? null,
      }),
    ),
  } as unknown as jest.Mocked<Repository<Collection>>;

  return {
    service: new TracearrGetterService(
      tracearrApi,
      {
        getService: async () => ({
          supportsFeature: () => options.trash !== undefined,
          itemExists: async (id: string) =>
            options.libraryItems?.includes(id) ?? false,
          getMetadata: async (id: string, { trashState = false } = {}) =>
            [...(options.libraryItems ?? []), ...options.trash].includes(id)
              ? createMediaItem({
                  id,
                  trashed: trashState && options.trash.includes(id),
                })
              : undefined,
        }),
      } as unknown as MediaServerFactory,
      collectionRepository,
      createMockLogger(),
    ),
    tracearrApi,
    collectionRepository,
  };
};

describe('TracearrGetterService', () => {
  const movie = createMediaItem({
    type: 'movie',
    id: 'movie-1',
    addedAt: new Date('2026-01-02T00:00:00.000Z'),
  });
  const show = createMediaItem({
    type: 'show',
    id: 'show-1',
    addedAt: new Date('2026-01-02T00:00:00.000Z'),
  });
  const episode = createMediaItem({
    type: 'episode',
    id: 'episode-1',
    parentId: 'season-1',
    grandparentId: 'show-1',
    addedAt: new Date('2026-01-02T00:00:00.000Z'),
  });

  describe('per-user properties', () => {
    const OTHER_USER_ID = '44444444-4444-4444-8444-444444444444';
    const rule = { username: 'alice' } as never;
    const movieRow = (
      id: string,
      properties: Partial<TracearrHistoryItem> = {},
    ) =>
      historyItem(id, {
        media_type: 'movie',
        rating_key: 'movie-1',
        grandparent_rating_key: null,
        season_number: null,
        episode_number: null,
        ...properties,
      });

    const rows = [
      movieRow('33333333-3333-4333-8333-333333333333', {
        duration_ms: 1_800_000,
      }),
      movieRow('55555555-5555-4555-8555-555555555555', {
        watched: false,
        percent_complete: 30,
        duration_ms: 900_000,
      }),
      movieRow('66666666-6666-4666-8666-666666666666', {
        user: { id: OTHER_USER_ID },
        duration_ms: 3_600_000,
      }),
    ];

    const withUsers = (
      usernamesByTracearrUserId: Map<string, string[]> | undefined,
    ) => {
      const created = createService(rows);
      (
        created.tracearrApi.getUsernamesByTracearrUserId as jest.Mock
      ).mockReturnValue(usernamesByTracearrUserId);
      return created.service;
    };

    const users = new Map([
      [USER_ID, ['alice']],
      [OTHER_USER_ID, ['bob']],
    ]);

    it('counts only the picked user, and only their watched plays', async () => {
      const service = withUsers(users);

      await expect(
        service.get(VIEW_COUNT_BY_USER, movie, ruleGroup, rule),
      ).resolves.toBe(1);
      await expect(
        service.get(LAST_VIEWED_AT_BY_USER, movie, ruleGroup, rule),
      ).resolves.toEqual(new Date('2026-01-01T01:00:00.000Z'));
    });

    it('sums every play of the picked user, in minutes', async () => {
      const service = withUsers(users);

      await expect(
        service.get(WATCH_TIME_BY_USER, movie, ruleGroup, rule),
      ).resolves.toBe(45);
    });

    it('sums every play of every user for watchTime, in minutes', async () => {
      const service = withUsers(users);

      await expect(service.get(WATCH_TIME, movie, ruleGroup)).resolves.toBe(
        105,
      );
    });

    // Zero here would read as "this user never watched it" and let a rule that
    // protects rewatched media sweep it instead.
    it.each([
      { when: 'the rule has no user', ruleDto: {} as never, usernames: users },
      {
        when: 'Tracearr has no account for the user',
        ruleDto: rule,
        usernames: new Map(),
      },
      {
        when: 'the Tracearr user lookup failed',
        ruleDto: rule,
        usernames: undefined,
      },
    ])('skips the item when $when', async ({ ruleDto, usernames }) => {
      const service = withUsers(usernames);

      await expect(
        service.get(VIEW_COUNT_BY_USER, movie, ruleGroup, ruleDto),
      ).resolves.toBeUndefined();
    });
  });

  it('returns users who watched every episode from the media-server catalog', async () => {
    const { service } = createService(
      [
        historyItem('33333333-3333-4333-8333-333333333333', {
          rating_key: 'episode-1',
        }),
        historyItem('44444444-4444-4444-8444-444444444444', {
          rating_key: 'episode-2',
        }),
      ],
      { episodeIds: ['episode-1', 'episode-2'] },
    );

    await expect(
      service.get(ALL_EPISODES_SEEN_BY, show, ruleGroup),
    ).resolves.toEqual(['alice']);
  });

  it('counts watched movie chains for viewCount', async () => {
    const { service } = createService([
      historyItem('33333333-3333-4333-8333-333333333333', {
        media_type: 'movie',
        rating_key: 'movie-1',
        grandparent_rating_key: null,
      }),
      historyItem('44444444-4444-4444-8444-444444444444', {
        media_type: 'movie',
        rating_key: 'movie-1',
        grandparent_rating_key: null,
      }),
    ]);

    await expect(service.get(VIEW_COUNT, movie, ruleGroup)).resolves.toBe(2);
  });

  // The distinguishing behaviour: lastViewedAt only sees watched rows,
  // lastPlayedAt sees every session Tracearr recorded.
  it('reports a play that never reached the watched threshold for lastPlayedAt', async () => {
    const { service } = createService([
      historyItem('33333333-3333-4333-8333-333333333333', {
        media_type: 'movie',
        rating_key: 'movie-1',
        grandparent_rating_key: null,
        watched: false,
        percent_complete: 25,
        stopped_at: '2026-01-03T01:00:00.000Z',
      }),
    ]);

    await expect(service.get(LAST_VIEWED_AT, movie, ruleGroup)).resolves.toBe(
      null,
    );
    await expect(
      service.get(LAST_PLAYED_AT, movie, ruleGroup),
    ).resolves.toEqual(new Date('2026-01-03T01:00:00.000Z'));
  });

  it('dates a play that is still running by its start', async () => {
    const { service } = createService([
      historyItem('33333333-3333-4333-8333-333333333333', {
        media_type: 'movie',
        rating_key: 'movie-1',
        started_at: '2026-01-03T01:00:00.000Z',
        stopped_at: null,
      }),
    ]);

    await expect(
      service.get(LAST_VIEWED_AT, movie, ruleGroup),
    ).resolves.toEqual(new Date('2026-01-03T01:00:00.000Z'));
  });

  it('prefetches and reads a fresh index when no snapshot is held', async () => {
    const { service, tracearrApi } = createService([]);
    const freshIndex = createHistoryIndex([
      historyItem('33333333-3333-4333-8333-333333333333', {
        media_type: 'movie',
        rating_key: 'movie-1',
        grandparent_rating_key: null,
      }),
    ]);
    tracearrApi.getHistoryIndex.mockReset();
    tracearrApi.getHistoryIndex
      .mockReturnValueOnce(undefined)
      .mockReturnValue(freshIndex);

    await expect(service.get(VIEW_COUNT, movie, ruleGroup)).resolves.toBe(1);

    expect(tracearrApi.prefetchHistory).toHaveBeenCalledTimes(1);
  });

  it('counts distinct watched episode keys for sw_viewedEpisodes', async () => {
    const { service } = createService([
      historyItem('33333333-3333-4333-8333-333333333333'),
      historyItem('44444444-4444-4444-8444-444444444444'),
      historyItem('55555555-5555-4555-8555-555555555555', {
        rating_key: 'episode-2',
        episode_number: 2,
      }),
      historyItem('66666666-6666-4666-8666-666666666666', {
        rating_key: null,
        episode_number: 3,
      }),
    ]);

    await expect(service.get(VIEWED_EPISODES, show, ruleGroup)).resolves.toBe(
      2,
    );
  });

  it('returns the latest-numbered watched episode date for sw_lastWatched', async () => {
    const { service } = createService([
      historyItem('33333333-3333-4333-8333-333333333333', {
        season_number: 1,
        episode_number: 9,
        stopped_at: '2026-01-04T01:00:00.000Z',
      }),
      historyItem('44444444-4444-4444-8444-444444444444', {
        rating_key: 'episode-2',
        season_number: 2,
        episode_number: 2,
        stopped_at: '2026-01-03T01:00:00.000Z',
      }),
    ]);

    await expect(service.get(LAST_WATCHED, show, ruleGroup)).resolves.toEqual(
      new Date('2026-01-03T01:00:00.000Z'),
    );
  });

  it('ignores watched episodes without season or episode numbers for sw_lastWatched', async () => {
    const unnumbered = historyItem('33333333-3333-4333-8333-333333333333', {
      season_number: null,
      episode_number: null,
    });
    const { service } = createService([
      unnumbered,
      historyItem('44444444-4444-4444-8444-444444444444', {
        rating_key: 'episode-2',
        season_number: 2,
        episode_number: 1,
        stopped_at: '2026-01-03T01:00:00.000Z',
      }),
    ]);

    await expect(service.get(LAST_WATCHED, show, ruleGroup)).resolves.toEqual(
      new Date('2026-01-03T01:00:00.000Z'),
    );

    // Watched all the same: it must not read as never.
    await expect(
      createService([unnumbered]).service.get(LAST_WATCHED, show, ruleGroup),
    ).resolves.toBeUndefined();
  });

  it('skips user IDs that no longer map to a media-server account', async () => {
    const departedUserId = '77777777-7777-4777-8777-777777777777';
    const { service, tracearrApi } = createService([
      historyItem('33333333-3333-4333-8333-333333333333', {
        media_type: 'movie',
        rating_key: 'movie-1',
        grandparent_rating_key: null,
      }),
      historyItem('44444444-4444-4444-8444-444444444444', {
        media_type: 'movie',
        rating_key: 'movie-1',
        grandparent_rating_key: null,
        user: { id: departedUserId },
      }),
    ]);
    tracearrApi.getUsernamesByTracearrUserId.mockReturnValue(
      new Map([[USER_ID, ['alice']]]),
    );

    await expect(service.get(SEEN_BY, movie, ruleGroup)).resolves.toEqual([
      'alice',
    ]);
  });

  it('uses the collection watched-percent override instead of Tracearr watched', async () => {
    const { service } = createService(
      [
        historyItem('33333333-3333-4333-8333-333333333333', {
          media_type: 'movie',
          rating_key: 'movie-1',
          grandparent_rating_key: null,
          watched: false,
          percent_complete: 70,
        }),
      ],
      { watchedPercentOverride: 60 },
    );

    await expect(service.get(VIEW_COUNT, movie, ruleGroup)).resolves.toBe(1);
  });

  it('treats an episode omitted by Tracearrs two-minute floor as unviewed', async () => {
    const { service } = createService([
      historyItem('33333333-3333-4333-8333-333333333333', {
        rating_key: 'another-episode',
      }),
    ]);

    await expect(service.get(VIEW_COUNT, movie, ruleGroup)).resolves.toBe(0);
  });

  it('skips unobserved media added before Tracearr history begins', async () => {
    const olderMovie = createMediaItem({
      type: 'movie',
      id: 'movie-1',
      addedAt: new Date('2025-01-01T00:00:00.000Z'),
    });
    const { service } = createService([
      historyItem('33333333-3333-4333-8333-333333333333', {
        rating_key: 'another-episode',
      }),
    ]);

    await expect(
      service.get(VIEW_COUNT, olderMovie, ruleGroup),
    ).resolves.toBeUndefined();
  });

  describe('a movie that was removed and added again', () => {
    const readded = createMediaItem({
      type: 'movie',
      id: 'new-copy',
      title: 'Sample Movie',
      // An id a media server pads is the same id, and a zero is none.
      providerIds: { imdb: ['tt1'], tmdb: ['01'], tvdb: ['0'] },
      addedAt: new Date('2026-06-01T00:00:00.000Z'),
    });
    const play = (
      id: number,
      properties: Partial<TracearrHistoryItem>,
    ): TracearrHistoryItem =>
      historyItem(`${id}3333333-3333-4333-8333-333333333333`, {
        media_type: 'movie',
        rating_key: 'old-copy',
        grandparent_rating_key: null,
        tmdb_id: 1,
        ...properties,
      });

    it.each([
      { propertyId: VIEW_COUNT },
      { propertyId: LAST_VIEWED_AT },
      { propertyId: LAST_PLAYED_AT },
      { propertyId: WATCH_TIME },
      { propertyId: SEEN_BY },
      { propertyId: VIEW_COUNT_BY_USER, username: 'alice' },
    ])(
      'has no value for property $propertyId while only the removed copy was watched',
      async ({ propertyId, username }) => {
        const { service } = createService([play(1, {})]);

        await expect(
          service.get(propertyId, readded, ruleGroup, { username } as RuleDto),
        ).resolves.toBeUndefined();
      },
    );

    it.each([
      {
        name: 'unknown when the old copy is in the trash',
        plays: [play(1, { tmdb_id: null, imdb_id: 'tt1' })],
        trash: ['old-copy'],
        views: undefined,
      },
      {
        name: 'unknown when the old play names no copy',
        plays: [play(1, { rating_key: null })],
        views: undefined,
      },
      {
        name: 'unknown when the old play carries no ids but the same title',
        plays: [play(1, { tmdb_id: null, media_title: 'Sample movie' })],
        trash: [],
        views: undefined,
      },
      {
        name: 'unknown when only the title can be compared',
        plays: [
          play(1, { tmdb_id: null, tvdb_id: 1, media_title: 'Sample Movie' }),
        ],
        views: undefined,
      },
      {
        name: 'unknown when only its own play knows the id they share',
        plays: [
          play(1, { tmdb_id: null, tvdb_id: 7, media_title: 'Old Title' }),
          play(2, { rating_key: 'new-copy', watched: false, tvdb_id: 7 }),
        ],
        views: undefined,
      },
      {
        name: 'unknown when the new copy was started but not watched',
        plays: [
          play(1, { tmdb_id: null, tvdb_id: 7, media_title: 'Sample Movie' }),
          // Played while the media server took it for another movie.
          play(2, {
            rating_key: 'new-copy',
            watched: false,
            tmdb_id: 3,
            tvdb_id: 8,
          }),
        ],
        views: undefined,
      },
      {
        name: 'its own once the new copy is watched',
        plays: [play(1, {}), play(2, { rating_key: 'new-copy' })],
        views: 1,
      },
      {
        name: 'none when the other copy is still in the library',
        plays: [play(1, {})],
        libraryItems: ['old-copy'],
        views: 0,
      },
      {
        name: 'none when the other copy is still in the Plex library',
        plays: [play(1, {})],
        libraryItems: ['old-copy'],
        trash: [],
        views: 0,
      },
      {
        name: 'none when only this copy was started',
        plays: [play(1, { rating_key: 'new-copy', watched: false })],
        views: 0,
      },
      {
        name: 'none when the movie it was once taken for was played',
        plays: [
          play(1, { tmdb_id: 3, tvdb_id: 8 }),
          play(2, {
            rating_key: 'new-copy',
            watched: false,
            tmdb_id: 3,
            tvdb_id: 8,
          }),
          play(3, {
            rating_key: 'new-copy',
            watched: false,
            imdb_id: 'tt1',
            tmdb_id: 3,
          }),
        ],
        views: 0,
      },
      {
        name: 'none when an episode carries the same id',
        plays: [play(1, { media_type: 'episode' })],
        views: 0,
      },
      {
        name: 'none when another movie with the same title was played',
        plays: [
          play(1, { tmdb_id: 2, media_title: 'Sample Movie' }),
          play(2, { tmdb_id: null, media_title: 'Sample Movie' }),
        ],
        views: 0,
      },
    ])('views are $name', async ({ plays, views, ...options }) => {
      // Tracearr's history starts before the movie was added.
      const earlier = play(9, { tmdb_id: 2, rating_key: 'another-movie' });
      const { service } = createService([earlier, ...plays], options);

      await expect(service.get(VIEW_COUNT, readded, ruleGroup)).resolves.toBe(
        views,
      );
    });
  });

  it('scopes Jellyfin and Emby season rows by show key and season number', async () => {
    const season = createMediaItem({
      type: 'season',
      id: 'season-2',
      parentId: 'show-1',
      index: 2,
    });
    const { service } = createService([
      historyItem('33333333-3333-4333-8333-333333333333', {
        parent_rating_key: null,
        season_number: 2,
      }),
      historyItem('44444444-4444-4444-8444-444444444444', {
        parent_rating_key: null,
        season_number: 1,
      }),
    ]);

    await expect(service.get(AMOUNT_OF_VIEWS, season, ruleGroup)).resolves.toBe(
      1,
    );
  });

  it.each<[string, Partial<TracearrHistoryItem>, number | undefined]>([
    // Its season's id, or its episode, says whose play it is.
    ['one of its id', { parent_rating_key: 'season-2' }, 2],
    ['one of its episode', { rating_key: 'episode-1' }, 2],
    ['one of another season', { parent_rating_key: 'season-0' }, 1],
    ['its episodes cannot be read', { rating_key: 'episode-1' }, undefined],
  ])(
    'counts a play without a season number for its own season: %s',
    async (what, properties, views) => {
      const season = createMediaItem({
        type: 'season',
        id: 'season-2',
        parentId: 'show-1',
        index: 2,
      });
      const { service, tracearrApi } = createService(
        [
          historyItem('33333333-3333-4333-8333-333333333333', {
            season_number: 2,
          }),
          historyItem('44444444-4444-4444-8444-444444444444', {
            season_number: null,
            ...properties,
          }),
        ],
        { episodeIds: ['episode-1'] },
      );
      if (what.includes('cannot')) {
        tracearrApi.getEpisodeIds.mockRejectedValue(new Error('unreachable'));
      }

      expect(await service.get(AMOUNT_OF_VIEWS, season, ruleGroup)).toBe(views);
    },
  );

  it.each([
    ALL_EPISODES_SEEN_BY,
    // A property that does not apply to this item type answers null, the
    // definitive "does not apply". The transient signal froze the whole group,
    // because the executor sweeps a library at a single dataType.
  ])('skips show property %i for a movie', async (propertyId) => {
    const { service, tracearrApi } = createService([]);

    await expect(service.get(propertyId, movie, ruleGroup)).resolves.toBeNull();
    expect(tracearrApi.prefetchHistory).not.toHaveBeenCalled();
  });

  it.each([SEEN_BY])(
    'skips movie property %i for an episode',
    async (propertyId) => {
      const { service, tracearrApi } = createService([]);

      await expect(
        service.get(propertyId, episode, ruleGroup),
      ).resolves.toBeNull();
      expect(tracearrApi.prefetchHistory).not.toHaveBeenCalled();
    },
  );

  it.each([{ propertyId: SEEN_BY, libItem: movie }])(
    'returns undefined for property $propertyId when the index is unavailable',
    async ({ propertyId, libItem }) => {
      const { service, tracearrApi } = createService([], {
        historyAvailable: false,
      });

      await expect(
        service.get(propertyId, libItem, ruleGroup),
      ).resolves.toBeUndefined();
      expect(tracearrApi.prefetchHistory).toHaveBeenCalledTimes(1);
    },
  );
});
