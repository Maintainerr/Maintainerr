import { AxiosError } from 'axios';
import { NO_TIMEOUT } from '../../lib/httpTimeouts';
import { ArrLookupCache } from '../../../rules/helpers/arr-lookup-cache';
import { EMBY_METADATA_FIELDS } from './emby-adapter.service';
import { EMBY_CACHE_TTL } from './emby.constants';
import { EmbyAdapterService } from './emby-adapter.service';
import { EmbyMapper } from './emby.mapper';
import type { EmbyItemsQueryResponse } from './emby.types';

const embyCacheMocks = {
  flush: jest.fn(),
  data: {
    has: jest.fn(),
    get: jest.fn(),
    set: jest.fn(),
    del: jest.fn(),
    flushAll: jest.fn(),
    keys: jest.fn(),
  },
};

jest.mock('../../lib/cache', () => ({
  __esModule: true,
  default: {
    getCache: jest.fn().mockImplementation(() => ({
      flush: (...args: unknown[]) => embyCacheMocks.flush(...args),
      data: {
        has: (...args: unknown[]) => embyCacheMocks.data.has(...args),
        get: (...args: unknown[]) => embyCacheMocks.data.get(...args),
        set: (...args: unknown[]) => embyCacheMocks.data.set(...args),
        del: (...args: unknown[]) => embyCacheMocks.data.del(...args),
        flushAll: (...args: unknown[]) => embyCacheMocks.data.flushAll(...args),
        keys: (...args: unknown[]) => embyCacheMocks.data.keys(...args),
      },
    })),
  },
}));

describe('EmbyAdapterService', () => {
  let service: EmbyAdapterService;
  let http: {
    get: jest.Mock;
    post: jest.Mock;
    delete: jest.Mock;
  };
  let logger: {
    setContext: jest.Mock;
    debug: jest.Mock;
    log: jest.Mock;
    warn: jest.Mock;
    error: jest.Mock;
  };

  const createResponseError = (status: number): AxiosError => {
    const error = new AxiosError(`request failed with status ${status}`);
    Object.assign(error, {
      response: {
        status,
        statusText: status === 404 ? 'Not Found' : 'Bad Gateway',
        data: {},
        headers: {},
        config: {},
      },
    });
    return error;
  };

  const setHttp = (userId = 'user-1') => {
    (service as unknown as { http: typeof http }).http = http as any;
    (service as unknown as { embyUserId?: string }).embyUserId = userId;
    (service as unknown as { initialized: boolean }).initialized = true;
  };

  beforeEach(() => {
    jest.clearAllMocks();
    // clearAllMocks keeps a mockReturnValue, so a cached item one test sets up
    // would otherwise answer every test that runs after it.
    embyCacheMocks.flush.mockReset();
    Object.values(embyCacheMocks.data).forEach((fn) => fn.mockReset());

    logger = {
      setContext: jest.fn(),
      debug: jest.fn(),
      log: jest.fn(),
      warn: jest.fn(),
      error: jest.fn(),
    };
    http = {
      get: jest.fn(),
      post: jest.fn(),
      delete: jest.fn(),
    };

    service = new EmbyAdapterService(
      {
        emby_url: 'http://emby.test:8096',
        emby_api_key: 'key',
        emby_user_id: 'user-1',
      } as any,
      logger as any,
    );
    setHttp();
  });

  describe('getUsers', () => {
    it('rethrows a failed lookup only when requested', async () => {
      const error = new Error('boom');
      http.get.mockRejectedValue(error);

      await expect(service.getUsers()).resolves.toEqual([]);
      await expect(service.getUsers(true)).rejects.toBe(error);
    });

    it('rejects a strict lookup when the API is not initialized', async () => {
      (service as unknown as { http?: typeof http }).http = undefined;

      await expect(service.getUsers(true)).rejects.toThrow(
        'Emby API not initialized',
      );
    });

    it.each([
      ['missing Items', {}],
      ['non-array Items', { Items: {} }],
    ])(
      'rejects malformed successful user responses with %s',
      async (_description, data) => {
        http.get.mockResolvedValue({ data });

        await expect(service.getUsers(true)).rejects.toThrow();
        await expect(service.getWatchHistory('item-1')).rejects.toThrow();
        expect(embyCacheMocks.data.set).not.toHaveBeenCalled();
      },
    );
  });

  describe('deleteFromDisk', () => {
    it.each(['', '   ', '.', '..', '42/../7'])(
      'refuses an item id that is not one plain id (%j) rather than calling another route',
      async (itemId) => {
        setHttp();

        await expect(service.deleteFromDisk(itemId)).rejects.toThrow(
          'aborting to prevent unintended deletion',
        );
        expect(http.delete).not.toHaveBeenCalled();
      },
    );

    it.each([
      ['a real item', async () => ({ data: { Id: '42', Type: 'Movie' } })],
      [
        'an item that is gone already',
        async () => {
          throw createResponseError(404);
        },
      ],
    ])('sends the delete of %s', async (_what, read) => {
      setHttp();
      http.get.mockImplementation(read);
      http.delete.mockResolvedValue({ data: {} });

      await service.deleteFromDisk('42');

      expect(http.delete).toHaveBeenCalledWith('/Items/42', {
        timeout: NO_TIMEOUT,
      });
    });

    // A missing collection was once read as Emby's libraries, which can still
    // be collection members.
    it.each([
      [
        'a library',
        async () => ({
          data: { Id: '3', Type: 'CollectionFolder', IsFolder: true },
        }),
      ],
      [
        'an item it cannot read',
        async () => {
          throw createResponseError(503);
        },
      ],
    ])('does not delete %s', async (_what, read) => {
      http.get.mockImplementation(read);

      await expect(service.deleteFromDisk('3')).rejects.toThrow(
        'Failed to delete Emby item from disk',
      );
      expect(http.delete).not.toHaveBeenCalled();
    });
  });

  describe('getMetadata caching (#3355)', () => {
    it('serves a cached item without touching the API', async () => {
      embyCacheMocks.data.get.mockReturnValueOnce({ id: 'series-1' });

      await expect(service.getMetadata('series-1')).resolves.toEqual({
        id: 'series-1',
      });
      expect(http.get).not.toHaveBeenCalled();
    });

    it('does not cache a failed read', async () => {
      http.get.mockRejectedValue(new Error('boom'));

      await expect(service.getMetadata('item-1')).resolves.toBeUndefined();
      expect(embyCacheMocks.data.set).not.toHaveBeenCalled();
    });

    it('reads past the cache and leaves it as it is when asked for a fresh copy', async () => {
      embyCacheMocks.data.get.mockReturnValue({ id: 'series-1', title: 'Was' });
      http.get.mockResolvedValue({
        data: { Id: 'series-1', Type: 'Series', Name: 'As it is' },
      });

      await expect(
        service.getMetadata('series-1', { fresh: true }),
      ).resolves.toMatchObject({ title: 'As it is' });
      expect(embyCacheMocks.data.set).not.toHaveBeenCalled();
    });
  });

  describe('getMetadataBatch', () => {
    // The maintenance only removes a member the batch does not answer for.
    it('leaves a library out', async () => {
      http.get.mockResolvedValue({
        data: {
          Items: [
            { Id: '42', Type: 'Movie' },
            { Id: '4', Type: 'Folder', IsFolder: true },
          ],
        },
      });

      const items = await service.getMetadataBatch(['42', '4']);

      expect(items.map((item) => item.id)).toEqual(['42']);
    });

    it('reads a whole id list in one user-scoped request and caches each item', async () => {
      http.get.mockResolvedValue({
        data: {
          Items: [
            { Id: 'movie-1', Type: 'Movie', Name: 'One' },
            { Id: 'movie-2', Type: 'Movie', Name: 'Two' },
          ],
        },
      });

      const items = await service.getMetadataBatch(['movie-1', 'movie-2']);

      expect(http.get).toHaveBeenCalledTimes(1);
      expect(http.get).toHaveBeenCalledWith(
        '/Items',
        expect.objectContaining({
          params: expect.objectContaining({ Ids: 'movie-1,movie-2' }),
        }),
      );
      expect(items.map((item) => item.id)).toEqual(['movie-1', 'movie-2']);
      // Batched list-route rows stub UserData, so they live in their own
      // namespace and are never served to getMetadata callers.
      expect(embyCacheMocks.data.set).toHaveBeenCalledWith(
        'emby:metadata-batch:movie-1',
        expect.objectContaining({ id: 'movie-1' }),
        EMBY_CACHE_TTL.METADATA,
      );
    });

    // Unscoped, the list route answers rows with no UserData at all, so a
    // missing user must leave the ids unresolved rather than read unscoped.
    it('resolves nothing rather than reading unscoped when no user resolves', async () => {
      setHttp('');
      embyCacheMocks.data.get.mockReturnValue(undefined);
      http.get.mockResolvedValue({ data: [] });

      await expect(service.getMetadataBatch(['movie-1'])).resolves.toEqual([]);
      expect(http.get).not.toHaveBeenCalledWith(
        '/Items',
        expect.objectContaining({
          params: expect.objectContaining({ Ids: 'movie-1' }),
        }),
      );
    });
  });

  // Emby answers fewer fields on `/Items` than on `/Users/{id}/Items/{id}`, and a
  // batch result is cached under the key getMetadata reads, so the two reads have
  // to ask for exactly the same set.
  describe('metadata read parity', () => {
    const fieldsOf = (call: unknown[]) =>
      (call[1] as { params: { Fields: string } }).params.Fields;

    it('asks for the same fields in the batch read as in the single read', async () => {
      http.get.mockResolvedValue({
        data: { Id: 'movie-1', Type: 'Movie', Name: 'One' },
      });
      await service.getMetadata('movie-1');
      const singleFields = fieldsOf(http.get.mock.calls[0]);

      http.get.mockClear();
      embyCacheMocks.data.get.mockReturnValue(undefined);
      http.get.mockResolvedValue({
        data: { Items: [{ Id: 'movie-1', Type: 'Movie', Name: 'One' }] },
      });
      await service.getMetadataBatch(['movie-1']);

      expect(fieldsOf(http.get.mock.calls[0])).toBe(singleFields);
    });

    it.each([
      {
        read: 'getCollectionChildren',
        call: (adapter: EmbyAdapterService) =>
          adapter.getCollectionChildren('box-1'),
      },
    ])(
      '$read names the fields its Maintainerr-side sorts read',
      async ({ call }) => {
        http.get.mockResolvedValue({
          data: { Items: [], TotalRecordCount: 0 },
        });

        await call(service);

        const itemsCall = http.get.mock.calls.find(([url]) => url === '/Items');
        expect(fieldsOf(itemsCall).split(',')).toEqual(
          expect.arrayContaining([
            'PremiereDate',
            'CommunityRating',
            'ProductionYear',
            'Studios',
          ]),
        );
      },
    );

    // Every list read for a user answers PlayCount 0 for a played item too,
    // unless it asks for the count.
    it.each([
      ['getMetadataBatch', () => service.getMetadataBatch(['movie-1'])],
      ['getCollectionChildren', () => service.getCollectionChildren('box-1')],
      ['getRecentlyAdded', () => service.getRecentlyAdded('library-1')],
      [
        'getLibraryContents by watch count',
        () => service.getLibraryContents('library-1', { sort: 'watchCount' }),
      ],
    ])('%s asks for the play count', async (_read, read) => {
      http.get.mockResolvedValue({ data: { Items: [], TotalRecordCount: 0 } });

      await read();

      const call = http.get.mock.calls.find(([, config]) =>
        Boolean(config?.params?.Fields),
      );
      expect(fieldsOf(call).split(',')).toContain('UserDataPlayCount');
    });

    // Show and season sizes sum the file sizes (#3997) and have to know of the
    // parts of a split episode, "Last episode aired at" reads the air dates.
    it.each([
      [undefined, 'MediaSources'],
      ['episode', 'PartCount'],
      ['episode', 'PremiereDate'],
    ] as const)(
      'getChildrenMetadata of type %s names %s',
      async (childType, field) => {
        http.get.mockResolvedValue({
          data: { Items: [], TotalRecordCount: 0 },
        });

        await service.getChildrenMetadata('show-1', childType);

        expect(fieldsOf(http.get.mock.calls[0]).split(',')).toContain(field);
      },
    );

    // The keys the list route answers without being asked, verified on 4.9.5
    // for a movie and an episode. Everything else the mapper consumes must be
    // named in EMBY_METADATA_FIELDS or the batched row silently loses it.
    const LIST_ROUTE_BASE_KEYS = [
      'BackdropImageTags',
      'Id',
      'ImageTags',
      'IndexNumber',
      'IsFolder',
      'MediaType',
      'Name',
      'ParentIndexNumber',
      'RunTimeTicks',
      'SeasonId',
      'SeasonName',
      'SeriesId',
      'SeriesName',
      'ServerId',
      'Type',
      // Answered as a stub (no LastPlayedDate, PlayCount only when
      // UserDataPlayCount is named), which is why the batch caches apart from
      // getMetadata.
      'UserData',
      // Read only to classify library folders, which no metadata batch holds.
      'CollectionType',
    ];

    it('asks for every field the mapper actually reads', () => {
      const accessed = new Set<string>();
      const record = (payload: Record<string, unknown>) =>
        new Proxy(payload, {
          get(target, key) {
            if (typeof key === 'string') accessed.add(key);
            return target[key as keyof typeof payload];
          },
        });

      for (const type of ['Movie', 'Series', 'Season', 'Episode']) {
        EmbyMapper.toMediaItem(
          record({ Id: 'item-1', Type: type, Name: 'One' }) as never,
        );
      }

      const askedFor = new Set(EMBY_METADATA_FIELDS.split(','));
      const unrequested = [...accessed].filter(
        (key) => !askedFor.has(key) && !LIST_ROUTE_BASE_KEYS.includes(key),
      );
      expect(unrequested).toEqual([]);
    });
  });

  describe('getChildrenMetadata caching (#3355)', () => {
    it('keys seasons and episodes of one parent separately', async () => {
      http.get.mockResolvedValue({
        data: { Items: [{ Id: 'child-1' }], TotalRecordCount: 1 },
      });

      await service.getChildrenMetadata('show-1', 'season');
      await service.getChildrenMetadata('show-1', 'episode');

      expect(embyCacheMocks.data.set).toHaveBeenCalledWith(
        'emby:children:show-1:season',
        [expect.objectContaining({ id: 'child-1' })],
        EMBY_CACHE_TTL.METADATA,
      );
      expect(embyCacheMocks.data.set).toHaveBeenCalledWith(
        'emby:children:show-1:episode',
        [expect.objectContaining({ id: 'child-1' })],
        EMBY_CACHE_TTL.METADATA,
      );
    });

    it('does not cache a failed read', async () => {
      http.get.mockRejectedValue(new Error('boom'));

      await expect(
        service.getChildrenMetadata('season-1', 'episode'),
      ).resolves.toEqual([]);
      expect(embyCacheMocks.data.set).not.toHaveBeenCalled();
    });

    it.each([
      ['missing Items', {}],
      ['a season without an id', { Items: [{ Type: 'Season' }] }],
    ])(
      'rejects strict season enumeration with %s',
      async (_description, data) => {
        http.get.mockResolvedValue({ data });

        await expect(
          service.getChildrenMetadata('show-1', 'season', true),
        ).rejects.toThrow('Could not read the children of Emby item show-1');
        expect(embyCacheMocks.data.set).not.toHaveBeenCalled();
      },
    );

    it('pages past the batch limit instead of truncating children', async () => {
      const page = (start: number, count: number) => ({
        data: {
          Items: Array.from({ length: count }, (_, index) => ({
            Id: `episode-${start + index}`,
            Type: 'Episode',
          })),
          TotalRecordCount: 501,
        },
      });
      http.get
        .mockResolvedValueOnce(page(0, 500))
        .mockResolvedValueOnce(page(500, 1));

      const children = await service.getChildrenMetadata('season-1', 'episode');

      expect(children).toHaveLength(501);
      expect(children[500].id).toBe('episode-500');
      expect(http.get).toHaveBeenNthCalledWith(
        2,
        '/Items',
        expect.objectContaining({
          params: expect.objectContaining({ StartIndex: 500 }),
        }),
      );
    });

    it.each([
      {
        reason: 'the next page is empty',
        secondPage: { Items: [], TotalRecordCount: 2 },
      },
      {
        reason: 'the next page omits Items',
        secondPage: { TotalRecordCount: 2 },
      },
      {
        reason: 'the next page repeats an earlier item',
        secondPage: {
          Items: [{ Id: 'episode-1', Type: 'Episode' }],
          TotalRecordCount: 2,
        },
      },
    ])('rejects strict pagination when $reason', async ({ secondPage }) => {
      http.get
        .mockResolvedValueOnce({
          data: {
            Items: [{ Id: 'episode-1', Type: 'Episode' }],
            TotalRecordCount: 2,
          },
        })
        .mockResolvedValueOnce({ data: secondPage });

      await expect(
        service.getChildrenMetadata('season-1', 'episode', true),
      ).rejects.toThrow('Could not read the children of Emby item season-1');
      expect(embyCacheMocks.data.set).not.toHaveBeenCalled();
    });
  });

  describe('getMetadata in-flight dedupe (#3356)', () => {
    it('drops the in-flight entry once the request settles', async () => {
      http.get.mockResolvedValue({ data: { Id: 'series-1', Type: 'Series' } });

      await service.getMetadata('series-1');
      await service.getMetadata('series-1');

      // The map only ever holds an unsettled request - a later read is served
      // by the cache above it, never by a retained promise. The cache is
      // mocked to always miss here, so the second read reaching the API is
      // what proves the entry was released.
      expect(http.get).toHaveBeenCalledTimes(2);
    });
  });

  describe('getActiveSessions', () => {
    it('collects the playing item plus its season and series ids', async () => {
      http.get.mockResolvedValue({
        data: [
          { NowPlayingItem: { Id: 'movie1', Type: 'Movie' } },
          {
            NowPlayingItem: {
              Id: 'episode1',
              SeasonId: 'season1',
              SeriesId: 'series1',
              Type: 'Episode',
            },
          },
          // No NowPlayingItem (idle/remote-control session) is skipped.
          { Id: 'idle-session' },
        ],
      });

      const playing = await service.getActiveSessions();

      expect(http.get).toHaveBeenCalledWith('/Sessions');
      expect(playing).toEqual(
        new Set(['movie1', 'episode1', 'season1', 'series1']),
      );
    });

    it('returns an empty set when the sessions request fails', async () => {
      http.get.mockRejectedValue(new Error('boom'));
      await expect(service.getActiveSessions()).resolves.toEqual(
        new Set<string>(),
      );
    });
  });

  describe('createCollection', () => {
    it('omits Ids when no initial item is provided', async () => {
      // The full item set must never be sent on create (the ids go in the query
      // string → HTTP 414 at scale); they are added via addBatchToCollection.
      http.post.mockResolvedValueOnce({ data: { Id: 'collection-1' } });
      http.get.mockResolvedValueOnce({
        data: {
          Id: 'collection-1',
          Name: 'New Collection',
          Overview: 'summary',
          ChildCount: 0,
        },
      });

      const result = await service.createCollection({
        libraryId: 'library-1',
        title: 'New Collection',
        type: 'show',
      });

      expect(http.post).toHaveBeenCalledWith('/Collections', null, {
        params: {
          Name: 'New Collection',
          ParentId: 'library-1',
          IsLocked: true,
        },
      });
      expect(http.get).toHaveBeenCalledWith('/Users/user-1/Items/collection-1');
      expect(result).toEqual(
        expect.objectContaining({
          id: 'collection-1',
          title: 'New Collection',
        }),
      );
    });

    it('creates with a single initial item id when provided', async () => {
      // Emby 500s on an empty create, so it gets exactly one item; the rest are
      // added via addBatchToCollection (#3075). One id keeps it under the URL
      // length limit that an all-ids create would hit (#3001).
      http.post.mockResolvedValueOnce({
        data: { Id: 'collection-1', Name: 'New Collection', ChildCount: 1 },
      });

      await service.createCollection({
        libraryId: 'library-1',
        title: 'New Collection',
        type: 'show',
        initialItemId: 'item-1',
      });

      expect(http.post).toHaveBeenCalledWith('/Collections', null, {
        params: {
          Name: 'New Collection',
          ParentId: 'library-1',
          Ids: 'item-1',
          IsLocked: true,
        },
      });
    });
  });

  // Mirrors the Jellyfin adapter's collection cache so the cross-library
  // manual-collection lookup stays cheap on repeated rule runs, while
  // create/rename/delete stay immediately visible.
  it('keeps the metadata of other items when one item is reset', () => {
    const others = ['emby:metadata:12', 'emby:metadata-batch:12'];
    const rest = ['emby:metadata:1', 'emby:metadata-batch:1', 'emby:users'];
    embyCacheMocks.data.keys.mockReturnValue([...others, ...rest]);

    service.resetMetadataCache('1');
    expect(embyCacheMocks.data.del).toHaveBeenLastCalledWith(rest);

    service.resetMetadataCache();
    expect(embyCacheMocks.data.del).toHaveBeenLastCalledWith([
      ...others,
      ...rest,
    ]);
  });

  describe('collection caching', () => {
    it('does not cache an empty getCollections result', async () => {
      http.get.mockResolvedValueOnce({ data: { Items: [] } });

      await service.getCollections('library-1');

      expect(embyCacheMocks.data.set).not.toHaveBeenCalledWith(
        'emby:collections:library-1',
        expect.anything(),
        expect.anything(),
      );
    });

    it('invalidates the per-library collections cache after createCollection', async () => {
      http.post.mockResolvedValueOnce({ data: { Id: 'box-new', Name: 'New' } });

      await service.createCollection({
        libraryId: 'library-1',
        title: 'New',
        type: 'movie',
      });

      expect(embyCacheMocks.data.del).toHaveBeenCalledWith(
        'emby:collections:library-1',
      );
    });

    it('invalidates the per-library collections cache after updateCollection', async () => {
      http.get.mockResolvedValueOnce({ data: { Id: 'box-1', Name: 'Old' } });
      http.post.mockResolvedValueOnce({ data: undefined });
      jest
        .spyOn(service, 'getCollection')
        .mockResolvedValue({ id: 'box-1', title: 'New', smart: false } as any);

      await service.updateCollection({
        libraryId: 'library-1',
        collectionId: 'box-1',
        title: 'New',
      });

      expect(embyCacheMocks.data.del).toHaveBeenCalledWith(
        'emby:collections:library-1',
      );
    });

    it('clears every per-library collections entry on deleteCollection', async () => {
      embyCacheMocks.data.keys.mockReturnValueOnce([
        'emby:collections:library-1',
        'emby:collections:library-2',
        'emby:users',
      ]);

      await service.deleteCollection('box-1');

      expect(embyCacheMocks.data.del).toHaveBeenCalledWith([
        'emby:collections:library-1',
        'emby:collections:library-2',
      ]);
    });
  });

  // A truncated page is an HTTP 200, so the fail-closed contract cannot catch
  // it - the link lookup would read a partial listing as a confirmed miss.
  // Plex and Jellyfin throw here; #2594's verify-and-retry-with-a-corrected-id
  // path only runs on a rejection, so swallowing left it dead on Emby.
  describe('refreshItemMetadata', () => {
    it('propagates a failed refresh so the retry path can run', async () => {
      const failure = new Error('boom');
      http.post.mockRejectedValueOnce(failure);

      await expect(service.refreshItemMetadata('item-1')).rejects.toBe(failure);
    });
  });

  describe('scanFolder', () => {
    it('reports the folder as deleted so Emby re-validates it', async () => {
      http.post.mockResolvedValueOnce({ status: 204 });

      await service.scanFolder('lib-1', '/media/movies/Movie A (2021)');

      expect(http.post).toHaveBeenCalledWith('/Library/Media/Updated', {
        Updates: [
          { Path: '/media/movies/Movie A (2021)', UpdateType: 'Deleted' },
        ],
      });
    });
  });

  describe('getCollections cache preference', () => {
    it('bypasses the cached listing when the caller needs a live answer', async () => {
      embyCacheMocks.data.get.mockReturnValue([
        { id: 'stale', title: 'Stale', childCount: 1 },
      ]);
      http.get.mockResolvedValueOnce({
        data: { Items: [{ Id: 'fresh', Name: 'Fresh', ChildCount: 1 }] },
      });

      // Cached by default (per-item rule reads), live when asked.
      expect((await service.getCollections('library-1'))[0].id).toBe('stale');
      expect((await service.getCollections('library-1', false))[0].id).toBe(
        'fresh',
      );
    });
  });

  describe('getCollections paging', () => {
    it('pages past the batch limit instead of truncating', async () => {
      const page = (start: number, count: number) => ({
        data: {
          Items: Array.from({ length: count }, (_, i) => ({
            Id: `box-${start + i}`,
            Name: `Box ${start + i}`,
            ChildCount: 1,
          })),
          TotalRecordCount: 501,
        },
      });
      embyCacheMocks.data.get.mockReturnValue(undefined);
      http.get
        .mockResolvedValueOnce(page(0, 500))
        .mockResolvedValueOnce(page(500, 1));

      const collections = await service.getCollections('library-1');

      expect(collections).toHaveLength(501);
      expect(http.get).toHaveBeenNthCalledWith(
        2,
        '/Items',
        expect.objectContaining({
          params: expect.objectContaining({ StartIndex: 500 }),
        }),
      );
    });

    // Two pages, and the look-up of the collection that a folder in it asks for.
    it.each([1, 2, 3])(
      'stops during request %i when asked to',
      async (during) => {
        const stop = new AbortController();
        http.get.mockImplementation(
          async (_url: string, options?: { signal?: AbortSignal }) => {
            if (http.get.mock.calls.length === during) stop.abort();
            options?.signal?.throwIfAborted();
            return {
              data: {
                Id: 'box-1',
                Items: [{ Id: '1', Type: 'Folder', IsFolder: true }],
                TotalRecordCount: 2,
              },
            };
          },
        );

        await expect(
          service.getCollectionChildren('box-1', { abortSignal: stop.signal }),
        ).rejects.toThrow('aborted');
        expect(http.get).toHaveBeenCalledTimes(during);
      },
    );
  });

  describe('getCollectionChildren', () => {
    it('re-throws enumeration failures so callers never mistake a failed read for an empty collection', async () => {
      http.get.mockRejectedValueOnce(new Error('boom'));

      await expect(service.getCollectionChildren('box-1')).rejects.toThrow(
        'boom',
      );
    });

    describe('with a library among the children', () => {
      const answer = (collection: () => unknown) =>
        http.get.mockImplementation(async (url: string) =>
          url === '/Items'
            ? {
                data: {
                  Items: [
                    { Id: '3', Type: 'CollectionFolder', IsFolder: true },
                  ],
                  TotalRecordCount: 1,
                },
              }
            : collection(),
        );

      // Emby answers for a missing collection with its libraries, which became
      // manual members of a movie collection.
      it('fails when the collection is gone', async () => {
        answer(() => {
          throw createResponseError(404);
        });

        await expect(service.getCollectionChildren('box-1')).rejects.toThrow(
          'no longer exists',
        );
      });

      it('answers with it when the collection is there', async () => {
        answer(() => ({ data: { Id: 'box-1', Name: 'Box', Type: 'BoxSet' } }));

        await expect(
          service.getCollectionChildren('box-1'),
        ).resolves.toMatchObject([{ id: '3' }]);
      });
    });

    // A bare Limit truncated at MAX_PAGE_SIZE while callers treat a non-empty
    // children list as a complete snapshot, so everything past the cap looked
    // absent - clearing rule-removal markers and mis-reconciling membership.
    it('pages past the batch limit instead of truncating', async () => {
      const page = (start: number, count: number) => ({
        data: {
          Items: Array.from({ length: count }, (_, i) => ({
            Id: `item-${start + i}`,
            Name: `Item ${start + i}`,
            Type: 'Movie',
          })),
          TotalRecordCount: 501,
        },
      });
      http.get
        .mockResolvedValueOnce(page(0, 500))
        .mockResolvedValueOnce(page(500, 1));

      const children = await service.getCollectionChildren('box-1');

      expect(children).toHaveLength(501);
      expect(children[500].id).toBe('item-500');
      expect(http.get).toHaveBeenNthCalledWith(
        2,
        '/Items',
        expect.objectContaining({
          params: expect.objectContaining({ StartIndex: 500 }),
        }),
      );
    });
  });

  // #3550: a library grouping films into collections answered a Movie-typed
  // listing with BoxSet rows, which the mapper turns into a movie with no
  // external IDs.
  describe('listings drop kinds the query did not ask for', () => {
    beforeEach(() => {
      http.get.mockResolvedValue({
        data: {
          Items: [
            { Id: 'movie-1', Type: 'Movie' },
            { Id: 'boxset-1', Type: 'BoxSet' },
          ],
          TotalRecordCount: 2,
        },
      });
    });

    it.each([
      [
        'getLibraryContents',
        async () =>
          (
            await service.getLibraryContents('library-1', {
              offset: 0,
              limit: 30,
              type: 'movie' as const,
            })
          ).items,
      ],
      [
        'searchLibraryContents',
        () => service.searchLibraryContents('library-1', 'query', 'movie'),
      ],
      ['searchContent', () => service.searchContent('query')],
    ])('%s drops the BoxSet row', async (_method, read) => {
      expect((await read()).map((item) => item.id)).toEqual(['movie-1']);
    });

    // /Users/{id}/Items/Latest groups episodes under their series, so an
    // Episode request answers with Series rows (Emby 4.9.5). Filtering to the
    // requested kinds alone would empty recently-added TV.
    it('getRecentlyAdded keeps grouped Series rows', async () => {
      http.get.mockResolvedValue({
        data: [
          { Id: 'series-1', Type: 'Series' },
          { Id: 'boxset-1', Type: 'BoxSet' },
        ],
      });

      const items = await service.getRecentlyAdded('library-1', { limit: 10 });

      expect(items.map((item) => item.id)).toEqual(['series-1']);
    });
  });

  // Every library-scoped Emby query opts out of BoxSet collapsing, as
  // JELLYFIN_LIBRARY_QUERY_DEFAULTS does on the Jellyfin side (#2554, #3550).
  describe('library queries opt out of BoxSet collapsing', () => {
    beforeEach(() => {
      http.get.mockResolvedValue({ data: { Items: [], TotalRecordCount: 0 } });
    });

    it.each([
      [
        'getLibraryContents',
        () => service.getLibraryContents('library-1', { offset: 0, limit: 30 }),
      ],
    ])('%s opts out', async (_method, read) => {
      await read();

      expect(http.get.mock.calls.at(-1)?.[1]?.params).toEqual(
        expect.objectContaining({ CollapseBoxSetItems: false }),
      );
    });
  });

  describe('getLibraryContents', () => {
    it('uses Emby native studio sorting', async () => {
      http.get
        .mockResolvedValueOnce({ data: { Items: [], TotalRecordCount: 0 } })
        .mockResolvedValueOnce({ data: { Items: [], TotalRecordCount: 0 } });

      await service.getLibraryContents('library-1', {
        offset: 0,
        limit: 30,
        type: 'movie',
        sort: 'studio',
        sortOrder: 'desc',
      });

      const itemsCall = http.get.mock.calls.find(([path]) => path === '/Items');
      expect(itemsCall?.[1]?.params).toEqual(
        expect.objectContaining({
          SortBy: 'Studio',
          SortOrder: 'Descending',
        }),
      );
    });

    // Emby answered 500 to the watch count sort without a user (#2911). Every
    // other read, a rule run's too, must keep what no single user may see.
    it.each([
      ['watchCount' as const, 'PlayCount', 'user-1'],
      ['rating' as const, 'CommunityRating', undefined],
      [undefined, 'SortName', undefined],
    ])('reads a library sorted by %s: %s, user %s', async (sort, by, user) => {
      http.get.mockResolvedValue({ data: { Items: [], TotalRecordCount: 0 } });

      await service.getLibraryContents('library-1', { sort });

      const params = http.get.mock.calls.at(-1)?.[1]?.params;
      expect([params.SortBy, params.UserId]).toEqual([by, user]);
    });

    // A rule run reads its library through this too, and must not see another's.
    it.each([
      ['library-1', 'library-1'],
      ['all', undefined],
    ])('lists library %s below %s', async (id, ParentId) => {
      http.get.mockResolvedValue({ data: { Items: [], TotalRecordCount: 0 } });

      await service.getLibraryContents(id);

      expect(http.get.mock.calls.at(-1)?.[1]?.params).toMatchObject({
        ParentId,
        IncludeItemTypes: 'Movie,Series',
      });
    });

    // A rule run identifies an episode by its file in Sonarr (#3896), and an
    // item without a year gets one from the end of its title (#4379).
    it('requests each item path and year', async () => {
      http.get
        .mockResolvedValueOnce({ data: { Items: [], TotalRecordCount: 0 } })
        .mockResolvedValueOnce({ data: { Items: [], TotalRecordCount: 0 } });

      await service.getLibraryContents('library-1', { offset: 0, limit: 30 });

      const itemsCall = http.get.mock.calls.find(([path]) => path === '/Items');
      expect(
        (itemsCall?.[1] as { params: { Fields: string } }).params.Fields.split(
          ',',
        ),
      ).toEqual(expect.arrayContaining(['Path', 'ProductionYear']));
    });

    it('re-throws page read failures so callers never mistake a failed read for an empty library', async () => {
      http.get.mockRejectedValueOnce(new Error('boom'));

      await expect(
        service.getLibraryContents('library-1', { offset: 0, limit: 50 }),
      ).rejects.toThrow('boom');
    });

    it('re-throws library count read failures instead of reporting zero', async () => {
      http.get.mockRejectedValueOnce(new Error('boom'));

      await expect(
        service.getLibraryContentCount('library-1', 'movie'),
      ).rejects.toThrow('boom');
    });
  });

  // Collection reads must be user-scoped: Emby resolves the BoxSet query
  // against a user's library view, so the plain /Items path can miss or 404,
  // which would break the manual-collection bootstrap (incl. the cross-library
  // lookup). Maintainerr only ever operates as an admin, so when no user is
  // configured we resolve one rather than degrade to /Items.
  // #3344: undefined must mean "the server says it is gone", so callers that
  // unlink on a missing collection never act on an unreachable server.
  // #3344: these guards sit above the try, so they answered "confirmed
  // absent" for "adapter not ready" - what callers unlink and truncate on.
  describe('uninitialized client', () => {
    const clearHttp = () => {
      (service as unknown as { http?: unknown }).http = undefined;
    };

    it('getCollection honours throwOnError', async () => {
      clearHttp();
      await expect(service.getCollection('box-1', true)).rejects.toThrow(
        'Emby not initialized',
      );
      await expect(service.getCollection('box-1')).resolves.toBeUndefined();
    });

    it('getLibraryContents throws instead of returning an empty page', async () => {
      clearHttp();
      await expect(service.getLibraryContents('library-1')).rejects.toThrow(
        'Emby not initialized',
      );
    });
  });

  describe('getCollection missing vs unreachable', () => {
    it('returns undefined on 404 even when asked to throw', async () => {
      setHttp();
      http.get.mockRejectedValueOnce(createResponseError(404));

      await expect(
        service.getCollection('box-1', true),
      ).resolves.toBeUndefined();
    });

    it('throws on any other failure when asked to throw', async () => {
      setHttp();
      const error = createResponseError(502);
      http.get.mockRejectedValueOnce(error);

      await expect(service.getCollection('box-1', true)).rejects.toBe(error);
    });
  });

  describe('user-scoped collection reads', () => {
    const clearConfiguredUser = () => {
      // Clear the user directly: setHttp(undefined) would hit its default param.
      (service as unknown as { embyUserId?: string }).embyUserId = undefined;
    };

    it('scopes reads to the configured admin user without querying /Users', async () => {
      http.get.mockResolvedValue({ data: { Items: [] } });

      await service.getCollections('library-1');
      await service.getCollectionChildren('box-1');

      expect(http.get).toHaveBeenCalledWith(
        '/Items',
        expect.objectContaining({
          params: expect.objectContaining({
            UserId: 'user-1',
            ParentId: 'library-1',
          }),
        }),
      );
      expect(http.get).toHaveBeenCalledWith(
        '/Items',
        expect.objectContaining({
          params: expect.objectContaining({
            UserId: 'user-1',
            ParentId: 'box-1',
          }),
        }),
      );
      expect(http.get).not.toHaveBeenCalledWith('/Users/Query');
    });

    it('auto-resolves an admin user when none is configured (token-only setup)', async () => {
      clearConfiguredUser();
      http.get.mockImplementation((path: string) =>
        path === '/Users/Query'
          ? Promise.resolve({
              data: [
                { Id: 'viewer-1', Policy: { IsAdministrator: false } },
                { Id: 'admin-9', Policy: { IsAdministrator: true } },
              ],
            })
          : Promise.resolve({ data: { Items: [] } }),
      );

      await service.getCollections('library-1');

      expect(http.get).toHaveBeenCalledWith(
        '/Items',
        expect.objectContaining({
          params: expect.objectContaining({
            UserId: 'admin-9',
            ParentId: 'library-1',
          }),
        }),
      );
    });

    it('falls back to an unscoped read (no UserId) when no admin can be resolved', async () => {
      clearConfiguredUser();
      http.get.mockImplementation((path: string) =>
        path === '/Users/Query'
          ? Promise.resolve({ data: { Items: [] } })
          : Promise.resolve({ data: { Items: [] } }),
      );

      await service.getCollections('library-1');

      const itemsCall = http.get.mock.calls.find((c) => c[0] === '/Items');
      expect(itemsCall).toBeDefined();
      expect(itemsCall[1].params.ParentId).toBe('library-1');
      expect(itemsCall[1].params.UserId).toBeUndefined();
    });

    // Emby answers 404 on the unscoped route for a collection that exists, so
    // the caller read a live collection as gone and dropped its link.
    it('resolves a user before reading a collection instead of going unscoped', async () => {
      clearConfiguredUser();
      http.get.mockImplementation((path: string) =>
        path === '/Users/Query'
          ? Promise.resolve({
              data: [{ Id: 'admin-9', Policy: { IsAdministrator: true } }],
            })
          : Promise.resolve({ data: { Id: 'box-1', Name: 'Box' } }),
      );

      await expect(service.getCollection('box-1', true)).resolves.toEqual(
        expect.objectContaining({ id: 'box-1' }),
      );
      expect(http.get).toHaveBeenCalledWith('/Users/admin-9/Items/box-1');
      expect(http.get).not.toHaveBeenCalledWith('/Items/box-1');
    });

    it('does not call a collection missing when no user can scope the lookup', async () => {
      clearConfiguredUser();
      http.get.mockResolvedValue({ data: { Items: [] } });

      await expect(service.getCollection('box-1', true)).rejects.toThrow(
        'no user to scope the lookup',
      );
      await expect(service.getCollection('box-1')).resolves.toBeUndefined();
      expect(http.get).not.toHaveBeenCalledWith('/Items/box-1');
    });

    // The unscoped read 404s, so the update failed outright on a token-only
    // setup; the list form would answer a trimmed item and write back a wipe.
    it('reads the collection to update through the user-scoped route', async () => {
      clearConfiguredUser();
      http.get.mockImplementation((path: string) =>
        path === '/Users/Query'
          ? Promise.resolve({
              data: [{ Id: 'admin-9', Policy: { IsAdministrator: true } }],
            })
          : Promise.resolve({ data: { Id: 'box-1', Name: 'Box' } }),
      );
      http.post.mockResolvedValue({ data: {} });

      await service.updateCollection({
        collectionId: 'box-1',
        libraryId: 'library-1',
        title: 'Renamed',
      } as any);

      expect(http.get).toHaveBeenCalledWith('/Users/admin-9/Items/box-1');
    });

    // Unscoped, Emby answers the physical folder tree, which never holds the
    // CollectionFolder id stored as the library, so every child read as "not in
    // this library" and the cleanup silently removed nothing.
    it('scopes the library-membership check so cleanup can match its children', async () => {
      jest
        .spyOn(service, 'getCollectionChildren')
        .mockResolvedValueOnce([{ id: 'item-1' }] as any)
        .mockResolvedValueOnce([]);
      const removeBatch = jest
        .spyOn(service, 'removeBatchFromCollection')
        .mockResolvedValue(undefined as never);
      jest.spyOn(service, 'deleteCollection').mockResolvedValue(undefined);
      http.get.mockResolvedValue({ data: [{ Id: 'library-1' }] });

      await service.cleanupCollectionForLibrary('box-1', 'library-1', false);

      expect(http.get).toHaveBeenCalledWith('/Items/item-1/Ancestors', {
        params: { UserId: 'user-1' },
      });
      expect(removeBatch).toHaveBeenCalledWith('box-1', ['item-1']);
    });
  });

  // A 4xx means Emby processed the write and declined it. Anything else, a 5xx
  // or no answer at all, may still have been applied, and recording it as
  // refused lets the next rule run adopt the item as manual (AGENTS.md guard 5).
  describe('collection membership writes', () => {
    const ids = Array.from({ length: 17 }, (_, i) => `item-${i}`);
    const chunks = [ids.slice(0, 8), ids.slice(8, 16), ids.slice(16)];

    it.each([
      ['add', 'post', () => service.addBatchToCollection('box-1', ids)],
      [
        'remove',
        'delete',
        () => service.removeBatchFromCollection('box-1', ids),
      ],
    ] as const)(
      '%s sends every chunk and separates refused from unanswered',
      async (_name, method, write) => {
        http[method]
          .mockResolvedValueOnce({})
          .mockRejectedValueOnce(createResponseError(400))
          .mockRejectedValueOnce(
            new AxiosError('socket hang up', 'ECONNRESET'),
          );

        await expect(write()).resolves.toEqual({
          refused: chunks[1],
          unknown: chunks[2],
        });
        expect(
          http[method].mock.calls.map((call) => [call[0], call.at(-1)]),
        ).toEqual(
          chunks.map((chunk) => [
            '/Collections/box-1/Items',
            { params: { Ids: chunk.join(',') } },
          ]),
        );
      },
    );

    it('reports every id as unanswered when Emby is not initialized', async () => {
      (service as unknown as { http: undefined }).http = undefined;

      await expect(
        service.addBatchToCollection('box-1', ['item-1']),
      ).resolves.toEqual({ refused: [], unknown: ['item-1'] });
      await expect(
        service.removeBatchFromCollection('box-1', ['item-1']),
      ).resolves.toEqual({ refused: [], unknown: ['item-1'] });
    });

    it.each([
      ['add', 'post', () => service.addToCollection('box-1', 'item-1')],
      [
        'remove',
        'delete',
        () => service.removeFromCollection('box-1', 'item-1'),
      ],
    ] as const)(
      'throws from the single %s when Emby never answered',
      async (_name, method, write) => {
        http[method].mockRejectedValue(
          new AxiosError('socket hang up', 'ECONNRESET'),
        );

        await expect(write()).rejects.toThrow('item-1');
      },
    );
  });

  describe('updateCollection', () => {
    it('persists ForcedSortName when sortTitle is provided', async () => {
      http.get.mockResolvedValueOnce({
        data: {
          Id: 'collection-1',
          Name: 'Current',
          Overview: 'Existing',
          ForcedSortName: 'Old Sort',
        },
      });
      http.post.mockResolvedValueOnce({ data: undefined });
      jest.spyOn(service, 'getCollection').mockResolvedValue({
        id: 'collection-1',
        title: 'Current',
        smart: false,
      } as any);

      await service.updateCollection({
        libraryId: 'library-1',
        collectionId: 'collection-1',
        sortTitle: 'New Sort',
      });

      expect(http.get).toHaveBeenCalledWith('/Users/user-1/Items/collection-1');
      expect(http.post).toHaveBeenCalledWith(
        '/Items/collection-1',
        expect.objectContaining({ ForcedSortName: 'New Sort' }),
      );
    });
  });

  describe('computeLibraryStorageSizes', () => {
    it('pages through user-scoped items and sums item sizes', async () => {
      jest.spyOn(service, 'getLibraries').mockResolvedValue([
        {
          id: 'library-1',
          title: 'Movies',
          type: 'movie',
        } as any,
      ]);
      http.get
        .mockResolvedValueOnce({
          data: {
            Items: [
              { Id: 'movie-1', Size: 100 },
              { Id: 'episode-1', MediaSources: [{ Size: 200 }] },
            ],
            TotalRecordCount: 3,
          },
        })
        .mockResolvedValueOnce({
          data: {
            Items: [{ Id: 'episode-2', Size: 300 }],
            TotalRecordCount: 3,
          },
        });

      await expect(service.computeLibraryStorageSizes()).resolves.toEqual(
        new Map([['library-1', 600]]),
      );

      expect(http.get).toHaveBeenNthCalledWith(1, '/Users/user-1/Items', {
        params: {
          ParentId: 'library-1',
          Recursive: true,
          IncludeItemTypes: 'Movie,Episode',
          Fields: 'MediaSources',
          Limit: 500,
          StartIndex: 0,
          EnableTotalRecordCount: true,
          CollapseBoxSetItems: false,
        },
      });
      expect(http.get).toHaveBeenNthCalledWith(2, '/Users/user-1/Items', {
        params: {
          ParentId: 'library-1',
          Recursive: true,
          IncludeItemTypes: 'Movie,Episode',
          Fields: 'MediaSources',
          Limit: 500,
          StartIndex: 2,
          EnableTotalRecordCount: true,
          CollapseBoxSetItems: false,
        },
      });
    });
  });

  describe('getAllIdsForContextAction', () => {
    it('resolves show context to episode ids via seasons', async () => {
      const getChildrenMetadata = jest
        .spyOn(service, 'getChildrenMetadata')
        .mockResolvedValueOnce([{ id: 'season-1' } as any])
        .mockResolvedValueOnce([
          { id: 'episode-1' } as any,
          { id: 'episode-2' } as any,
        ]);

      await expect(
        service.getAllIdsForContextAction(
          'episode',
          { type: 'show', id: 'show-1' },
          'show-1',
        ),
      ).resolves.toEqual(['episode-1', 'episode-2']);

      // Throwing reads: an expansion that silently resolved to nothing
      // reported the action as done (#3381).
      expect(getChildrenMetadata).toHaveBeenNthCalledWith(
        1,
        'show-1',
        'season',
        true,
      );
      expect(getChildrenMetadata).toHaveBeenNthCalledWith(
        2,
        'season-1',
        'episode',
        true,
      );
    });

    it('propagates a failed children read instead of resolving to nothing', async () => {
      jest
        .spyOn(service, 'getChildrenMetadata')
        .mockRejectedValue(new Error('emby down'));

      await expect(
        service.getAllIdsForContextAction(
          'season',
          { type: 'show', id: 'show-1' },
          'show-1',
        ),
      ).rejects.toThrow('emby down');
    });
  });

  describe('cleanupCollectionForLibrary', () => {
    it('checks ancestor membership before removing items from a shared collection', async () => {
      jest
        .spyOn(service, 'getCollectionChildren')
        .mockResolvedValueOnce([
          { id: 'item-1' } as any,
          { id: 'item-2' } as any,
        ])
        .mockResolvedValueOnce([{ id: 'item-2' } as any]);
      const removeBatchFromCollection = jest
        .spyOn(service, 'removeBatchFromCollection')
        .mockResolvedValue({ refused: [], unknown: [] });
      const deleteCollection = jest
        .spyOn(service, 'deleteCollection')
        .mockResolvedValue(undefined);
      http.get.mockImplementation(async (path: string) => {
        if (path === '/Items/item-1/Ancestors') {
          return { data: [{ Id: 'library-1' }] };
        }
        if (path === '/Items/item-2/Ancestors') {
          return { data: [{ Id: 'other-library' }] };
        }
        throw new Error(`Unexpected path ${path}`);
      });

      await service.cleanupCollectionForLibrary(
        'collection-1',
        'library-1',
        false,
      );

      expect(removeBatchFromCollection).toHaveBeenCalledWith('collection-1', [
        'item-1',
      ]);
      expect(deleteCollection).not.toHaveBeenCalled();
    });
  });

  describe('getWatchHistory', () => {
    it('skips individual user visibility misses but keeps other users', async () => {
      http.get.mockImplementation(async (path: string) => {
        if (path === '/Users/Query') {
          return {
            data: [
              { Id: 'user-1', Name: 'Alice' },
              { Id: 'user-2', Name: 'Bob' },
            ],
          };
        }
        if (path === '/Users/user-1/Items/item-1') {
          throw createResponseError(403);
        }
        if (path === '/Users/user-2/Items/item-1') {
          return {
            data: {
              Id: 'item-1',
              UserData: {
                Played: true,
                LastPlayedDate: '2024-01-01T00:00:00.000Z',
              },
            },
          };
        }
        throw new Error(`Unexpected path ${path}`);
      });

      await expect(service.getWatchHistory('item-1')).resolves.toEqual([
        expect.objectContaining({ userId: 'user-2', itemId: 'item-1' }),
      ]);
    });

    it('rethrows a per-user transport failure rather than understating the history', async () => {
      // Swallowing it drops a user who may have watched the item, and callers
      // read the shortened result as a confirmed date (#3531).
      const error = createResponseError(502);
      http.get.mockImplementation(async (path: string) => {
        if (path === '/Users/Query') {
          return { data: [{ Id: 'user-1', Name: 'Alice' }] };
        }
        throw error;
      });

      await expect(service.getWatchHistory('item-1')).rejects.toBe(error);
    });

    it('rethrows top-level user lookup failures instead of treating them as empty history', async () => {
      const error = createResponseError(502);
      http.get.mockRejectedValueOnce(error);

      await expect(service.getWatchHistory('item-1')).rejects.toBe(error);
    });
  });

  describe('getDescendantEpisodeWatchHistory', () => {
    const children = (parentId: string, ids: string[]) => ({
      data: {
        Items: ids.map((Id) => ({ Id, Type: 'Episode' })),
        TotalRecordCount: ids.length,
      },
    });

    it('keys every episode of a show by id with its per-user records', async () => {
      http.get.mockImplementation(async (path: string, config?: any) => {
        if (path === '/Shows/show-1/Seasons') {
          return { data: { Items: [{ Id: 'season-1' }, { Id: 'season-2' }] } };
        }
        if (path === '/Items') {
          return children(config.params.ParentId, [
            `${config.params.ParentId}-ep`,
          ]);
        }
        if (path === '/Users/Query') return { data: [{ Id: 'user-1' }] };
        return {
          data: {
            UserData: {
              Played: path.endsWith('season-1-ep'),
              LastPlayedDate: '2024-06-02T00:00:00.000Z',
            },
          },
        };
      });

      await expect(
        service.getDescendantEpisodeWatchHistory('show-1', 'show'),
      ).resolves.toEqual({
        'season-1-ep': [
          expect.objectContaining({
            userId: 'user-1',
            watchedAt: new Date('2024-06-02T00:00:00.000Z'),
          }),
        ],
        'season-2-ep': [],
      });
    });

    it('propagates a failed episode read instead of dropping the episode', async () => {
      http.get.mockImplementation(async (path: string) => {
        if (path === '/Items') return children('season-1', ['ep-1']);
        if (path === '/Users/Query') return { data: [{ Id: 'user-1' }] };
        throw createResponseError(502);
      });

      await expect(
        service.getDescendantEpisodeWatchHistory('season-1', 'season'),
      ).rejects.toThrow();
    });
  });

  describe('getLastPlayedAt', () => {
    const users = [
      { Id: 'user-1', Name: 'Alice' },
      { Id: 'user-2', Name: 'Bob' },
    ];

    it('returns the newest playback timestamp across multiple users', async () => {
      http.get.mockImplementation(async (path: string) => {
        if (path === '/Users/Query') return { data: users };
        const isSecondUser = path.includes('/user-2/');
        return {
          data: {
            UserData: {
              Played: !isSecondUser,
              LastPlayedDate: isSecondUser
                ? '2024-06-03T00:00:00.000Z'
                : '2024-06-01T00:00:00.000Z',
            },
          },
        };
      });

      await expect(service.getLastPlayedAt('item-1')).resolves.toEqual(
        new Date('2024-06-03T00:00:00.000Z'),
      );
      expect(http.get).toHaveBeenCalledWith('/Users/user-1/Items/item-1');
      expect(http.get).toHaveBeenCalledWith('/Users/user-2/Items/item-1');
    });

    it('returns null when no user has playback history', async () => {
      http.get.mockImplementation(async (path: string) =>
        path === '/Users/Query'
          ? { data: users }
          : { data: { UserData: { Played: false } } },
      );

      await expect(service.getLastPlayedAt('item-1')).resolves.toBeNull();
    });

    it('rejects when a user-scoped item lookup fails', async () => {
      http.get.mockImplementation(async (path: string) => {
        if (path === '/Users/Query') return { data: users };
        if (path.includes('/user-2/')) throw new Error('lookup failed');
        return { data: { UserData: {} } };
      });

      await expect(service.getLastPlayedAt('item-1')).rejects.toThrow(
        'lookup failed',
      );
    });

    it('rejects when the user list lookup fails', async () => {
      http.get.mockRejectedValue(new Error('users failed'));

      await expect(service.getLastPlayedAt('item-1')).rejects.toThrow(
        'users failed',
      );
    });
  });

  describe('itemExists', () => {
    it('returns true when Emby returns the item, scoped to the user', async () => {
      http.get.mockResolvedValueOnce({ data: { Id: '42' } });

      await expect(service.itemExists('42')).resolves.toBe(true);
      expect(http.get).toHaveBeenCalledWith('/Users/user-1/Items/42');
    });

    it('returns false on a 404 from Emby', async () => {
      http.get.mockRejectedValueOnce(createResponseError(404));

      await expect(service.itemExists('42')).resolves.toBe(false);
    });

    it.each([
      ['a library', 'CollectionFolder', false],
      ['a show', 'Series', true],
    ])('answers for %s (%s) with %s', async (_name, Type, expected) => {
      http.get.mockResolvedValueOnce({
        data: { Id: '3', Type, IsFolder: true },
      });

      await expect(service.itemExists('3')).resolves.toBe(expected);
    });

    it.each([
      ['no item', {}],
      [
        'a folder nobody asked for',
        { Id: '3', Type: 'CollectionFolder', IsFolder: true },
      ],
    ])('throws when a 200 carries %s, as from a proxy', async (_name, data) => {
      http.get.mockResolvedValueOnce({ data });

      await expect(service.itemExists('42')).rejects.toThrow('item 42');
    });

    it('rethrows non-404 errors so overlay revert callers preserve backups', async () => {
      const error = createResponseError(500);
      http.get.mockRejectedValueOnce(error);

      await expect(service.itemExists('42')).rejects.toBe(error);
    });

    // Emby 404s the unscoped /Items/{id} route for an item that exists.
    describe('without a configured user', () => {
      beforeEach(() => {
        (service as unknown as { embyUserId?: string }).embyUserId = undefined;
      });

      const withResolvedAdmin = (item: unknown) =>
        http.get.mockImplementation((path: string) =>
          path === '/Users/Query'
            ? Promise.resolve({
                data: [{ Id: 'admin-9', Policy: { IsAdministrator: true } }],
              })
            : Promise.resolve({ data: item }),
        );

      it('resolves a single id through the auto-resolved user', async () => {
        withResolvedAdmin({ Id: '42' });

        await expect(service.itemExists('42')).resolves.toBe(true);
        expect(http.get).toHaveBeenCalledWith('/Users/admin-9/Items/42');
      });

      // Without a user the answer is unknown, and an unknown must never reach
      // the caller as "deleted" - that is what removes live media.
      it('stays inconclusive when no user can be resolved', async () => {
        http.get.mockResolvedValue({ data: { Items: [] } });

        await expect(service.itemExists('42')).rejects.toThrow(
          'no user to scope the lookup',
        );
      });
    });
  });

  describe('playlists', () => {
    const playlistItems: Record<string, string[]> = {
      'playlist-1': ['movie-1'],
      'playlist-2': ['movie-2'],
    };
    const readEmby = (url: string): Promise<{ data: EmbyItemsQueryResponse }> =>
      Promise.resolve(
        url === '/Items'
          ? {
              data: {
                Items: Object.keys(playlistItems).map((Id) => ({
                  Id,
                  Name: 'Sample Playlist',
                })),
                TotalRecordCount: Object.keys(playlistItems).length,
              },
            }
          : {
              data: {
                Items: playlistItems[url.split('/')[2]].map((Id) => ({
                  Id,
                  Type: 'Movie',
                })),
              },
            },
      );
    const itemIds = async (playlistId: string, run?: ArrLookupCache) =>
      (await service.getPlaylistItems(playlistId, run)).map(({ id }) => id);

    beforeEach(() => {
      http.get.mockImplementation(readEmby);
    });

    // Emby answers 500 items per page, and a truncated page is still a 200.
    it('reads every page of the playlist listing', async () => {
      http.get.mockImplementation(
        (url: string, config: { params: { StartIndex: number } }) =>
          url === '/Items'
            ? Promise.resolve({
                data: {
                  Items: [
                    {
                      Id: config.params.StartIndex
                        ? 'playlist-2'
                        : 'playlist-1',
                    },
                  ],
                  TotalRecordCount: 2,
                },
              })
            : readEmby(url),
      );

      const playlists = await service.getPlaylists('');

      expect(playlists.map(({ id }) => id)).toEqual([
        'playlist-1',
        'playlist-2',
      ]);
      expect(await itemIds('playlist-2')).toEqual(['movie-2']);
    });

    // A partial read would let a "not in any playlist" rule match an item that
    // is in one, so a failed read must not look empty.
    it.each([
      {
        failure: 'the listing fails',
        get: (url: string) =>
          url === '/Items'
            ? Promise.reject(createResponseError(502))
            : readEmby(url),
      },
      {
        failure: 'the listing is not a list',
        get: (url: string) =>
          url === '/Items'
            ? Promise.resolve({ data: '<html>' })
            : readEmby(url),
      },
      {
        failure: "a playlist's items fail",
        get: (url: string) =>
          url.includes('playlist-2')
            ? Promise.reject(createResponseError(502))
            : readEmby(url),
      },
      {
        failure: "a playlist's items are not a list",
        get: (url: string) =>
          url.includes('playlist-2')
            ? Promise.resolve({ data: '<html>' })
            : readEmby(url),
      },
    ])(
      'rejects instead of answering a partial list when $failure',
      async ({ get }) => {
        http.get.mockImplementation(get);

        await expect(service.getPlaylists('')).rejects.toThrow();
      },
    );

    it('keeps a failed read for the rest of the run instead of reading again', async () => {
      const run = new ArrLookupCache();
      http.get.mockRejectedValue(createResponseError(502));
      await expect(service.getPlaylists('', run)).rejects.toThrow();

      http.get.mockImplementation(readEmby);
      await expect(
        service.getPlaylistItems('playlist-1', run),
      ).rejects.toThrow();
    });

    // A show read across two snapshots counts against both, and a client a
    // settings save cleared must not answer "in no playlist".
    it("keeps a rule run's playlists through a playlist change and a settings save", async () => {
      const run = new ArrLookupCache();
      const before = await itemIds('playlist-1', run);
      http.get.mockImplementation(async (url: string) => {
        const response = await readEmby(url);
        if (url.includes('playlist-1')) {
          response.data.Items.push({ Id: 'movie-4', Type: 'Movie' });
        }
        return response;
      });
      const afterChange = await itemIds('playlist-1', run);
      service.uninitialize();

      expect([before, afterChange, await itemIds('playlist-1', run)]).toEqual([
        ['movie-1'],
        ['movie-1'],
        ['movie-1'],
      ]);
      await expect(service.getPlaylists('')).rejects.toThrow();
    });
  });
});
