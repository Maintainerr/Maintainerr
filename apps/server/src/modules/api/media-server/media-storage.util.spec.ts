import type { MediaItem } from '@maintainerr/contracts';
import type { IMediaServerService } from './media-server.interface';
import { getMediaStorageDetails } from './media-storage.util';

const item = (id: string, overrides: Partial<MediaItem> = {}): MediaItem => ({
  id,
  title: id,
  guid: id,
  type: 'movie',
  addedAt: new Date(0),
  providerIds: {},
  library: { id: 'library', title: 'Library' },
  mediaSources: [],
  ...overrides,
});

const episode = (id: string, sizeBytes: number, path = `/tv/${id}.mkv`) =>
  item(id, {
    type: 'episode',
    index: 1,
    mediaSources: [
      { id: `${id}-source`, duration: 0, files: [{ path, sizeBytes }] },
    ],
  });

describe('getMediaStorageDetails', () => {
  const getMetadata = jest.fn();
  const getChildrenMetadata = jest.fn();
  const server = {
    getMetadata,
    getChildrenMetadata,
  } as unknown as IMediaServerService;

  beforeEach(() => {
    getMetadata.mockReset();
    getChildrenMetadata.mockReset();
  });

  it('counts a shared file once and keeps a zero size apart from an unknown one', async () => {
    getMetadata.mockResolvedValue(
      item('movie', {
        mediaSources: [
          {
            id: 'a',
            duration: 0,
            files: [
              { path: '/movies/part1.mkv', sizeBytes: 0 },
              { path: '/movies/part2.mkv', sizeBytes: 100 },
            ],
          },
          {
            id: 'b',
            duration: 0,
            files: [
              { path: '/movies/part2.mkv', sizeBytes: 100 },
              { path: '/movies/other.mkv' },
            ],
          },
        ],
      }),
    );

    const result = await getMediaStorageDetails(server, 'movie');

    expect(result.complete).toBe(false);
    expect(result.sizeBytes).toBe(100);
    expect(result.files.map((file) => file.sizeBytes)).toEqual([
      0,
      100,
      undefined,
    ]);
  });

  it('reads a show season by season, strictly, and tags each file with its season', async () => {
    getMetadata.mockResolvedValue(
      item('show', { type: 'show', path: '/tv/Sample Series' }),
    );
    getChildrenMetadata.mockImplementation((id: string) => {
      if (id === 'show') {
        return Promise.resolve([
          item('specials', { type: 'season', index: 0, title: 'Specials' }),
          item('s1', { type: 'season', index: 1, title: 'Season 1' }),
        ]);
      }
      return Promise.resolve([episode(`${id}e1`, 100)]);
    });

    const result = await getMediaStorageDetails(server, 'show');

    expect(getChildrenMetadata).toHaveBeenCalledWith('show', 'season', true);
    expect(getChildrenMetadata).toHaveBeenCalledWith('s1', 'episode', true);
    expect(result).toMatchObject({
      itemType: 'show',
      complete: true,
      sizeBytes: 200,
      folder: '/tv/Sample Series',
    });
    expect(result.files).toMatchObject([
      { seasonId: 'specials', seasonNumber: 0, episodeNumber: 1 },
      { seasonId: 's1', seasonNumber: 1, episodeNumber: 1 },
    ]);
  });

  it('marks a show incomplete when a season cannot be read, keeping what was read', async () => {
    getMetadata.mockResolvedValue(item('show', { type: 'show' }));
    getChildrenMetadata.mockImplementation((id: string) => {
      if (id === 'show') {
        return Promise.resolve([
          item('s1', { type: 'season' }),
          item('s2', { type: 'season' }),
        ]);
      }
      if (id === 's1') return Promise.resolve([episode('e1', 250)]);
      return Promise.reject(new Error('unavailable'));
    });

    expect(await getMediaStorageDetails(server, 'show')).toMatchObject({
      complete: false,
      sizeBytes: 250,
    });
  });

  it.each([
    ['metadata that does not resolve', undefined],
    ['a movie without media sources', item('movie')],
  ])('reports no size, not 0, for %s', async (_case, metadata) => {
    getMetadata.mockResolvedValue(metadata);

    expect(await getMediaStorageDetails(server, 'movie')).toMatchObject({
      complete: false,
      sizeBytes: null,
    });
  });

  it('reports 0 for a show the server confirms has no seasons', async () => {
    getMetadata.mockResolvedValue(item('show', { type: 'show' }));
    getChildrenMetadata.mockResolvedValue([]);

    expect(await getMediaStorageDetails(server, 'show')).toMatchObject({
      complete: true,
      sizeBytes: 0,
      files: [],
    });
  });
});
