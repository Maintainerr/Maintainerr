import { MediaItem } from '@maintainerr/contracts';
import { getRepositoryToken } from '@nestjs/typeorm';
import { Mocked } from '@suites/doubles.jest';
import { TestBed } from '@suites/unit';
import { Repository } from 'typeorm';
import { createMediaItem, createMediaLibrary } from '../../../test/utils/data';
import { MediaServerFactory } from '../api/media-server/media-server.factory';
import { IMediaServerService } from '../api/media-server/media-server.interface';
import { Exclusion } from './entities/exclusion.entities';
import { OrphanedExclusionScan } from './helpers/exclusion-identity.helper';
import { RulesService } from './rules.service';

// #4255: Jellyfin derives an item id from the file path, so an upgrade that
// renames the file lists the excluded movie under a new id.
const FOLDER = '/media/movies/Sample Movie (2019)';
const LIBRARY = 'library-1';

const movie = (
  id: string,
  path: string,
  ids: { tmdb?: string; tvdb?: string } = { tmdb: '100' },
): MediaItem =>
  createMediaItem({
    id,
    type: 'movie',
    path,
    providerIds: {
      tmdb: ids.tmdb ? [ids.tmdb] : [],
      tvdb: ids.tvdb ? [ids.tvdb] : [],
    },
  });

describe('RulesService.reconcileExclusionsWithLibrary', () => {
  let service: RulesService;
  let exclusionRepo: Mocked<Repository<Exclusion>>;
  let mediaServer: Mocked<IMediaServerService>;

  beforeEach(async () => {
    const { unit, unitRef } = await TestBed.solitary(RulesService).compile();
    service = unit;
    exclusionRepo = unitRef.get(getRepositoryToken(Exclusion) as string);
    exclusionRepo.find.mockResolvedValue([]);
    mediaServer = {
      getMetadata: jest.fn(),
      getAllIdsForContextAction: jest.fn(),
      getMetadataBatch: jest.fn().mockResolvedValue([]),
      itemExists: jest.fn().mockResolvedValue(false),
      getLibraries: jest
        .fn()
        .mockResolvedValue([
          createMediaLibrary({ id: LIBRARY }),
          createMediaLibrary({ id: 'other' }),
        ]),
    } as unknown as Mocked<IMediaServerService>;
    unitRef.get(MediaServerFactory).getService.mockResolvedValue(mediaServer);
  });

  // The row setExclusion writes for a global exclusion, read back as stored.
  // Jellyfin and Emby give an item's folder where Plex names its library.
  const exclude = async (library = 'folder'): Promise<Exclusion> => {
    mediaServer.getMetadata.mockResolvedValue({
      ...movie('old', `${FOLDER}/Sample Movie (2019).mp4`, {
        tmdb: '100',
        tvdb: '5',
      }),
      library: { id: library, title: '' },
    });
    mediaServer.getAllIdsForContextAction.mockResolvedValue(['old']);
    await service.setExclusion({ mediaId: 'old' });
    const [rows] = exclusionRepo.save.mock.calls[0] as unknown as [
      Partial<Exclusion>[],
    ];
    exclusionRepo.save.mockClear();
    return Object.assign(new Exclusion(), rows[0], { id: 7 });
  };

  const reconcile = async (exclusions: Exclusion[], listing: MediaItem[]) => {
    const scan = new OrphanedExclusionScan(exclusions, LIBRARY);
    scan.observe(listing);
    return [...(await service.reconcileExclusionsWithLibrary(scan, LIBRARY))];
  };

  const gone = async () => false;

  it.each([
    {
      name: 'moves the exclusion to the one match, keeping the ids it knew',
      listing: [movie('new', `${FOLDER}/b.mp4`)],
      itemExists: gone,
      update: {
        mediaServerId: 'new',
        parent: 'new',
        tmdbId: 100,
        tvdbId: 5,
        path: `${FOLDER}/b.mp4`,
        libraryId: LIBRARY,
      },
      held: [],
    },
    {
      name: 'ignores the same movie in another folder',
      listing: [movie('copy', '/media/movies-4k/Sample Movie (2019)/a.mkv')],
      itemExists: gone,
      held: [],
    },
    {
      // A server can match a new file to another movie, which may still share
      // one of the excluded movie's ids.
      name: 'ignores a movie in the folder that contradicts an id',
      listing: [movie('other', `${FOLDER}/b.mp4`, { tmdb: '200', tvdb: '5' })],
      itemExists: gone,
      held: [],
    },
    {
      name: 'holds every match when there are several',
      listing: [movie('a', `${FOLDER}/a.mp4`), movie('b', `${FOLDER}/b.mp4`)],
      itemExists: gone,
      held: ['a', 'b'],
    },
    {
      name: 'holds the match when the old id cannot be read',
      listing: [movie('new', `${FOLDER}/b.mp4`)],
      itemExists: async (): Promise<boolean> => {
        throw new Error('timeout');
      },
      held: ['new'],
    },
    {
      name: 'holds an item in the folder the server has not identified yet',
      listing: [movie('new', `${FOLDER}/b.mp4`, {})],
      itemExists: gone,
      held: ['new'],
    },
  ])('$name', async ({ listing, itemExists, update, held }) => {
    mediaServer.itemExists.mockImplementation(itemExists);
    const exclusion = await exclude();

    expect(await reconcile([exclusion], listing)).toEqual(held);
    expect(exclusionRepo.update.mock.calls).toEqual(
      update ? [[7, update]] : [],
    );
  });

  // A copy in another library can share the folder (two Plex libraries on one
  // directory), so a row made in another library is that library's to move.
  // A folder is no library: that row learns its library from a run.
  it.each([
    { made: 'this library', library: LIBRARY, moved: true },
    { made: 'another library', library: 'other', moved: false },
    { made: 'a folder only', library: 'folder', moved: true },
  ])('moves a row made with $made: $moved', async ({ library, moved }) => {
    const exclusion = await exclude(library);

    await reconcile([exclusion], [movie('new', `${FOLDER}/b.mp4`)]);

    expect(exclusionRepo.update).toHaveBeenCalledTimes(moved ? 1 : 0);
  });

  it('moves the rows two rule groups each keep for the movie', async () => {
    const scoped = async (id: number, ruleGroupId: number) =>
      Object.assign(await exclude(), { id, ruleGroupId });
    const [inA, inB] = [await scoped(1, 10), await scoped(2, 11)];
    const replacement = movie('new', `${FOLDER}/b.mp4`);

    await reconcile([inA], [replacement]);
    // Group B's run finds group A's row on the new id already.
    exclusionRepo.find.mockResolvedValue([
      Object.assign(new Exclusion(), { ...inA, mediaServerId: 'new' }),
    ]);
    await reconcile([inB], [replacement]);

    expect(exclusionRepo.update.mock.calls.map(([id]) => id)).toEqual([1, 2]);
  });

  it('records the ids and library of a row the run lists', async () => {
    const exclusion = Object.assign(new Exclusion(), {
      id: 7,
      mediaServerId: 'old',
      type: 'movie',
      tmdbId: null,
      tvdbId: null,
      path: null,
      libraryId: null,
    });

    await reconcile(
      [exclusion],
      [movie('old', `${FOLDER}/a.mp4`, { tmdb: '100' })],
    );

    expect(exclusionRepo.update).toHaveBeenCalledWith(7, {
      tmdbId: 100,
      tvdbId: null,
      path: `${FOLDER}/a.mp4`,
      libraryId: LIBRARY,
    });
  });
});
