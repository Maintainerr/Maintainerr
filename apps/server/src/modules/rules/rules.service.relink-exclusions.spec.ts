import { MediaItem } from '@maintainerr/contracts';
import { getRepositoryToken } from '@nestjs/typeorm';
import { Mocked } from '@suites/doubles.jest';
import { TestBed } from '@suites/unit';
import { DataSource, FindManyOptions, Repository } from 'typeorm';
import {
  createCollectionMedia,
  createMediaItem,
  createMediaLibrary,
} from '../../../test/utils/data';
import { MediaServerFactory } from '../api/media-server/media-server.factory';
import { IMediaServerService } from '../api/media-server/media-server.interface';
import { CollectionMedia } from '../collections/entities/collection_media.entities';
import { Exclusion } from './entities/exclusion.entities';
import { OrphanedExclusionScan } from './helpers/exclusion-identity.helper';
import { RulesService } from './rules.service';

// #4255: Jellyfin derives an item id from the file path, so an upgrade that
// renames the file lists the excluded movie under a new id. Real SQLite: which
// rows move, and what a failed move leaves, is what the table holds after.
const FOLDER = '/media/movies/Sample Movie (2019)';
const FILE = `${FOLDER}/Sample Movie (2019).mp4`;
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

const NEW = movie('new', `${FOLDER}/b.mp4`, { tvdb: '5' });

describe('RulesService.reconcileExclusionsWithLibrary', () => {
  let dataSource: DataSource;
  let exclusions: Repository<Exclusion>;
  let service: RulesService;
  let collectionMediaRepo: Mocked<Repository<CollectionMedia>>;
  let mediaServer: Mocked<IMediaServerService>;

  beforeEach(async () => {
    dataSource = await new DataSource({
      type: 'better-sqlite3',
      database: ':memory:',
      entities: [Exclusion],
      synchronize: true,
    }).initialize();
    exclusions = dataSource.getRepository(Exclusion);
    const { unit, unitRef } = await TestBed.solitary(RulesService)
      .mock(DataSource)
      .final(dataSource)
      .mock<Repository<Exclusion>>(getRepositoryToken(Exclusion) as string)
      .final(exclusions)
      .compile();
    service = unit;
    collectionMediaRepo = unitRef.get(
      getRepositoryToken(CollectionMedia) as string,
    );
    collectionMediaRepo.find.mockResolvedValue([]);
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

  afterEach(async () => {
    await dataSource.destroy();
  });

  // The row setExclusion writes for a global exclusion. Jellyfin and Emby
  // give an item's folder where Plex names its library.
  const exclude = async (library = 'folder') => {
    mediaServer.getMetadata.mockResolvedValue({
      ...movie('old', FILE, { tmdb: '100', tvdb: '5' }),
      library: { id: library, title: '' },
    });
    mediaServer.getAllIdsForContextAction.mockResolvedValue(['old']);
    await service.setExclusion({ mediaId: 'old' });
  };

  // A movie row as setExclusion leaves it: global, on 'old', unless told.
  const row = (fields: Partial<Exclusion> = {}) =>
    exclusions.save(
      exclusions.create({
        mediaServerId: 'old',
        parent: fields.mediaServerId ?? 'old',
        ruleGroupId: null,
        type: 'movie',
        tmdbId: 100,
        tvdbId: 5,
        path: FILE,
        libraryId: null,
        ...fields,
      }),
    );

  // A run of rule group 10 reads the items its own rows and the global ones
  // name, with every rule group's rows on them.
  const scan = async (listing: MediaItem[], ruleGroupId = 10) => {
    const orphans = new OrphanedExclusionScan(
      await service.getExcludedMovies(ruleGroupId),
    );
    orphans.observe(listing);
    return orphans;
  };

  const reconcile = async (listing: MediaItem[], ruleGroupId = 10) => [
    ...(await service.reconcileExclusionsWithLibrary(
      await scan(listing, ruleGroupId),
      LIBRARY,
    )),
  ];

  const stored = async () =>
    (await exclusions.find({ order: { id: 'ASC' } })).map(
      ({ ruleGroupId, mediaServerId }) => [ruleGroupId, mediaServerId],
    );

  const gone = async () => false;

  it.each([
    {
      name: 'moves the exclusion to the one match, keeping the ids it knew',
      listing: [movie('new', `${FOLDER}/b.mp4`)],
      itemExists: gone,
      after: {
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
      // A server can match a new file to another movie.
      name: 'ignores a movie in the folder whose ids all differ',
      listing: [movie('other', `${FOLDER}/b.mp4`, { tmdb: '200', tvdb: '6' })],
      itemExists: gone,
      held: [],
    },
    {
      // Radarr finds a movie by its TMDB id, whatever the other ids say.
      name: 'holds a movie in the folder that shares an id while another differs',
      listing: [movie('other', `${FOLDER}/b.mp4`, { tmdb: '100', tvdb: '6' })],
      itemExists: gone,
      held: ['other'],
    },
    {
      name: 'leaves the folder alone while the old id is still there',
      listing: [movie('new', `${FOLDER}/b.mp4`)],
      itemExists: gone,
      present: [movie('old', FILE)],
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
  ])('$name', async ({ listing, itemExists, present = [], after, held }) => {
    mediaServer.itemExists.mockImplementation(itemExists);
    mediaServer.getMetadataBatch.mockResolvedValue(present);
    await exclude();

    expect(await reconcile(listing)).toEqual(held);
    expect(await exclusions.find()).toEqual([
      expect.objectContaining(
        after ?? { mediaServerId: 'old', tmdbId: 100, tvdbId: 5, path: FILE },
      ),
    ]);
  });

  // A copy in another library can share the folder (two Plex libraries on one
  // directory), so a row made in another library is that library's to move.
  // The copy can share the file too, so it is held, as the handler holds it.
  // A folder is no library: that row learns its library from a run.
  it.each([
    { made: 'this library', library: LIBRARY, moved: true },
    { made: 'another library', library: 'other', moved: false },
    { made: 'a folder only', library: 'folder', moved: true },
  ])('moves a row made with $made: $moved', async ({ library, moved }) => {
    await exclude(library);

    expect(await reconcile([movie('new', `${FOLDER}/b.mp4`)])).toEqual(
      moved ? [] : ['new'],
    );
    expect(await stored()).toEqual([[null, moved ? 'new' : 'old']]);
  });

  // Group 10's run reads only global rows and its own, so group 11's row on
  // the old id moves with it, in its own scope.
  it('moves every rule group row on the gone id', async () => {
    await row({ ruleGroupId: 10 });
    await row({ ruleGroupId: 11 });

    await reconcile([NEW]);

    expect(await stored()).toEqual([
      [10, 'new'],
      [11, 'new'],
    ]);
  });

  // Group 10's run judges the items its own rows and the global ones name: a
  // global row with no type, from before exclusions stored one, names its
  // item as the collection handler reads it. Group 11's alone does not.
  it.each([
    {
      name: 'holds the match of a movie a global row with no type names',
      untypedGlobal: true,
      held: ['new'],
    },
    {
      name: "leaves a movie only another rule group excludes to that group's run",
      untypedGlobal: false,
      held: [],
    },
  ])('$name', async ({ untypedGlobal, held }) => {
    if (untypedGlobal) {
      await exclusions.save(
        exclusions.create({
          mediaServerId: 'old',
          parent: 'old',
          ruleGroupId: null,
          type: null,
        }),
      );
    }
    await row({ ruleGroupId: 11 });
    const before = await stored();

    expect(await reconcile([NEW])).toEqual(held);
    expect(await stored()).toEqual(before);
  });

  // A rule group row made before the server knew the movie's ids still names
  // the movie: the other rows on its item know them.
  it('moves a row that knows no ids with the rows that do', async () => {
    await row({ ruleGroupId: 10, tmdbId: null, tvdbId: null });
    await row({ ruleGroupId: 11 });

    expect(await reconcile([NEW])).toEqual([]);
    expect(await stored()).toEqual([
      [10, 'new'],
      [11, 'new'],
    ]);
  });

  // Two gone items that name one movie: the first one's rows move, and the
  // item then has an exclusion, so the second one's stay and hold it.
  it('moves the rows of one gone id onto an item, not two', async () => {
    await row();
    await row({ mediaServerId: 'gone', ruleGroupId: 10 });

    expect(await reconcile([NEW])).toEqual(['new']);
    expect(await stored()).toEqual([
      [null, 'new'],
      [10, 'gone'],
    ]);
  });

  // An item is global or scoped, never both, and a row made on it may be the
  // right one: nothing moves onto it, and nothing on it is touched.
  it('holds an item something is already excluded on', async () => {
    await row();
    await row({ mediaServerId: 'new', ruleGroupId: 10 });

    expect(await reconcile([NEW])).toEqual(['new']);
    expect(await stored()).toEqual([
      [null, 'old'],
      [10, 'new'],
    ]);
  });

  // One item is not two movies. NEW reports only the TVDB id both rows share;
  // the item that reports TMDB 100 is the one movie only one row names.
  it.each([
    {
      name: 'a row on the gone id',
      rows: [{ ruleGroupId: 10 }, { ruleGroupId: 11, tmdbId: 200 }],
      item: movie('new', `${FOLDER}/b.mp4`, { tmdb: '100', tvdb: '5' }),
    },
    {
      name: "another rule group's gone row",
      rows: [
        { ruleGroupId: 10 },
        {
          ruleGroupId: 11,
          mediaServerId: 'other',
          tmdbId: 200,
          path: `${FOLDER}/other.mp4`,
        },
      ],
    },
    {
      name: 'a row waiting on an id a collection lists',
      rows: [
        {},
        { mediaServerId: 'listed', tmdbId: 200, path: `${FOLDER}/l.mp4` },
      ],
    },
    {
      name: 'another row the run would move',
      rows: [{}, { mediaServerId: 'gone', tmdbId: 200 }],
    },
    {
      // NEW may be the movie the first row names: the second row's TVDB id
      // is not its to judge by, as the third row names it with another movie.
      name: 'a third row on the gone id',
      rows: [
        { ruleGroupId: 10, tmdbId: 200, tvdbId: null },
        { ruleGroupId: 11, tmdbId: null, tvdbId: 6 },
        { ruleGroupId: 12, tmdbId: 300, tvdbId: 6 },
      ],
      item: movie('new', `${FOLDER}/b.mp4`, { tvdb: '7' }),
    },
  ])(
    'holds the item when $name names another movie',
    async ({ rows, item = NEW }) => {
      collectionMediaRepo.find.mockResolvedValue([
        createCollectionMedia('movie', { mediaServerId: 'listed' }),
      ]);
      for (const fields of rows) {
        await row(fields);
      }
      const before = await stored();

      expect(await reconcile([item])).toEqual(['new']);
      expect(await stored()).toEqual(before);
    },
  );

  // A member that still lists the gone id is protected only by the row on it.
  // Maintenance prunes the member; the next run moves the row.
  it('holds the match while a collection still lists the gone id', async () => {
    await exclude();
    collectionMediaRepo.find.mockResolvedValue([
      createCollectionMedia('movie', { mediaServerId: 'old' }),
    ]);

    expect(await reconcile([movie('new', `${FOLDER}/b.mp4`)])).toEqual(['new']);
    expect(await stored()).toEqual([[null, 'old']]);
  });

  // The user can remove a row while the run moves it: then none moves, and
  // the next run reads what is left.
  it('moves the rows of a gone id together or not at all', async () => {
    await row({ ruleGroupId: 10 });
    await row({ ruleGroupId: 11 });
    const orphans = await scan([NEW]);
    const find = exclusions.find.bind(exclusions);
    jest
      .spyOn(exclusions, 'find')
      .mockImplementationOnce(async (options: FindManyOptions<Exclusion>) => {
        const read = await find(options);
        await exclusions.delete({ ruleGroupId: 11 });
        return read;
      });

    expect([
      ...(await service.reconcileExclusionsWithLibrary(orphans, LIBRARY)),
    ]).toEqual(['new']);
    expect(await stored()).toEqual([[10, 'old']]);
  });

  // Group 11's row names the TVDB id another item in the folder carries, so
  // group 10's run judges the movie on both rows: it holds both items, and
  // nothing moves on group 10's word.
  it("moves no row on another rule group's word", async () => {
    await row({ ruleGroupId: 10, tvdbId: null });
    await row({ ruleGroupId: 11, tmdbId: null });

    expect(
      await reconcile([
        movie('one', `${FOLDER}/a.mp4`),
        movie('two', `${FOLDER}/b.mp4`, { tmdb: '200', tvdb: '5' }),
      ]),
    ).toEqual(['one', 'two']);
    expect(await stored()).toEqual([
      [10, 'old'],
      [11, 'old'],
    ]);
  });

  // Without group 10's TMDB id, group 11's row may be the item with another
  // TMDB id too.
  it('moves no row on the word of a row removed during the run', async () => {
    const removed = await row({ ruleGroupId: 10, tvdbId: null });
    await row({ ruleGroupId: 11, tmdbId: null });
    const orphans = await scan([
      movie('one', `${FOLDER}/a.mp4`, { tmdb: '100', tvdb: '5' }),
      movie('two', `${FOLDER}/b.mp4`, { tmdb: '200' }),
    ]);
    await exclusions.delete(removed.id);

    expect([
      ...(await service.reconcileExclusionsWithLibrary(orphans, LIBRARY)),
    ]).toEqual(['one']);
    expect(await stored()).toEqual([[11, 'old']]);
  });

  it.each([
    { name: 'without them', server: {} },
    { name: 'as another movie', server: { tmdb: '200', tvdb: '6' } },
  ])(
    'keeps the ids an exclusion knew when the item is excluded again $name',
    async ({ server }) => {
      await exclude();
      mediaServer.getMetadata.mockResolvedValue(movie('old', FILE, server));

      const result = await service.setExclusion({ mediaId: 'old' });

      expect(result.code).toBe(1);
      expect(await exclusions.find()).toEqual([
        expect.objectContaining({ tmdbId: 100, tvdbId: 5 }),
      ]);
    },
  );

  it('keeps what every rule group row knew when the item is excluded globally without its ids', async () => {
    await row({ ruleGroupId: 10, tmdbId: null, tvdbId: null });
    await row({ ruleGroupId: 11, libraryId: LIBRARY });
    mediaServer.getMetadata.mockResolvedValue(movie('old', FILE, {}));
    mediaServer.getAllIdsForContextAction.mockResolvedValue(['old']);

    await service.setExclusion({ mediaId: 'old' });

    expect(await exclusions.find()).toEqual([
      expect.objectContaining({
        ruleGroupId: null,
        tmdbId: 100,
        tvdbId: 5,
        libraryId: LIBRARY,
      }),
    ]);
  });

  // A global row records one movie. Rows that name two, or a row made while
  // the server named the item as another movie, would leave it knowing the
  // wrong one, and the item unprotected under a new id.
  it.each([
    {
      name: 'its rule group rows name different movies',
      rows: [{ tmdbId: null, tvdbId: 6 }, {}],
      server: {},
    },
    {
      name: 'the server names it as another movie now',
      rows: [{ tmdbId: 200, tvdbId: null }],
      server: { tmdb: '100' },
    },
  ])(
    'refuses to exclude a movie globally when $name',
    async ({ rows, server }) => {
      for (const [index, fields] of rows.entries()) {
        await row({ ruleGroupId: 10 + index, ...fields });
      }
      const before = await exclusions.find({ order: { id: 'ASC' } });
      mediaServer.getMetadata.mockResolvedValue(movie('old', FILE, server));
      mediaServer.getAllIdsForContextAction.mockResolvedValue(['old']);

      const result = await service.setExclusion({ mediaId: 'old' });

      expect(result.code).toBe(0);
      expect(await exclusions.find({ order: { id: 'ASC' } })).toEqual(before);
    },
  );

  // Only a movie is found again, so a show's ids decide nothing.
  it('excludes a show globally whatever its rule group rows know', async () => {
    await row({ ruleGroupId: 10, type: 'show', tmdbId: 200, tvdbId: null });
    mediaServer.getMetadata.mockResolvedValue({
      ...movie('old', FILE),
      type: 'show',
    });
    mediaServer.getAllIdsForContextAction.mockResolvedValue(['old']);

    const result = await service.setExclusion({ mediaId: 'old' });

    expect(result.code).toBe(1);
    expect(await stored()).toEqual([[null, 'old']]);
  });

  // A row stores only the ids its own item reported. What another row on the
  // item knows judges the movie but is not stored, so once that row is gone a
  // later listing of the item still corrects the row.
  it.each([
    { name: 'it is made beside another row', step: 'made' },
    { name: 'another row is made beside it', step: 'made beside' },
    { name: 'a run lists both', step: 'listed' },
    { name: 'both move', step: 'moved' },
  ])('a row keeps only its own ids when $name', async ({ step }) => {
    const made = async (
      ruleGroupId: number,
      ids: { tmdb?: string; tvdb?: string },
    ) => {
      mediaServer.getMetadata.mockResolvedValue(movie('old', FILE, ids));
      mediaServer.getAllIdsForContextAction.mockResolvedValue(['old']);
      await service.setExclusion({ mediaId: 'old', ruleGroupId });
    };
    if (step === 'made') {
      await row({ ruleGroupId: 10, tmdbId: 200, tvdbId: null });
      await made(11, { tvdb: '5' });
    } else if (step === 'made beside') {
      await row({ ruleGroupId: 11, tmdbId: null });
      await made(10, { tmdb: '200' });
    } else {
      await row({ ruleGroupId: 11, tmdbId: null });
      await row({ ruleGroupId: 10, tmdbId: 200, tvdbId: null });
      await reconcile([step === 'listed' ? movie('old', FILE, {}) : NEW]);
    }
    const [{ mediaServerId, path }] = await exclusions.find({
      where: { ruleGroupId: 11 },
    });
    await exclusions.delete({ ruleGroupId: 10 });

    await reconcile(
      [movie(mediaServerId, path, { tmdb: '100', tvdb: '5' })],
      11,
    );

    expect(await exclusions.find()).toEqual([
      expect.objectContaining({ ruleGroupId: 11, tmdbId: 100, tvdbId: 5 }),
    ]);
  });

  // The server can list the item as another movie for a while: its ids would
  // let a later item that is that other movie pass for this one.
  it('adds no ids from a listing that names another movie', async () => {
    await row({ tvdbId: null });

    await reconcile([movie('old', FILE, { tmdb: '200', tvdb: '6' })]);

    expect(await exclusions.find()).toEqual([
      expect.objectContaining({ tmdbId: 100, tvdbId: null }),
    ]);
  });

  it('records the ids and library of a row the run lists', async () => {
    await row({ tmdbId: null, tvdbId: null, path: null });

    await reconcile([movie('old', `${FOLDER}/a.mp4`)]);

    expect(await exclusions.find()).toEqual([
      expect.objectContaining({
        tmdbId: 100,
        tvdbId: null,
        path: `${FOLDER}/a.mp4`,
        libraryId: LIBRARY,
      }),
    ]);
  });
});
