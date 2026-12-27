import {
  MediaItem,
  MediaServerType,
  TracearrHistoryItem,
} from '@maintainerr/contracts';
import { BadGatewayException } from '@nestjs/common';
import { Mocked, TestBed } from '@suites/unit';
import { AxiosError, AxiosResponse } from 'axios';
import { createMediaItem } from '../../../../test/utils/data';
import { MediaServerFactory } from '../media-server/media-server.factory';
import { SettingsDataService } from '../../settings/settings-data.service';
import {
  findPlaysOfOtherCopies,
  TracearrApiService,
} from './tracearr-api.service';

jest.mock('./tracearr-api.constants', () => ({
  ...jest.requireActual('./tracearr-api.constants'),
  TRACEARR_HISTORY_MAX_RECORDS: 3,
}));

const apiMock = {
  getWithoutCache: jest.fn(),
  getRawWithoutCache: jest.fn(),
};

jest.mock('./helpers/tracearr-api.helper', () => ({
  ...jest.requireActual('./helpers/tracearr-api.helper'),
  TracearrApi: jest.fn().mockImplementation(() => apiMock),
}));

const SERVER_ID = '11111111-1111-4111-8111-111111111111';
const USER_ID = '22222222-2222-4222-8222-222222222222';

const historyRow = (id: string, ratingKey: string): TracearrHistoryItem => ({
  id,
  server_id: SERVER_ID,
  server_type: 'plex',
  media_type: 'movie',
  rating_key: ratingKey,
  parent_rating_key: null,
  grandparent_rating_key: null,
  season_number: null,
  episode_number: null,
  percent_complete: 100,
  watched: true,
  started_at: '2026-01-01T00:00:00.000Z',
  stopped_at: '2026-01-01T01:00:00.000Z',
  user: { id: USER_ID },
});

const CONFIRMING_LIBRARY = {
  data: Array.from({ length: 6 }, (_unused, i) => ({
    rating_key: `confirm-${i}`,
    title: 'Confirming Title',
    added_at: '2026-01-01T00:00:00.000Z',
  })),
};

const serversResponse = (
  ...servers: { id: string; name: string; type: string }[]
) => ({
  data: {
    data: servers.map(({ id, name, type }) => ({
      server_id: id,
      server_name: name,
      server_type: type,
    })),
    tracearr_version: 'v2.8.3',
  },
});

const usersPage = {
  data: [
    {
      id: USER_ID,
      accounts: [
        {
          server_id: SERVER_ID,
          server_type: 'plex',
          external_user_id: 'account-1',
        },
      ],
    },
  ],
  meta: { nextCursor: null, pageSize: 100 },
};

describe('TracearrApiService', () => {
  let service: TracearrApiService;
  let settings: Mocked<SettingsDataService>;
  let mediaServerFactory: Mocked<MediaServerFactory>;

  beforeEach(async () => {
    apiMock.getWithoutCache.mockReset();
    apiMock.getRawWithoutCache.mockReset();

    const { unit, unitRef } =
      await TestBed.solitary(TracearrApiService).compile();
    service = unit;
    settings = unitRef.get(
      SettingsDataService,
    ) as unknown as Mocked<SettingsDataService>;
    mediaServerFactory = unitRef.get(MediaServerFactory);
    mediaServerFactory.getService.mockResolvedValue({
      getUsers: jest
        .fn()
        .mockResolvedValue([{ id: 'account-1', name: 'alice' }]),
      getChildrenMetadata: jest.fn().mockResolvedValue([]),
      getMetadata: jest.fn(async () => ({
        title: 'Confirming Title',
        addedAt: new Date('2026-01-01T00:00:00.000Z'),
      })),
      itemExists: jest.fn().mockResolvedValue(true),
    } as never);
    Object.assign(settings, {
      media_server_type: MediaServerType.PLEX,
      tracearr_url: 'http://tracearr.local',
      tracearr_api_key: 'trr_pub_token',
      tracearr_server_id: SERVER_ID,
    });
    service.init();
  });

  it('builds a complete paged history index and user-account mapping', async () => {
    const first = {
      ...historyRow('33333333-3333-4333-8333-333333333333', 'movie-1'),
      tmdb_id: 1,
    };
    const second = {
      ...historyRow('44444444-4444-4444-8444-444444444444', 'movie-2'),
      media_title: 'Sample Movie',
    };
    apiMock.getWithoutCache.mockImplementation(async (endpoint: string) => {
      if (endpoint === '/recently-added') {
        return CONFIRMING_LIBRARY;
      }
      if (endpoint === '/history') {
        const calls = apiMock.getWithoutCache.mock.calls.filter(
          (call) => call[0] === '/history',
        );
        return calls.length === 1
          ? { data: [first], meta: { nextCursor: 'page-2', pageSize: 100 } }
          : { data: [second], meta: { nextCursor: null, pageSize: 100 } };
      }
      return usersPage;
    });

    await service.prefetchHistory();

    expect(service.getHistoryIndex()?.rowsByRatingKey.get('movie-1')).toEqual([
      first,
    ]);
    expect(service.getHistoryIndex()?.rowsByRatingKey.get('movie-2')).toEqual([
      second,
    ]);
    expect(
      findPlaysOfOtherCopies(
        service.getHistoryIndex(),
        createMediaItem({
          title: 'Sample Movie',
          providerIds: { imdb: [], tmdb: ['1'], tvdb: [] },
        }),
      ),
    ).toHaveLength(2);
    // The fixture account carries no username, so the live media-server
    // account list fills in.
    expect(service.getUsernamesByTracearrUserId()?.get(USER_ID)).toEqual([
      'alice',
    ]);
  });

  // A username that maps to no Tracearr user means "unknown user" to the
  // per-user properties, so users without history must still be mapped. One
  // name per account: Tracearr re-reads the media server's username on every
  // sync (plex.tv on Plex), so its copy is authoritative and emitting the
  // local spelling too would count one viewer twice in the watcher lists.
  it('maps every Tracearr user to the username Tracearr read off the media server', async () => {
    const OTHER_USER_ID = '55555555-5555-4555-8555-555555555555';
    apiMock.getWithoutCache.mockImplementation(async (endpoint: string) => {
      if (endpoint === '/recently-added') {
        return CONFIRMING_LIBRARY;
      }
      if (endpoint === '/history') {
        return {
          data: [historyRow('33333333-3333-4333-8333-333333333333', 'movie-1')],
          meta: { nextCursor: null, pageSize: 100 },
        };
      }
      return {
        data: [
          {
            id: USER_ID,
            accounts: [
              {
                server_id: SERVER_ID,
                server_type: 'plex',
                external_user_id: 'account-1',
                username: 'alice.on.plex.tv',
              },
            ],
          },
          {
            id: OTHER_USER_ID,
            accounts: [
              {
                server_id: SERVER_ID,
                server_type: 'plex',
                external_user_id: 'account-2',
                username: 'bob',
              },
            ],
          },
        ],
        meta: { nextCursor: null, pageSize: 100 },
      };
    });

    await service.prefetchHistory();

    expect(service.getUsernamesByTracearrUserId()?.get(USER_ID)).toEqual([
      'alice.on.plex.tv',
    ]);
    expect(service.getUsernamesByTracearrUserId()?.get(OTHER_USER_ID)).toEqual([
      'bob',
    ]);
  });

  // Tracearr keeps a departed account in the identity, flagged with removed_at.
  // Resolving it would let a per-user rule read "watched nothing" for someone
  // the server no longer has, instead of skipping the item.
  it('does not resolve an account Tracearr marks as removed', async () => {
    apiMock.getWithoutCache.mockImplementation(async (endpoint: string) => {
      if (endpoint === '/recently-added') {
        return CONFIRMING_LIBRARY;
      }
      if (endpoint === '/history') {
        return {
          data: [historyRow('33333333-3333-4333-8333-333333333333', 'movie-1')],
          meta: { nextCursor: null, pageSize: 100 },
        };
      }
      return {
        data: [
          {
            id: USER_ID,
            accounts: [
              {
                server_id: SERVER_ID,
                server_type: 'plex',
                external_user_id: 'account-1',
                username: 'alice',
                removed_at: '2026-08-01T00:00:00.000Z',
              },
            ],
          },
        ],
        meta: { nextCursor: null, pageSize: 100 },
      };
    });

    await service.prefetchHistory();

    expect(service.getUsernamesByTracearrUserId()?.has(USER_ID)).toBe(false);
  });

  it('keeps mapping real users when an account has no external user id', async () => {
    const UNKNOWN_USER_ID = '66666666-6666-4666-8666-666666666666';
    apiMock.getWithoutCache.mockImplementation(async (endpoint: string) => {
      if (endpoint === '/recently-added') {
        return CONFIRMING_LIBRARY;
      }
      if (endpoint === '/history') {
        return {
          data: [historyRow('33333333-3333-4333-8333-333333333333', 'movie-1')],
          meta: { nextCursor: null, pageSize: 100 },
        };
      }
      return {
        data: [
          {
            id: UNKNOWN_USER_ID,
            accounts: [
              {
                server_id: SERVER_ID,
                server_type: 'plex',
                external_user_id: '',
                username: 'Unknown',
              },
            ],
          },
          {
            id: USER_ID,
            accounts: [
              {
                server_id: SERVER_ID,
                server_type: 'plex',
                external_user_id: 'account-1',
                username: 'alice',
              },
            ],
          },
        ],
        meta: { nextCursor: null, pageSize: 100 },
      };
    });

    await service.prefetchHistory();

    expect(service.getUsernamesByTracearrUserId()?.get(USER_ID)).toEqual([
      'alice',
    ]);
    expect(
      service.getUsernamesByTracearrUserId()?.get(UNKNOWN_USER_ID),
    ).toEqual(['Unknown']);
  });

  it('stops an incremental sweep after it reaches a previously indexed chain', async () => {
    const known = historyRow('33333333-3333-4333-8333-333333333333', 'movie-1');
    const newer = historyRow('44444444-4444-4444-8444-444444444444', 'movie-2');
    let sweep = 0;
    apiMock.getWithoutCache.mockImplementation(async (endpoint: string) => {
      if (endpoint === '/users') {
        return usersPage;
      }
      if (endpoint === '/recently-added') {
        return CONFIRMING_LIBRARY;
      }
      sweep += 1;
      if (sweep === 1) {
        return { data: [known], meta: { nextCursor: null, pageSize: 100 } };
      }
      return {
        data: [newer, known],
        meta: { nextCursor: 'older-page', pageSize: 100 },
      };
    });

    await service.prefetchHistory();
    await service.prefetchHistory();

    expect(
      apiMock.getWithoutCache.mock.calls.filter(
        (call) => call[0] === '/history',
      ),
    ).toHaveLength(2);
    expect(service.getHistoryIndex()?.rowsByRatingKey.get('movie-2')).toEqual([
      newer,
    ]);
  });

  it('refreshes unfinished chains beyond the first known chain', async () => {
    const known = historyRow('33333333-3333-4333-8333-333333333333', 'movie-1');
    const unfinished = {
      ...historyRow('44444444-4444-4444-8444-444444444444', 'movie-2'),
      stopped_at: null,
    };
    const refreshed = {
      ...unfinished,
      stopped_at: '2026-01-02T01:00:00.000Z',
    };
    let sweep = 0;
    apiMock.getWithoutCache.mockImplementation(async (endpoint: string) => {
      if (endpoint === '/users') {
        return usersPage;
      }
      if (endpoint === '/recently-added') {
        return CONFIRMING_LIBRARY;
      }
      sweep += 1;
      if (sweep === 1) {
        return {
          data: [known, unfinished],
          meta: { nextCursor: null, pageSize: 100 },
        };
      }
      if (sweep === 2) {
        return {
          data: [
            historyRow('55555555-5555-4555-8555-555555555555', 'movie-3'),
            known,
          ],
          meta: { nextCursor: 'page-2', pageSize: 100 },
        };
      }
      return {
        data: [refreshed],
        meta: { nextCursor: null, pageSize: 100 },
      };
    });

    await service.prefetchHistory();
    await service.prefetchHistory();

    expect(
      service.getHistoryIndex()?.rowsById.get(unfinished.id)?.stopped_at,
    ).toBe('2026-01-02T01:00:00.000Z');
  });

  it('drops unfinished chains missing from a completed sweep', async () => {
    const known = historyRow('33333333-3333-4333-8333-333333333333', 'movie-1');
    const unfinished = {
      ...historyRow('44444444-4444-4444-8444-444444444444', 'movie-2'),
      stopped_at: null,
    };
    let sweep = 0;
    apiMock.getWithoutCache.mockImplementation(async (endpoint: string) => {
      if (endpoint === '/users') {
        return usersPage;
      }
      if (endpoint === '/recently-added') {
        return CONFIRMING_LIBRARY;
      }
      sweep += 1;
      if (sweep === 1) {
        return {
          data: [known, unfinished],
          meta: { nextCursor: null, pageSize: 100 },
        };
      }
      if (sweep === 2) {
        return {
          data: [known],
          meta: { nextCursor: 'page-2', pageSize: 100 },
        };
      }
      return { data: [], meta: { nextCursor: null, pageSize: 100 } };
    });

    await service.prefetchHistory();
    await service.prefetchHistory();

    expect(service.getHistoryIndex()?.rowsById.has(unfinished.id)).toBe(false);
  });

  it('does not expose an index after a later cursor page fails', async () => {
    const first = historyRow('33333333-3333-4333-8333-333333333333', 'movie-1');
    apiMock.getWithoutCache.mockImplementation(async (endpoint: string) => {
      if (endpoint === '/recently-added') {
        return CONFIRMING_LIBRARY;
      }
      if (endpoint === '/history') {
        const calls = apiMock.getWithoutCache.mock.calls.filter(
          (call) => call[0] === '/history',
        );
        return calls.length === 1
          ? { data: [first], meta: { nextCursor: 'page-2', pageSize: 100 } }
          : undefined;
      }
      return usersPage;
    });

    await service.prefetchHistory();

    expect(service.getHistoryIndex()).toBeUndefined();
  });

  it('does not expose an empty history index', async () => {
    apiMock.getWithoutCache.mockImplementation(async (endpoint: string) => {
      if (endpoint === '/recently-added') {
        return CONFIRMING_LIBRARY;
      }
      if (endpoint === '/history') {
        return { data: [], meta: { nextCursor: null, pageSize: 100 } };
      }
      return usersPage;
    });

    await service.prefetchHistory();

    expect(service.getHistoryIndex()).toBeUndefined();
  });

  it('abandons an oversized Tracearr history snapshot', async () => {
    apiMock.getWithoutCache.mockResolvedValue({
      data: [
        historyRow('33333333-3333-4333-8333-333333333333', 'movie-1'),
        historyRow('44444444-4444-4444-8444-444444444444', 'movie-2'),
        historyRow('55555555-5555-4555-8555-555555555555', 'movie-3'),
        historyRow('66666666-6666-4666-8666-666666666666', 'movie-4'),
      ],
      meta: { nextCursor: null, pageSize: 100 },
    });

    await service.prefetchHistory();

    expect(service.getHistoryIndex()).toBeUndefined();
  });

  it('tests the connection with the Tracearr version it reports', async () => {
    apiMock.getRawWithoutCache.mockResolvedValue(serversResponse());

    await expect(
      service.testConnection({
        url: 'http://tracearr.local',
        apiKey: 'trr_pub_token',
      }),
    ).resolves.toEqual({ status: 'OK', code: 1, message: 'v2.8.3' });
  });

  it('offers only the Tracearr server matching the configured media server', async () => {
    const jellyfinServerId = '66666666-6666-4666-8666-666666666666';
    Object.assign(settings, { media_server_type: MediaServerType.PLEX });
    apiMock.getRawWithoutCache.mockResolvedValue(
      serversResponse(
        { id: SERVER_ID, name: 'Dev Plex', type: 'plex' },
        { id: jellyfinServerId, name: 'Dev Jellyfin', type: 'jellyfin' },
      ),
    );

    await expect(
      service.getServers({
        url: 'http://tracearr.local',
        apiKey: 'trr_pub_token',
      }),
    ).resolves.toEqual([{ id: SERVER_ID, name: 'Dev Plex' }]);
  });

  it('resolves the server itself when a media server switch cleared it', async () => {
    Object.assign(settings, { tracearr_server_id: undefined });
    service.init();
    apiMock.getRawWithoutCache.mockResolvedValue(
      serversResponse({ id: SERVER_ID, name: 'Dev Plex', type: 'plex' }),
    );
    apiMock.getWithoutCache.mockImplementation(async (endpoint: string) => {
      if (endpoint === '/recently-added') {
        return CONFIRMING_LIBRARY;
      }
      if (endpoint === '/history') {
        return {
          data: [historyRow('33333333-3333-4333-8333-333333333333', 'movie-1')],
          meta: { nextCursor: null, pageSize: 100 },
        };
      }
      return usersPage;
    });

    await service.prefetchHistory();

    expect(service.getHistoryIndex()?.rowsByRatingKey.has('movie-1')).toBe(
      true,
    );
  });

  it('picks the server whose library the media server actually has', async () => {
    const otherPlexId = '77777777-7777-4777-8777-777777777777';
    Object.assign(settings, { media_server_type: MediaServerType.PLEX });
    mediaServerFactory.getService.mockResolvedValue({
      getUsers: jest.fn().mockResolvedValue([{ id: 'account-1', name: 'a' }]),
      getChildrenMetadata: jest.fn().mockResolvedValue([]),
      // Both servers number items the same way, so only the titles separate
      // them: 'ours' resolves, the other server's keys resolve to something
      // else entirely.
      getMetadata: jest.fn(async (id: string) =>
        id === 'ours-1'
          ? {
              title: 'Real Movie',
              addedAt: new Date('2026-01-01T00:00:00.000Z'),
            }
          : id === 'ours-2'
            ? {
                title: 'Other Real Movie',
                addedAt: new Date('2026-01-01T00:00:00.000Z'),
              }
            : {
                title: 'Something Else',
                addedAt: new Date('1999-01-01T00:00:00.000Z'),
              },
      ),
    } as never);
    apiMock.getRawWithoutCache.mockResolvedValue(
      serversResponse(
        { id: SERVER_ID, name: 'Ours', type: 'plex' },
        { id: otherPlexId, name: 'Theirs', type: 'plex' },
      ),
    );
    apiMock.getWithoutCache.mockImplementation(
      async (endpoint: string, config: { params: { server_id: string } }) => {
        return config.params.server_id === SERVER_ID
          ? {
              data: [
                {
                  rating_key: 'ours-1',
                  title: 'Real Movie',
                  added_at: '2026-01-01T00:00:00.000Z',
                },
                {
                  rating_key: 'ours-2',
                  title: 'Other Real Movie',
                  added_at: '2026-01-01T00:00:00.000Z',
                },
              ],
            }
          : {
              data: [
                {
                  rating_key: 'theirs-1',
                  title: 'Real Movie',
                  added_at: '2026-01-01T00:00:00.000Z',
                },
                {
                  rating_key: 'theirs-2',
                  title: 'Other Real Movie',
                  year: 2021,
                },
              ],
            };
      },
    );

    await expect(
      service.resolveServerId({
        url: 'http://tracearr.local',
        apiKey: 'trr_pub_token',
      }),
    ).resolves.toBe(SERVER_ID);
  });

  // Jellyfin ids are per-server GUIDs, so a foreign server's keys resolve to
  // nothing rather than to the wrong title. Skipping unresolvable keys made
  // such a server look merely unreadable, and it was accepted.
  it('rejects a server whose items do not exist on the media server at all', async () => {
    const foreignId = '88888888-8888-4888-8888-888888888888';
    Object.assign(settings, { media_server_type: MediaServerType.JELLYFIN });
    mediaServerFactory.getService.mockResolvedValue({
      getUsers: jest.fn().mockResolvedValue([{ id: 'account-1', name: 'a' }]),
      getChildrenMetadata: jest.fn().mockResolvedValue([]),
      getMetadata: jest.fn(async (id: string) =>
        id.startsWith('ours-')
          ? {
              title: `Real ${id}`,
              addedAt: new Date('2026-01-01T00:00:00.000Z'),
            }
          : undefined,
      ),
      // The foreign server's GUIDs are genuinely absent. getMetadata alone
      // cannot tell that from a failed read, which is what itemExists answers.
      itemExists: jest.fn(async (id: string) => id.startsWith('ours-')),
    } as never);
    apiMock.getWithoutCache.mockImplementation(
      async (endpoint: string, config: { params: { server_id: string } }) => {
        const own = config.params.server_id === SERVER_ID;
        return {
          data: Array.from({ length: 6 }, (_unused, i) => ({
            rating_key: own ? `ours-${i}` : `theirs-${i}`,
            title: own ? `Real ours-${i}` : `Foreign ${i}`,
            added_at: '2026-01-01T00:00:00.000Z',
          })),
        };
      },
    );

    await expect(
      service.serverSharesLibrary(
        { url: 'http://tracearr.local', apiKey: 'trr_pub_token' },
        foreignId,
      ),
    ).resolves.toBe(false);
  });

  // Plex and Emby number items from a shared range and generic titles like
  // "Season 1" repeat everywhere, so a foreign server's keys can resolve to
  // same-titled items. The added date is then the only thing separating them.
  it('rejects a same-titled server whose items were added at other times', async () => {
    const foreignId = '66666666-6666-4666-8666-666666666666';
    Object.assign(settings, { media_server_type: MediaServerType.PLEX });
    mediaServerFactory.getService.mockResolvedValue({
      getUsers: jest.fn().mockResolvedValue([{ id: 'account-1', name: 'a' }]),
      getChildrenMetadata: jest.fn().mockResolvedValue([]),
      // Same key, same title, different copy: added months earlier.
      getMetadata: jest.fn(async () => ({
        title: 'Season 1',
        addedAt: new Date('2025-03-04T10:00:00.000Z'),
      })),
      itemExists: jest.fn().mockResolvedValue(true),
    } as never);
    apiMock.getWithoutCache.mockResolvedValue({
      data: Array.from({ length: 6 }, (_unused, i) => ({
        rating_key: `${100 + i}`,
        title: 'Season 1',
        added_at: '2026-01-01T00:00:00.000Z',
      })),
    });

    await expect(
      service.serverSharesLibrary(
        { url: 'http://tracearr.local', apiKey: 'trr_pub_token' },
        foreignId,
      ),
    ).resolves.toBe(false);
  });

  // getMetadata cannot tell an absent item from a failed read, so a timeout
  // must not be read as proof that the server is foreign.
  it('does not condemn a server when the media server cannot be read', async () => {
    const otherId = '99999999-9999-4999-8999-999999999999';
    Object.assign(settings, { media_server_type: MediaServerType.JELLYFIN });
    mediaServerFactory.getService.mockResolvedValue({
      getUsers: jest.fn().mockResolvedValue([{ id: 'account-1', name: 'a' }]),
      getChildrenMetadata: jest.fn().mockResolvedValue([]),
      getMetadata: jest.fn().mockResolvedValue(undefined),
      itemExists: jest.fn().mockRejectedValue(new Error('gateway timeout')),
    } as never);
    apiMock.getWithoutCache.mockResolvedValue({
      data: Array.from({ length: 8 }, (_unused, i) => ({
        rating_key: `key-${i}`,
        title: `Title ${i}`,
        added_at: '2026-01-01T00:00:00.000Z',
      })),
    });

    await expect(
      service.serverSharesLibrary(
        { url: 'http://tracearr.local', apiKey: 'trr_pub_token' },
        otherId,
      ),
    ).resolves.toBeUndefined();
  });

  // Live recently-added rows are full of seasons and episodes with no year, so
  // a title on its own must not confirm a server.
  it('does not confirm a server from title-only agreement', async () => {
    Object.assign(settings, { media_server_type: MediaServerType.PLEX });
    mediaServerFactory.getService.mockResolvedValue({
      getUsers: jest.fn().mockResolvedValue([{ id: 'account-1', name: 'a' }]),
      getChildrenMetadata: jest.fn().mockResolvedValue([]),
      getMetadata: jest.fn(async () => ({ title: 'Season 1', year: null })),
      itemExists: jest.fn().mockResolvedValue(true),
    } as never);
    apiMock.getWithoutCache.mockResolvedValue({
      data: Array.from({ length: 8 }, (_unused, i) => ({
        rating_key: `${i}`,
        title: 'Season 1',
        added_at: '2026-01-01T00:00:00.000Z',
      })),
    });

    await expect(
      service.serverSharesLibrary(
        { url: 'http://tracearr.local', apiKey: 'trr_pub_token' },
        SERVER_ID,
      ),
    ).resolves.toBeUndefined();
  });

  it('refuses history from a server that is not the configured media server', async () => {
    Object.assign(settings, { media_server_type: MediaServerType.JELLYFIN });
    apiMock.getWithoutCache.mockImplementation(async (endpoint: string) => {
      if (endpoint === '/recently-added') {
        return CONFIRMING_LIBRARY;
      }
      if (endpoint === '/history') {
        return {
          data: [historyRow('33333333-3333-4333-8333-333333333333', 'movie-1')],
          meta: { nextCursor: null, pageSize: 100 },
        };
      }
      return usersPage;
    });

    await service.prefetchHistory();

    expect(service.getHistoryIndex()).toBeUndefined();
  });

  // The wrong server's history is readable, so its rows answer "watched
  // nothing" for every item it does not cover instead of failing.
  it('refuses a populated history from a server that stopped matching', async () => {
    Object.assign(settings, { media_server_type: MediaServerType.PLEX });
    mediaServerFactory.getService.mockResolvedValue({
      getUsers: jest.fn().mockResolvedValue([{ id: 'account-1', name: 'a' }]),
      getChildrenMetadata: jest.fn().mockResolvedValue([]),
      getMetadata: jest.fn(async () => ({
        title: 'Season 1',
        addedAt: new Date('2025-03-04T10:00:00.000Z'),
      })),
      itemExists: jest.fn().mockResolvedValue(true),
    } as never);
    apiMock.getWithoutCache.mockImplementation(async (endpoint: string) => {
      if (endpoint === '/history') {
        return {
          data: [historyRow('33333333-3333-4333-8333-333333333333', 'movie-1')],
          meta: { nextCursor: null, pageSize: 100 },
        };
      }
      if (endpoint === '/recently-added') {
        return {
          data: Array.from({ length: 6 }, (_unused, i) => ({
            rating_key: `${100 + i}`,
            title: 'Season 1',
            added_at: '2026-01-01T00:00:00.000Z',
          })),
        };
      }
      return usersPage;
    });

    await service.prefetchHistory();

    expect(service.getHistoryIndex()).toBeUndefined();
  });

  // A re-point invalidates the snapshot, so the next run probes again. The
  // probe cannot always decide, and history it cannot vouch for must not be
  // read as "watched nothing".
  it('refuses history from a server it cannot confirm', async () => {
    apiMock.getWithoutCache.mockImplementation(async (endpoint: string) => {
      if (endpoint === '/history') {
        return {
          data: [historyRow('33333333-3333-4333-8333-333333333333', 'movie-1')],
          meta: { nextCursor: null, pageSize: 100 },
        };
      }
      if (endpoint === '/recently-added') {
        return { data: [] };
      }
      return usersPage;
    });

    await service.prefetchHistory();

    expect(service.getHistoryIndex()).toBeUndefined();
  });

  // A media-server re-point discards the snapshot mid-sweep. The sweep is
  // already past its own guards by then, so only the generation stops it
  // writing the previous server's history back.
  it('discards a sweep that finishes after the snapshot was invalidated', async () => {
    apiMock.getWithoutCache.mockImplementation(async (endpoint: string) => {
      if (endpoint === '/recently-added') {
        return CONFIRMING_LIBRARY;
      }
      if (endpoint === '/history') {
        // The re-point lands while the history pages are being read.
        service.invalidateHistory();
        return {
          data: [historyRow('33333333-3333-4333-8333-333333333333', 'movie-1')],
          meta: { nextCursor: null, pageSize: 100 },
        };
      }
      return usersPage;
    });

    await service.prefetchHistory();

    expect(service.getHistoryIndex()).toBeUndefined();
    expect(service.getUsernamesByTracearrUserId()).toBeUndefined();
  });

  it('reports a failed Tracearr server discovery', async () => {
    apiMock.getRawWithoutCache.mockRejectedValue(new Error('Unauthorized'));

    await expect(
      service.getServers({
        url: 'http://tracearr.local',
        apiKey: 'trr_pub_token',
      }),
    ).resolves.toBeUndefined();
  });

  it('asks for Tracearr 2.7.0 when /servers is missing', async () => {
    apiMock.getRawWithoutCache.mockRejectedValue(
      new AxiosError('Not Found', 'ERR_BAD_REQUEST', undefined, undefined, {
        status: 404,
      } as AxiosResponse),
    );

    await expect(
      service.testConnection({
        url: 'http://tracearr.local',
        apiKey: 'trr_pub_token',
      }),
    ).resolves.toEqual({
      status: 'NOK',
      code: 0,
      message:
        'Tracearr 2.7.0 or later is required. Update Tracearr, or verify the URL points to it.',
    });
  });

  // Jellyfin lists a special in the season it aired in too, and an episode of
  // the same season in another folder under that folder's season id.
  it.each([
    [1, ['e1', 'other-folder']],
    [0, ['e1', 'other-folder', 'special']],
  ])(
    'counts a special among the episodes of its own season only: %i',
    async (index, expected) => {
      const mediaServer = await mediaServerFactory.getService();
      jest.mocked(mediaServer.getChildrenMetadata).mockResolvedValue(
        [
          { id: 'e1', parentId: 'season', parentIndex: 1 },
          { id: 'other-folder', parentId: 'another', parentIndex: 1 },
          { id: 'special', parentId: 'specials', parentIndex: 0 },
        ].map((item) => createMediaItem({ type: 'episode', ...item })),
      );

      await expect(
        service.getEpisodeIds(
          createMediaItem({ id: 'season', type: 'season', index }),
        ),
      ).resolves.toEqual(expected);
    },
  );

  describe('withPlayTotals', () => {
    const DAY_MS = 24 * 60 * 60 * 1000;
    const play = (id: string, overrides: Partial<TracearrHistoryItem>) => ({
      ...historyRow(`${id}0000000-0000-4000-8000-000000000000`, 'played'),
      duration_ms: 600_000,
      ...overrides,
    });
    const movie = (id: string, addedAt = '2026-02-01', tmdb = id) =>
      createMediaItem({
        id,
        type: 'movie',
        title: id,
        addedAt: new Date(addedAt),
        providerIds: { imdb: [], tmdb: [tmdb], tvdb: [] },
      });
    const answerHistory = (...rows: TracearrHistoryItem[]) =>
      apiMock.getWithoutCache.mockImplementation(async (endpoint: string) =>
        endpoint === '/recently-added'
          ? CONFIRMING_LIBRARY
          : endpoint === '/history'
            ? { data: rows, meta: { nextCursor: null, pageSize: 100 } }
            : usersPage,
      );
    const historyReads = () =>
      apiMock.getWithoutCache.mock.calls.filter(
        ([endpoint]) => endpoint === '/history',
      ).length;
    const totals = async (...items: MediaItem[]) =>
      (await service.withPlayTotals(items)).map(
        ({ tracearrPlays, tracearrWatchTimeMs }) => [
          tracearrPlays,
          tracearrWatchTimeMs,
        ],
      );

    beforeEach(async () => {
      Object.assign(await mediaServerFactory.getService(), {
        getMetadataBatch: jest.fn(async (ids: string[]) =>
          ids
            .filter((id) => id !== 'gone')
            .map((id) => ({ id, trashed: id === 'trashed' || undefined })),
        ),
      });
    });
    afterEach(() => jest.useRealTimers());

    it('counts every play of a movie or show and the time it ran', async () => {
      const show = createMediaItem({ id: 'show', type: 'show' });
      answerHistory(
        play('1', { rating_key: '7' }),
        play('2', { rating_key: '7', watched: false }),
        play('3', { rating_key: 'e1', grandparent_rating_key: 'show' }),
      );

      expect(await totals(movie('7'), show, movie('8'))).toEqual([
        [2, 1_200_000],
        [1, 600_000],
        [0, 0],
      ]);
    });

    it('leaves a season without a total when a play of its show may be of it', async () => {
      const [season, another] = [1, 2].map((index) =>
        createMediaItem({
          id: `season-${index}`,
          type: 'season',
          parentId: 'show',
          index,
          addedAt: new Date('2026-02-01'),
        }),
      );
      const ofShow = { rating_key: 'e1', grandparent_rating_key: 'show' };
      const plays = [
        play('1', { ...ofShow, season_number: 1 }),
        play('2', { ...ofShow, parent_rating_key: 'season-1' }),
      ];
      answerHistory(...plays);
      expect(await totals(season, another)).toEqual([
        [2, 1_200_000],
        [0, 0],
      ]);

      service.invalidateHistory();
      answerHistory(...plays, play('3', ofShow));
      expect(await totals(season, another)).toEqual([
        [undefined, undefined],
        [undefined, undefined],
      ]);
    });

    // The rules skip these too: "no plays" may be false for them (#4344).
    it.each([
      ['added before the history starts', '2025-01-01', '8', 'played', false],
      ['its played copy is gone', '2026-02-01', '7', 'gone', false],
      ['its played copy is in the trash', '2026-02-01', '7', 'trashed', false],
      ['its played copy is still there', '2026-02-01', '7', 'played', true],
    ])(
      'knows the total of an unplayed movie or not: %s',
      async (_, addedAt, tmdbId, playedCopy, isKnown) => {
        answerHistory(play('1', { rating_key: playedCopy, tmdb_id: 7 }));

        expect(await totals(movie('unplayed', addedAt, tmdbId))).toEqual([
          isKnown ? [0, 0] : [undefined, undefined],
        ]);
      },
    );

    // A run that uses it can take longer than sorts keep their own.
    it('sorts by the history the rules read last, however old it is', async () => {
      jest.useFakeTimers();
      answerHistory(play('1', { rating_key: '7' }));
      await service.prefetchHistory();
      const historyIndex = service.getHistoryIndex();
      jest.advanceTimersByTime(DAY_MS + 1);

      expect(await totals(movie('7'))).toEqual([[1, 600_000]]);
      expect(historyReads()).toBe(1);
      expect(service.getHistoryIndex()).toBe(historyIndex);
    });

    it('reads one history for all sorts, again after a day', async () => {
      jest.useFakeTimers();
      answerHistory(play('1', { rating_key: '7' }));
      await Promise.all([totals(movie('7')), totals(movie('7'))]);
      jest.advanceTimersByTime(DAY_MS);
      await totals(movie('7'));
      expect(historyReads()).toBe(1);

      jest.advanceTimersByTime(1);
      await totals(movie('7'));
      expect(historyReads()).toBe(2);
    });

    // What a sort read can lack a play that a rule must count, now or later.
    it('leaves nothing it read to the rules', async () => {
      answerHistory(play('2', { rating_key: '7' }));
      await totals(movie('7'));
      expect(service.getHistoryIndex()).toBeUndefined();

      apiMock.getWithoutCache.mockImplementation(
        async (endpoint: string, { params } = { params: {} }) =>
          endpoint === '/recently-added'
            ? CONFIRMING_LIBRARY
            : endpoint === '/users'
              ? usersPage
              : params.cursor
                ? {
                    data: [play('1', { rating_key: 'late' })],
                    meta: { nextCursor: null, pageSize: 100 },
                  }
                : {
                    data: [play('2', { rating_key: '7' })],
                    meta: { nextCursor: 'older', pageSize: 100 },
                  },
      );
      await service.prefetchHistory();

      expect(service.getHistoryIndex()?.rowsByRatingKey.has('late')).toBe(true);
    });

    // The two would not fit in the memory of a small server.
    it('stops its read for a rule run and sorts by what that one reads', async () => {
      answerHistory(play('1', { rating_key: '7' }));
      apiMock.getWithoutCache.mockResolvedValueOnce(CONFIRMING_LIBRARY);
      const firstRead = new Promise<void>((started) =>
        apiMock.getWithoutCache.mockImplementationOnce(
          (_: string, { signal }: { signal: AbortSignal }) => {
            started();
            return new Promise((resolve) =>
              signal?.addEventListener('abort', () => resolve(undefined)),
            );
          },
        ),
      );

      const sorted = totals(movie('7'));
      await firstRead;
      await service.prefetchHistory();

      expect(await sorted).toEqual([[1, 600_000]]);
      expect(historyReads()).toBe(2);
    });

    it('leaves the reading to a rule run that starts with it', async () => {
      answerHistory(play('1', { rating_key: '7' }));

      const sorted = totals(movie('7'));
      await service.prefetchHistory();

      expect(await sorted).toEqual([[1, 600_000]]);
      expect(historyReads()).toBe(1);
    });

    it('reads the new server after a settings change, not the one before', async () => {
      let confirm: (library: unknown) => void;
      apiMock.getWithoutCache.mockReturnValue(
        new Promise((resolve) => (confirm = resolve)),
      );
      const before = service.withPlayTotals([]).catch(() => undefined);
      await Promise.resolve();

      service.invalidateHistory();
      answerHistory(play('1', { rating_key: '7' }));

      expect(await totals(movie('7'))).toEqual([[1, 600_000]]);
      confirm(CONFIRMING_LIBRARY);
      await before;
      expect(historyReads()).toBe(1);
    });

    describe('when no server is saved', () => {
      const answerServers = (id: string) =>
        serversResponse({ id, name: 'Dev Plex', type: 'plex' });

      beforeEach(() => {
        Object.assign(settings, { tracearr_server_id: undefined });
        service.init();
        answerHistory(play('1', { rating_key: '7' }));
      });

      it('finds it', async () => {
        apiMock.getRawWithoutCache.mockResolvedValue(answerServers(SERVER_ID));

        expect(await totals(movie('7'))).toEqual([[1, 600_000]]);
      });

      it('leaves finding it to the rules as well', async () => {
        apiMock.getRawWithoutCache
          .mockResolvedValueOnce(answerServers(USER_ID))
          .mockResolvedValue(answerServers(SERVER_ID));
        await service.withPlayTotals([]).catch(() => undefined);

        await service.prefetchHistory();

        expect(service.getHistoryIndex()?.rowsByRatingKey.has('7')).toBe(true);
      });

      it('asks a server that was removed meanwhile nothing more', async () => {
        let find: (servers: unknown) => void;
        apiMock.getRawWithoutCache.mockReturnValue(
          new Promise((resolve) => (find = resolve)),
        );
        const sorted = service.withPlayTotals([]).catch(() => undefined);
        await Promise.resolve();

        service.invalidateHistory();
        find(answerServers(SERVER_ID));
        await sorted;

        expect(apiMock.getWithoutCache).not.toHaveBeenCalled();
      });
    });

    it('fails when Tracearr has no play, and sorts again once it has', async () => {
      answerHistory();
      await expect(service.withPlayTotals([movie('7')])).rejects.toThrow(
        BadGatewayException,
      );

      answerHistory(play('1', { rating_key: '7' }));
      expect(await totals(movie('7'))).toEqual([[1, 600_000]]);
    });

    it('fails rather than sort by the plays of a server it cannot confirm', async () => {
      answerHistory(play('1', { rating_key: '7' }));
      Object.assign(await mediaServerFactory.getService(), {
        getMetadata: jest.fn().mockResolvedValue({ title: 'Another Title' }),
      });

      await expect(service.withPlayTotals([movie('7')])).rejects.toThrow(
        BadGatewayException,
      );
      expect(historyReads()).toBe(0);
    });
  });

  describe('getItemStats', () => {
    const MEDIA_ID = '55555555-5555-4555-8555-555555555555';
    const SHOW_MEDIA_ID = '66666666-6666-4666-8666-666666666666';
    const play = (overrides: Record<string, unknown> = {}) => ({
      media_id: MEDIA_ID,
      grandparent_rating_key: null,
      season_number: null,
      duration_ms: 600_000,
      started_at: '2026-01-01T00:00:00.000Z',
      stopped_at: '2026-01-01T00:10:00.000Z',
      user: { id: USER_ID, username: 'alice' },
      ...overrides,
    });
    const SEASON_MEDIA_ID = '77777777-7777-4777-8777-777777777777';
    const confirmingItem = {
      title: 'Confirming Title',
      addedAt: new Date('2026-01-01T00:00:00.000Z'),
    };
    const useItem = (item: Record<string, unknown>) =>
      mediaServerFactory.getService.mockResolvedValue({
        getMetadata: jest.fn(async (id: string) =>
          id.startsWith('confirm-') ? confirmingItem : item,
        ),
      } as never);
    const answerHistory = (rows: unknown[]) =>
      apiMock.getRawWithoutCache.mockImplementation(async (path: string) =>
        path === '/history'
          ? { data: { data: rows, meta: { nextCursor: null } } }
          : path === `/media/${SHOW_MEDIA_ID}/children`
            ? { data: { data: [{ id: SEASON_MEDIA_ID, season_number: 2 }] } }
            : { data: { id: SHOW_MEDIA_ID } },
      );
    const recentlyAddedCalls = () =>
      apiMock.getWithoutCache.mock.calls.filter(
        ([endpoint]) => endpoint === '/recently-added',
      ).length;

    beforeEach(() => {
      apiMock.getWithoutCache.mockImplementation(async (endpoint: string) =>
        endpoint === '/recently-added' ? CONFIRMING_LIBRARY : undefined,
      );
    });

    it('totals a movie from the plays carrying its rating key', async () => {
      useItem({ id: 'movie-1', type: 'movie' });
      answerHistory([
        play(),
        play({ stopped_at: null, started_at: '2026-02-01T00:00:00.000Z' }),
      ]);

      await expect(service.getItemStats('movie-1')).resolves.toEqual({
        url: `http://tracearr.local/media/${MEDIA_ID}`,
        plays: 2,
        watchTime: 1200,
        lastWatched: '2026-02-01T00:00:00.000Z',
        users: [
          {
            name: 'alice',
            plays: 2,
            watchTime: 1200,
            lastWatched: '2026-02-01T00:00:00.000Z',
          },
        ],
      });
      expect(apiMock.getRawWithoutCache).toHaveBeenCalledWith('/history', {
        params: { rating_key: 'movie-1', server_id: SERVER_ID, pageSize: 100 },
      });
    });

    // Tracearr can file two items of one server under one title, so a season
    // only counts the plays that name its own show and number.
    it('keeps a season to the plays of its own show and number', async () => {
      useItem({
        id: 'season-2',
        type: 'season',
        parentId: 'show-1',
        index: 2,
        providerIds: { tvdb: ['1234'] },
      });
      answerHistory([
        play({ grandparent_rating_key: 'show-1', season_number: 2 }),
        play({ grandparent_rating_key: 'show-1', season_number: 1 }),
        play({ grandparent_rating_key: 'other-show', season_number: 2 }),
      ]);

      await expect(service.getItemStats('season-2')).resolves.toMatchObject({
        url: `http://tracearr.local/media/${SHOW_MEDIA_ID}`,
        plays: 1,
      });
      expect(apiMock.getRawWithoutCache).toHaveBeenCalledWith(
        '/media/show:tvdb:1234',
      );
      expect(apiMock.getRawWithoutCache).toHaveBeenCalledWith('/history', {
        params: {
          media_id: SEASON_MEDIA_ID,
          server_id: SERVER_ID,
          pageSize: 100,
        },
      });
    });

    it('confirms the server once, and reads nothing from an unconfirmed one for a while', async () => {
      useItem({ id: 'movie-1', type: 'movie' });
      answerHistory([play()]);

      await service.getItemStats('movie-1');
      await service.getItemStats('movie-1');
      expect(recentlyAddedCalls()).toBe(1);

      service.invalidateHistory();
      apiMock.getWithoutCache.mockClear();
      apiMock.getWithoutCache.mockResolvedValue(undefined);
      apiMock.getRawWithoutCache.mockClear();
      const now = jest.spyOn(Date, 'now').mockReturnValue(1_000_000);
      try {
        await expect(service.getItemStats('movie-1')).resolves.toBeUndefined();
        await expect(service.getItemStats('movie-1')).resolves.toBeUndefined();
        expect(recentlyAddedCalls()).toBe(1);
        expect(apiMock.getRawWithoutCache).not.toHaveBeenCalled();

        now.mockReturnValue(1_000_000 + 60_000);
        await service.getItemStats('movie-1');
        expect(recentlyAddedCalls()).toBe(2);
      } finally {
        now.mockRestore();
      }
    });

    it('answers null for an item nobody played and undefined when unreadable', async () => {
      useItem({ id: 'movie-1', type: 'movie' });
      answerHistory([]);
      await expect(service.getItemStats('movie-1')).resolves.toBeNull();

      apiMock.getRawWithoutCache.mockRejectedValue(new Error('timeout'));
      await expect(service.getItemStats('movie-1')).resolves.toBeUndefined();
    });
  });
});
