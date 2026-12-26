import {
  createPlexCollection,
  createPlexSeenBy,
  createPlexUserAccount,
} from '../../../../../test/utils/data';
import { EPlexDataType } from '../../plex-api/enums/plex-data-type-enum';
import { PlexCollection } from '../../plex-api/interfaces/collection.interface';
import {
  PlexLibrary,
  PlexLibraryItem,
  PlexSeenBy,
  PlexUserAccount,
} from '../../plex-api/interfaces/library.interfaces';
import { PlexMetadata } from '../../plex-api/interfaces/media.interface';
import { PlexMapper } from './plex.mapper';

describe('PlexMapper', () => {
  describe('isSupportedLibrary', () => {
    it.each([
      [
        { type: 'artist', key: '3', title: 'Music', agent: 'music-agent' },
        false,
      ],
    ] as const)('returns %s for %j', (plexLibrary, expected) => {
      expect(PlexMapper.isSupportedLibrary(plexLibrary as PlexLibrary)).toBe(
        expected,
      );
    });
  });

  describe('toMediaItemType', () => {
    it.each([['collection', 'movie']])('maps %s to %s', (input, expected) => {
      expect(PlexMapper.toMediaItemType(input as any)).toBe(expected);
    });
  });

  describe('toPlexDataType', () => {
    it.each([
      ['movie', EPlexDataType.MOVIES],
      ['show', EPlexDataType.SHOWS],
      ['season', EPlexDataType.SEASONS],
      ['episode', EPlexDataType.EPISODES],
    ])('maps %s to %s', (input, expected) => {
      expect(PlexMapper.toPlexDataType(input as any)).toBe(expected);
    });
  });

  describe('extractPlexAgentId', () => {
    it.each([
      ['plex://movie/5d776830880197001ec7f3eb', '5d776830880197001ec7f3eb'],
    ])('reads the agent id out of %s', (guid, expected) => {
      expect(PlexMapper.extractPlexAgentId(guid)).toBe(expected);
    });

    // Watchlist entries are keyed on the Plex agent id, so anything without one
    // has to come back undefined rather than a partial match.
    it.each([
      ['a legacy agent guid', 'com.plexapp.agents.imdb://tt1234567?lang=en'],
      ['a guid that only looks like one', 'notplex://movie/5d7768308801'],
      ['a missing type segment', 'plex://5d776830880197001ec7f3eb'],
      ['an empty type segment', 'plex:///5d776830880197001ec7f3eb'],
      ['a trailing separator', 'plex://movie/'],
      ['an id with unexpected characters', 'plex://movie/5d7768-30?lang=en'],
      ['nothing at all', undefined],
    ])('returns undefined for %s', (label, guid) => {
      expect(PlexMapper.extractPlexAgentId(guid)).toBeUndefined();
    });
  });

  describe('extractProviderIds', () => {
    it('should extract multiple provider ids', () => {
      const guids = [
        { id: 'imdb://tt1234567' },
        { id: 'tmdb://12345' },
        { id: 'tvdb://67890' },
      ];
      const result = PlexMapper.extractProviderIds(guids);
      expect(result.imdb).toEqual(['tt1234567']);
      expect(result.tmdb).toEqual(['12345']);
      expect(result.tvdb).toEqual(['67890']);
    });

    it('should extract provider ids from legacy Plex agent guids', () => {
      const guids = [
        { id: 'com.plexapp.agents.imdb://tt1234567?lang=en' },
        { id: 'com.plexapp.agents.themoviedb://12345?lang=en' },
        { id: 'com.plexapp.agents.thetvdb://67890?lang=en' },
      ];
      const result = PlexMapper.extractProviderIds(guids);
      expect(result.imdb).toEqual(['tt1234567']);
      expect(result.tmdb).toEqual(['12345']);
      expect(result.tvdb).toEqual(['67890']);
    });

    it('should drop the season and episode a legacy agent appends to the series id', () => {
      const guids = [{ id: 'com.plexapp.agents.thetvdb://73141/1/1?lang=en' }];
      const result = PlexMapper.extractProviderIds(guids);
      expect(result.tvdb).toEqual(['73141']);
    });

    it('should read the fallback guid when the item carries no Guid list', () => {
      const result = PlexMapper.extractProviderIds(
        undefined,
        'com.plexapp.agents.imdb://tt1234567?lang=en',
      );
      expect(result.imdb).toEqual(['tt1234567']);
    });

    it('should ignore a fallback guid the agent owns rather than a provider', () => {
      const result = PlexMapper.extractProviderIds(
        [{ id: 'tvdb://900000278' }],
        'tv.plex.agents.nfo.series://show/tvdb_900000278',
      );
      expect(result).toEqual({
        imdb: [],
        tmdb: [],
        tvdb: ['900000278'],
        sportarr: [],
      });
    });

    it('should handle malformed guids', () => {
      const guids = [{ id: 'malformed-id' }, { id: '' }];
      const result = PlexMapper.extractProviderIds(guids);
      expect(result).toEqual({ imdb: [], tmdb: [], tvdb: [], sportarr: [] });
    });
  });

  describe('toMediaItem', () => {
    const basePlexItem: PlexLibraryItem = {
      ratingKey: '12345',
      parentRatingKey: '1234',
      grandparentRatingKey: '123',
      title: 'Test Movie',
      parentTitle: 'Parent Title',
      guid: 'plex://movie/abc',
      parentGuid: 'plex://show/abc',
      grandparentGuid: 'plex://library/abc',
      addedAt: 1609459200, // 2021-01-01 00:00:00
      updatedAt: 1609545600, // 2021-01-02 00:00:00
      Guid: [{ id: 'imdb://tt1234567' }, { id: 'tmdb://12345' }],
      type: 'movie',
      Media: [
        {
          id: 1,
          duration: 7200000, // 2 hours in ms
          bitrate: 5000,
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
        },
      ],
      librarySectionTitle: 'Movies',
      librarySectionID: 1,
      librarySectionKey: '/library/sections/1',
      summary: 'Test summary',
      viewCount: 5,
      skipCount: 0,
      lastViewedAt: 1609632000, // 2021-01-03
      year: 2021,
      duration: 7200000,
      originallyAvailableAt: '2021-01-01',
      rating: 8.5,
      audienceRating: 9.0,
      userRating: 10,
      Genre: [{ id: 1, filter: 'genre/1', tag: 'Action' }],
      Role: [
        {
          id: 1,
          filter: 'role/1',
          tag: 'Actor Name',
          role: 'Hero',
          thumb: '/thumb',
        },
      ],
      leafCount: 10,
      viewedLeafCount: 5,
      index: 1,
      parentIndex: 1,
      Collection: [{ tag: 'My Collection' }],
      Label: [{ tag: 'HD' }],
    };

    it('should convert all basic fields correctly', () => {
      const result = PlexMapper.toMediaItem(basePlexItem);

      expect(result.id).toBe('12345');
      expect(result.parentId).toBe('1234');
      expect(result.grandparentId).toBe('123');
      expect(result.title).toBe('Test Movie');
      expect(result.parentTitle).toBe('Parent Title');
      expect(result.guid).toBe('plex://movie/abc');
      expect(result.type).toBe('movie');
    });

    // #3896: rule runs read episodes from listings, so the Sonarr file match
    // needs the path here.
    it('carries the file path from a library listing', () => {
      const result = PlexMapper.toMediaItem({
        ...basePlexItem,
        Media: [
          {
            ...basePlexItem.Media[0],
            Part: [{ file: '/media/movies/Movie A (2021)/Movie A.mkv' }],
          },
        ] as unknown as PlexLibraryItem['Media'],
      });

      expect(result.path).toBe('/media/movies/Movie A (2021)/Movie A.mkv');
    });

    it('lists every part of a multipart version, never by an address', () => {
      const result = PlexMapper.toMediaItem({
        ...basePlexItem,
        Media: [
          {
            ...basePlexItem.Media[0],
            Part: [
              { id: 1, container: 'mkv', file: '/media/a/part1.mkv', size: 0 },
              { id: 2, container: 'mkv', file: '/media/a/part2.mkv', size: 5 },
              {
                id: 3,
                container: 'mkv',
                file: 'smb://me:secret@nas/a',
                size: 7,
              },
            ],
          },
        ],
      });

      expect(result.mediaSources[0].files).toEqual([
        { path: '/media/a/part1.mkv', sizeBytes: 0 },
        { path: '/media/a/part2.mkv', sizeBytes: 5 },
        { path: undefined, sizeBytes: 7 },
      ]);
    });

    it('should convert timestamps to Date objects', () => {
      const result = PlexMapper.toMediaItem(basePlexItem);

      expect(result.addedAt).toEqual(new Date(1609459200 * 1000));
      expect(result.updatedAt).toEqual(new Date(1609545600 * 1000));
      expect(result.lastViewedAt).toEqual(new Date(1609632000 * 1000));
    });

    it('should extract provider IDs from the top-level guid', () => {
      const result = PlexMapper.toMediaItem({
        ...basePlexItem,
        guid: 'com.plexapp.agents.imdb://tt7654321?lang=en',
        Guid: [],
      });

      expect(result.providerIds.imdb).toEqual(['tt7654321']);
    });

    it('lists the single studio Plex sends', () => {
      expect(
        PlexMapper.toMediaItem({ ...basePlexItem, studio: 'Studio A' }).studios,
      ).toEqual(['Studio A']);
    });

    it('should convert ratings correctly', () => {
      const result = PlexMapper.toMediaItem(basePlexItem);

      expect(result.ratings).toHaveLength(2);
      expect(result.ratings).toContainEqual({
        source: 'critic',
        value: 8.5,
        type: 'critic',
      });
      expect(result.ratings).toContainEqual({
        source: 'audience',
        value: 9.0,
        type: 'audience',
      });
      expect(result.userRating).toBe(10);
    });
  });

  describe('metadataToMediaItem', () => {
    const baseMetadata = {
      ratingKey: '1',
      guid: 'plex://movie/abc',
      type: 'movie',
      title: 'Test Movie',
      addedAt: 1600000000,
      Guid: [],
    } as unknown as PlexMetadata;

    it('carries the library section the item reports', () => {
      const result = PlexMapper.metadataToMediaItem({
        ...baseMetadata,
        librarySectionID: 1,
        librarySectionTitle: 'Movies',
      });

      expect(result.library.id).toBe('1');
      expect(result.library.title).toBe('Movies');
    });

    it('carries the file path, or the folder for a show', () => {
      expect(
        PlexMapper.metadataToMediaItem({
          ...baseMetadata,
          Media: [
            {
              id: 1,
              Part: [{ file: '/media/movies/Movie A (2021)/Movie A.mkv' }],
            },
          ] as unknown as PlexMetadata['Media'],
        }).path,
      ).toBe('/media/movies/Movie A (2021)/Movie A.mkv');
      expect(
        PlexMapper.metadataToMediaItem({
          ...baseMetadata,
          type: 'show',
          Location: [{ path: '/media/series/Show A' }],
        }).path,
      ).toBe('/media/series/Show A');
    });
  });

  // Plex leaves viewCount out for an item nobody played. Read as unknown, the
  // unplayed items sort after the played ones by watch count.
  it.each([
    [undefined, 0],
    [2, 2],
  ])('maps a viewCount of %s to %i plays', (viewCount, plays) => {
    const plex = {
      ratingKey: '1',
      type: 'movie',
      addedAt: 0,
      Guid: [],
      viewCount,
    };

    expect(
      PlexMapper.toMediaItem(plex as unknown as PlexLibraryItem).viewCount,
    ).toBe(plays);
    expect(
      PlexMapper.metadataToMediaItem(plex as unknown as PlexMetadata).viewCount,
    ).toBe(plays);
  });

  // With "Empty trash automatically after every scan" off, Plex keeps a
  // deleted file's item, and marks its show and season deleted too.
  it.each([
    ['listing', 'episode', 1796468657, true],
    ['listing', 'movie', undefined, undefined],
    ['listing', 'season', 1796468657, undefined],
    ['single read', 'movie', 1796468657, true],
    ['single read', 'show', 1796468657, undefined],
  ] as const)(
    'maps a %s %s with deletedAt %s to trashed %s',
    (read, type, deletedAt, trashed) => {
      const plex = { ratingKey: '1', type, deletedAt, addedAt: 0, Guid: [] };
      const item =
        read === 'listing'
          ? PlexMapper.toMediaItem(plex as unknown as PlexLibraryItem)
          : PlexMapper.metadataToMediaItem(plex as unknown as PlexMetadata);

      expect(item.trashed).toBe(trashed);
    },
  );

  describe('toMediaLibrary', () => {
    it('should convert movie library correctly', () => {
      const plexLibrary: PlexLibrary & { type: 'movie' } = {
        type: 'movie',
        key: '1',
        title: 'Movies',
        agent: 'com.plexapp.agents.themoviedb',
      };

      const result = PlexMapper.toMediaLibrary(plexLibrary);

      expect(result.id).toBe('1');
      expect(result.title).toBe('Movies');
      expect(result.type).toBe('movie');
      expect(result.agent).toBe('com.plexapp.agents.themoviedb');
    });
  });

  describe('toMediaUser', () => {
    it('should convert user correctly', () => {
      const plexUser: PlexUserAccount = createPlexUserAccount({
        id: 123,
        key: '/accounts/123',
        name: 'Test User',
        subtitleMode: 1,
        thumb: '/user/thumb',
      });

      const result = PlexMapper.toMediaUser(plexUser);

      expect(result.id).toBe('123');
      expect(result.name).toBe('Test User');
      expect(result.thumb).toBe('/user/thumb');
    });
  });

  describe('toWatchRecord', () => {
    it('should convert watch record correctly', () => {
      const plexSeenBy: PlexSeenBy = createPlexSeenBy({
        ratingKey: '12345',
        title: 'Test Movie',
        thumb: '/thumb',
        originallyAvailableAt: '2021-01-01',
        viewedAt: 1609459200,
        accountID: 123,
        deviceID: 456,
        historyKey: '/history/123',
        key: '/library/metadata/12345',
      });

      const result = PlexMapper.toWatchRecord(plexSeenBy);

      expect(result.userId).toBe('123');
      expect(result.itemId).toBe('12345');
      expect(result.watchedAt).toEqual(new Date(1609459200 * 1000));
      expect(result.progress).toBe(100);
    });
  });

  describe('toMediaCollection', () => {
    it('should convert collection correctly', () => {
      const plexCollection: PlexCollection = createPlexCollection({
        ratingKey: '99999',
        key: '/library/collections/99999',
        guid: 'plex://collection/abc',
        title: 'My Collection',
        subtype: 'movie',
        summary: 'Collection summary',
        index: 1,
        ratingCount: 5,
        thumb: '/collection/thumb',
        addedAt: 1609459200,
        updatedAt: 1609545600,
        childCount: '10',
        maxYear: '2021',
        minYear: '2020',
        smart: false,
      });

      const result = PlexMapper.toMediaCollection(plexCollection);

      expect(result.id).toBe('99999');
      expect(result.title).toBe('My Collection');
      expect(result.summary).toBe('Collection summary');
      expect(result.thumb).toBe('/collection/thumb');
      expect(result.childCount).toBe(10);
      expect(result.addedAt).toEqual(new Date(1609459200 * 1000));
      expect(result.smart).toBe(false);
    });
  });
});
