import { summarizeMediaStorage, type MediaItem } from '@maintainerr/contracts';
import type { IMediaServerService } from './media-server.interface';
import { getMediaStorageSummary } from './media-storage.util';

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

describe('summarizeMediaStorage', () => {
  it('counts a shared file once and keeps a zero size apart from an unknown one', () => {
    const movie = item('movie', {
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
    });

    expect(summarizeMediaStorage([movie])).toEqual({
      complete: false,
      sizeBytes: 100,
      fileCount: 3,
    });
  });

  it('counts a file holding two episodes once', () => {
    const shared = '/tv/Show/S01E01-E02.mkv';

    expect(
      summarizeMediaStorage([
        episode('e1', 500, shared),
        episode('e2', 500, shared),
      ]),
    ).toEqual({ complete: true, sizeBytes: 500, fileCount: 1 });
  });

  // Jellyfin and Emby list a split movie's first part only, with its size.
  it('reads a split movie as at least its listed part', () => {
    const movie = item('movie', {
      mediaSources: [
        {
          id: 'a',
          duration: 0,
          partCount: 2,
          files: [{ path: '/movies/Movie - part1.mp4', sizeBytes: 100 }],
        },
      ],
    });

    expect(summarizeMediaStorage([movie])).toEqual({
      complete: false,
      sizeBytes: 100,
      fileCount: 2,
    });
  });
});

describe('getMediaStorageSummary', () => {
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

  it('reads a show season by season, strictly', async () => {
    getMetadata.mockResolvedValue(item('show', { type: 'show' }));
    getChildrenMetadata.mockImplementation((id: string) => {
      if (id === 'show') {
        return Promise.resolve([
          item('specials', { type: 'season', index: 0 }),
          item('s1', { type: 'season', index: 1 }),
        ]);
      }
      return Promise.resolve([episode(`${id}e1`, 100)]);
    });

    const result = await getMediaStorageSummary(server, 'show');

    expect(getChildrenMetadata).toHaveBeenCalledWith('show', 'season', true);
    expect(getChildrenMetadata).toHaveBeenCalledWith('s1', 'episode', true);
    expect(result).toEqual({ complete: true, sizeBytes: 200, fileCount: 2 });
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

    expect(await getMediaStorageSummary(server, 'show')).toEqual({
      complete: false,
      sizeBytes: 250,
      fileCount: 1,
    });
  });

  it.each([
    ['metadata that does not resolve', undefined],
    ['a movie without media sources', item('movie')],
  ])('reports no size, not 0, for %s', async (_case, metadata) => {
    getMetadata.mockResolvedValue(metadata);

    expect(await getMediaStorageSummary(server, 'movie')).toMatchObject({
      complete: false,
      sizeBytes: null,
    });
  });

  it('reports 0 for a show the server confirms has no seasons', async () => {
    getMetadata.mockResolvedValue(item('show', { type: 'show' }));
    getChildrenMetadata.mockResolvedValue([]);

    expect(await getMediaStorageSummary(server, 'show')).toEqual({
      complete: true,
      sizeBytes: 0,
      fileCount: 0,
    });
  });
});
