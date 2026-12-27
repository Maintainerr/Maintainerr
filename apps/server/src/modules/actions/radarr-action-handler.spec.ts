import { Mocked } from '@suites/doubles.jest';
import { TestBed } from '@suites/unit';
import {
  createCollection,
  createCollectionMedia,
  createMediaItem,
  createRadarrMovie,
} from '../../../test/utils/data';
import {
  mockRadarrApi,
  validateNoRadarrActionsTaken,
} from '../../../test/utils/servarr-mock';
import { MediaServerFactory } from '../api/media-server/media-server.factory';
import { IMediaServerService } from '../api/media-server/media-server.interface';
import { DownloadClientApiService } from '../api/download-client-api/download-client-api.service';
import { ServarrService } from '../api/servarr-api/servarr.service';
import { ServarrAction } from '../collections/interfaces/collection.interface';
import { MaintainerrLogger } from '../logging/logs.service';
import { MetadataService } from '../metadata/metadata.service';
import { SettingsDataService } from '../settings/settings-data.service';
import { LeftoverFolderCleanupService } from './leftover-folder-cleanup.service';
import { RadarrActionHandler } from './radarr-action-handler';
describe('RadarrActionHandler', () => {
  let radarrActionHandler: RadarrActionHandler;
  let mediaServerFactory: Mocked<MediaServerFactory>;
  let mediaServer: Mocked<IMediaServerService>;
  let servarrService: Mocked<ServarrService>;
  let metadataService: Mocked<MetadataService>;
  let settings: Mocked<SettingsDataService>;
  let downloadClient: Mocked<DownloadClientApiService>;
  let folderCleanup: Mocked<LeftoverFolderCleanupService>;
  let logger: Mocked<MaintainerrLogger>;

  beforeEach(async () => {
    const { unit, unitRef } =
      await TestBed.solitary(RadarrActionHandler).compile();

    radarrActionHandler = unit;
    mediaServerFactory = unitRef.get(MediaServerFactory);
    servarrService = unitRef.get(ServarrService);
    metadataService = unitRef.get(MetadataService);
    settings = unitRef.get(SettingsDataService);
    downloadClient = unitRef.get(DownloadClientApiService);
    folderCleanup = unitRef.get(LeftoverFolderCleanupService);
    logger = unitRef.get(MaintainerrLogger);

    metadataService.resolveLookupCandidatesForService.mockImplementation(
      async (mediaServerId, service, fallbackIds) => {
        const tmdbId =
          typeof fallbackIds?.tmdb === 'number' ? fallbackIds.tmdb : undefined;

        return tmdbId ? [{ providerKey: 'tmdb', id: tmdbId }] : [];
      },
    );

    // Setup mock for MediaServerFactory
    mediaServer = {
      getMetadata: jest.fn(),
      deleteFromDisk: jest.fn(),
      getLibraries: jest.fn(),
    } as unknown as Mocked<IMediaServerService>;
    mediaServerFactory.getService.mockResolvedValue(mediaServer);
  });

  it('should do nothing when tmdbid failed lookup', async () => {
    const collection = createCollection({
      arrAction: ServarrAction.DELETE,
      radarrSettingsId: 1,
      type: 'movie',
    });
    const collectionMedia = createCollectionMedia(collection, {
      tmdbId: undefined,
    });

    metadataService.resolveLookupCandidatesForService.mockResolvedValue([]);

    const mockedRadarrApi = mockRadarrApi(servarrService, logger);

    await radarrActionHandler.handleAction(collection, collectionMedia);

    expect(
      metadataService.resolveLookupCandidatesForService,
    ).toHaveBeenCalled();
    validateNoRadarrActionsTaken(mockedRadarrApi);
  });

  it('goes by the movie that was checked', async () => {
    const collection = createCollection({
      arrAction: ServarrAction.DELETE,
      radarrSettingsId: 1,
      type: 'movie',
    });
    const media = createCollectionMedia(collection, { tmdbId: 1 });
    const item = createMediaItem({ type: 'movie' });
    const radarr = mockRadarrApi(servarrService, logger);
    jest
      .spyOn(radarr, 'getMovieByTmdbId')
      .mockImplementation(async (id) => createRadarrMovie({ id }));
    metadataService.resolveLookupCandidatesForService.mockImplementation(
      async (source) => [{ providerKey: 'tmdb', id: source === item ? 2 : 1 }],
    );

    const both = { item, show: item };
    await radarrActionHandler.handleAction(collection, media, undefined, both);

    expect(jest.mocked(radarr.deleteMovie).mock.lastCall?.[0]).toBe(2);
  });

  it('should do nothing when movie cannot be found and action is UNMONITOR', async () => {
    const collection = createCollection({
      arrAction: ServarrAction.UNMONITOR,
      radarrSettingsId: 1,
      type: 'movie',
    });
    const collectionMedia = createCollectionMedia(collection, {
      tmdbId: 1,
    });

    const mockedRadarrApi = mockRadarrApi(servarrService, logger);
    jest.spyOn(mockedRadarrApi, 'getMovieByTmdbId').mockResolvedValue(null);

    await radarrActionHandler.handleAction(collection, collectionMedia);

    expect(mockedRadarrApi.getMovieByTmdbId).toHaveBeenCalled();
    expect(mediaServer.deleteFromDisk).not.toHaveBeenCalled();
    validateNoRadarrActionsTaken(mockedRadarrApi);
  });

  it('should not delete from disk when movie cannot be found and action is CHANGE_QUALITY_PROFILE', async () => {
    const collection = createCollection({
      arrAction: ServarrAction.CHANGE_QUALITY_PROFILE,
      radarrSettingsId: 1,
      radarrQualityProfileId: 3,
      type: 'movie',
    });
    const collectionMedia = createCollectionMedia(collection, {
      tmdbId: 1,
    });

    const mockedRadarrApi = mockRadarrApi(servarrService, logger);
    jest.spyOn(mockedRadarrApi, 'getMovieByTmdbId').mockResolvedValue(null);

    const result = await radarrActionHandler.handleAction(
      collection,
      collectionMedia,
    );

    expect(result).toBe(false);
    expect(mockedRadarrApi.getMovieByTmdbId).toHaveBeenCalled();
    expect(mediaServer.deleteFromDisk).not.toHaveBeenCalled();
    validateNoRadarrActionsTaken(mockedRadarrApi);
  });

  it('should fail closed without deleting when the Radarr lookup is transient (undefined) and action is DELETE', async () => {
    const collection = createCollection({
      arrAction: ServarrAction.DELETE,
      radarrSettingsId: 1,
      type: 'movie',
    });
    const collectionMedia = createCollectionMedia(collection, {
      tmdbId: 1,
    });

    const mockedRadarrApi = mockRadarrApi(servarrService, logger);
    // undefined = transient lookup failure (vs. null = confirmed not tracked).
    jest
      .spyOn(mockedRadarrApi, 'getMovieByTmdbId')
      .mockResolvedValue(undefined);

    const result = await radarrActionHandler.handleAction(
      collection,
      collectionMedia,
    );

    expect(result).toBe(false);
    expect(mediaServer.deleteFromDisk).not.toHaveBeenCalled();
    validateNoRadarrActionsTaken(mockedRadarrApi);
  });

  it('should remove via media server when the movie is confirmed not tracked (null) and action is DELETE', async () => {
    const collection = createCollection({
      arrAction: ServarrAction.DELETE,
      radarrSettingsId: 1,
      type: 'movie',
    });
    const collectionMedia = createCollectionMedia(collection, {
      tmdbId: 1,
    });

    const mockedRadarrApi = mockRadarrApi(servarrService, logger);
    // null = Radarr confirmed the movie isn't tracked, so fall back to the
    // media-server delete (the guard above must not swallow this path).
    jest.spyOn(mockedRadarrApi, 'getMovieByTmdbId').mockResolvedValue(null);

    const result = await radarrActionHandler.handleAction(
      collection,
      collectionMedia,
    );

    expect(result).toBe(true);
    expect(mediaServer.deleteFromDisk).toHaveBeenCalledWith(
      collectionMedia.mediaServerId,
    );
    validateNoRadarrActionsTaken(mockedRadarrApi);
  });

  it.each([
    { action: ServarrAction.DELETE, title: 'DELETE' },
    {
      action: ServarrAction.UNMONITOR_DELETE_EXISTING,
      title: 'UNMONITOR_DELETE_EXISTING',
    },
  ])(
    'should delete movie when action is $title',
    async ({ action }: { action: ServarrAction }) => {
      const collection = createCollection({
        arrAction: action,
        radarrSettingsId: 1,
        type: 'movie',
      });
      const collectionMedia = createCollectionMedia(collection, {
        tmdbId: 1,
      });

      const mockedRadarrApi = mockRadarrApi(servarrService, logger);
      jest
        .spyOn(mockedRadarrApi, 'getMovieByTmdbId')
        .mockResolvedValue(createRadarrMovie({ id: 5 }));

      await radarrActionHandler.handleAction(collection, collectionMedia);

      expect(mockedRadarrApi.deleteMovie).toHaveBeenCalledWith(
        5,
        true,
        collection.listExclusions,
      );
      expect(mockedRadarrApi.updateMovie).not.toHaveBeenCalled();
    },
  );

  describe('leftover-folder cleanup', () => {
    const arrangeCleanup = (movie: ReturnType<typeof createRadarrMovie>) => {
      const mockedRadarrApi = mockRadarrApi(servarrService, logger);
      jest.spyOn(mockedRadarrApi, 'getMovieByTmdbId').mockResolvedValue(movie);
      jest
        .spyOn(mockedRadarrApi, 'getRootFolders')
        .mockResolvedValue([{ path: '/data/movies' }] as never);
      jest
        .spyOn(mockedRadarrApi, 'getMovieFiles')
        .mockResolvedValue([
          { path: '/data/movies/Sample Movie (2024)/Sample Movie.mkv' },
        ] as never);
      jest
        .spyOn(mockedRadarrApi, 'getMovies')
        .mockResolvedValue([
          movie,
          { id: 9, path: '/data/movies/Other Movie (2020)' },
        ] as never);
      return mockedRadarrApi;
    };

    it('cleans the movie folder after UNMONITOR_DELETE_ALL, which deletes the files one by one', async () => {
      const collection = createCollection({
        arrAction: ServarrAction.UNMONITOR_DELETE_ALL,
        radarrSettingsId: 1,
        type: 'movie',
        cleanupLeftoverFolders: true,
      });
      const collectionMedia = createCollectionMedia(collection, { tmdbId: 1 });
      arrangeCleanup(
        createRadarrMovie({ id: 5, path: '/data/movies/Sample Movie (2024)' }),
      );

      await radarrActionHandler.handleAction(collection, collectionMedia);

      expect(folderCleanup.cleanupAfterDelete).toHaveBeenCalledWith({
        folderPath: '/data/movies/Sample Movie (2024)',
        rootFolderPaths: ['/data/movies'],
        deletedFilePaths: ['/data/movies/Sample Movie (2024)/Sample Movie.mkv'],
        otherItemPaths: ['/data/movies/Other Movie (2020)'],
        scope: 'movie',
        label: expect.any(String),
      });
    });

    // A failed listing is not "no other movies": fencing on an empty list drops
    // the guard that keeps the cleanup off another tracked item's folder.
    it('skips the cleanup when the movie listing failed', async () => {
      const collection = createCollection({
        arrAction: ServarrAction.UNMONITOR_DELETE_ALL,
        radarrSettingsId: 1,
        type: 'movie',
        cleanupLeftoverFolders: true,
      });
      const collectionMedia = createCollectionMedia(collection, { tmdbId: 1 });
      const mockedRadarrApi = arrangeCleanup(
        createRadarrMovie({ id: 5, path: '/data/movies/Sample Movie (2024)' }),
      );
      jest
        .spyOn(mockedRadarrApi, 'getMovies')
        .mockResolvedValue(undefined as never);

      await radarrActionHandler.handleAction(collection, collectionMedia);

      expect(folderCleanup.cleanupAfterDelete).not.toHaveBeenCalled();
    });

    it('does not clean after a DELETE: Radarr removes the movie folder itself', async () => {
      const collection = createCollection({
        arrAction: ServarrAction.DELETE,
        radarrSettingsId: 1,
        type: 'movie',
        cleanupLeftoverFolders: true,
      });
      const collectionMedia = createCollectionMedia(collection, { tmdbId: 1 });
      arrangeCleanup(
        createRadarrMovie({ id: 5, path: '/data/movies/Sample Movie (2024)' }),
      );

      await radarrActionHandler.handleAction(collection, collectionMedia);

      expect(folderCleanup.cleanupAfterDelete).not.toHaveBeenCalled();
    });

    it('reads no cleanup inputs when the collection has not opted in', async () => {
      const collection = createCollection({
        arrAction: ServarrAction.UNMONITOR_DELETE_ALL,
        radarrSettingsId: 1,
        type: 'movie',
        cleanupLeftoverFolders: false,
      });
      const collectionMedia = createCollectionMedia(collection, { tmdbId: 1 });
      const api = arrangeCleanup(
        createRadarrMovie({ id: 5, path: '/data/movies/Sample Movie (2024)' }),
      );

      await radarrActionHandler.handleAction(collection, collectionMedia);

      expect(api.getRootFolders).not.toHaveBeenCalled();
      expect(api.getMovies).not.toHaveBeenCalled();
      expect(folderCleanup.cleanupAfterDelete).not.toHaveBeenCalled();
    });
  });

  it.each([{ listExclusions: true }, { listExclusions: false }])(
    'should unmonitor movie when action is UNMONITOR',
    async ({ listExclusions }) => {
      const collection = createCollection({
        arrAction: ServarrAction.UNMONITOR,
        radarrSettingsId: 1,
        type: 'movie',
        listExclusions,
      });
      const collectionMedia = createCollectionMedia(collection, {
        tmdbId: 1,
      });

      const mockedRadarrApi = mockRadarrApi(servarrService, logger);
      jest
        .spyOn(mockedRadarrApi, 'getMovieByTmdbId')
        .mockResolvedValue(createRadarrMovie({ id: 5 }));

      await radarrActionHandler.handleAction(collection, collectionMedia);

      expect(mockedRadarrApi.updateMovie).toHaveBeenCalledWith(5, {
        monitored: false,
        addImportExclusion: listExclusions,
      });
      expect(mockedRadarrApi.deleteMovie).not.toHaveBeenCalled();
    },
  );

  it('caches the matched movie TMDB id on the row for the request removal', async () => {
    const collection = createCollection({
      arrAction: ServarrAction.UNMONITOR,
      radarrSettingsId: 1,
      type: 'movie',
    });
    const collectionMedia = createCollectionMedia(collection, {
      tmdbId: undefined,
    });
    metadataService.resolveLookupCandidatesForService.mockResolvedValue([
      { providerKey: 'tmdb', id: 771 },
    ]);
    const mockedRadarrApi = mockRadarrApi(servarrService, logger);
    jest
      .spyOn(mockedRadarrApi, 'getMovieByTmdbId')
      .mockResolvedValue(createRadarrMovie({ id: 5, tmdbId: 771 }));

    await radarrActionHandler.handleAction(collection, collectionMedia);

    expect(collectionMedia.tmdbId).toBe(771);
  });

  it.each([{ listExclusions: true }, { listExclusions: false }])(
    'should unmonitor and delete movie when action is UNMONITOR_DELETE_ALL',
    async ({ listExclusions }) => {
      const collection = createCollection({
        arrAction: ServarrAction.UNMONITOR_DELETE_ALL,
        radarrSettingsId: 1,
        type: 'movie',
        listExclusions,
      });
      const collectionMedia = createCollectionMedia(collection, {
        tmdbId: 1,
      });

      const mockedRadarrApi = mockRadarrApi(servarrService, logger);
      jest
        .spyOn(mockedRadarrApi, 'getMovieByTmdbId')
        .mockResolvedValue(createRadarrMovie({ id: 5 }));

      await radarrActionHandler.handleAction(collection, collectionMedia);

      expect(mockedRadarrApi.updateMovie).toHaveBeenCalledWith(5, {
        deleteFiles: true,
        monitored: false,
        addImportExclusion: listExclusions,
      });
      expect(mockedRadarrApi.deleteMovie).not.toHaveBeenCalled();
    },
  );

  it('should change quality profile and trigger search when action is CHANGE_QUALITY_PROFILE', async () => {
    const targetProfileId = 3;
    const collection = createCollection({
      arrAction: ServarrAction.CHANGE_QUALITY_PROFILE,
      radarrSettingsId: 1,
      radarrQualityProfileId: targetProfileId,
      type: 'movie',
    });
    const collectionMedia = createCollectionMedia(collection, {
      tmdbId: 1,
    });

    const mockedRadarrApi = mockRadarrApi(servarrService, logger);
    const existingMovie = createRadarrMovie({ id: 5, qualityProfileId: 1 });
    jest
      .spyOn(mockedRadarrApi, 'getMovieByTmdbId')
      .mockResolvedValue(existingMovie);
    jest.spyOn(mockedRadarrApi, 'searchMovie').mockResolvedValue();

    await radarrActionHandler.handleAction(collection, collectionMedia);

    expect(mockedRadarrApi.updateMovie).toHaveBeenCalledWith(5, {
      qualityProfileId: targetProfileId,
    });
    expect(mockedRadarrApi.searchMovie).toHaveBeenCalledWith(5);
    expect(mockedRadarrApi.deleteMovie).not.toHaveBeenCalled();
  });

  it('should skip update and search when movie already has the target quality profile', async () => {
    const targetProfileId = 3;
    const collection = createCollection({
      arrAction: ServarrAction.CHANGE_QUALITY_PROFILE,
      radarrSettingsId: 1,
      radarrQualityProfileId: targetProfileId,
      type: 'movie',
    });
    const collectionMedia = createCollectionMedia(collection, {
      tmdbId: 1,
    });

    const mockedRadarrApi = mockRadarrApi(servarrService, logger);
    jest
      .spyOn(mockedRadarrApi, 'getMovieByTmdbId')
      .mockResolvedValue(
        createRadarrMovie({ id: 5, qualityProfileId: targetProfileId }),
      );
    jest.spyOn(mockedRadarrApi, 'searchMovie').mockResolvedValue();

    const result = await radarrActionHandler.handleAction(
      collection,
      collectionMedia,
    );

    expect(result).toBe(true);
    expect(mockedRadarrApi.updateMovie).not.toHaveBeenCalled();
    expect(mockedRadarrApi.searchMovie).not.toHaveBeenCalled();
    expect(mockedRadarrApi.deleteMovie).not.toHaveBeenCalled();
  });

  it('should log warning when quality profile ID not configured', async () => {
    const collection = createCollection({
      arrAction: ServarrAction.CHANGE_QUALITY_PROFILE,
      radarrSettingsId: 1,
      radarrQualityProfileId: undefined,
      type: 'movie',
    });
    const collectionMedia = createCollectionMedia(collection, {
      tmdbId: 1,
    });

    const mockedRadarrApi = mockRadarrApi(servarrService, logger);
    jest
      .spyOn(mockedRadarrApi, 'getMovieByTmdbId')
      .mockResolvedValue(createRadarrMovie({ id: 5 }));

    await radarrActionHandler.handleAction(collection, collectionMedia);

    expect(logger.warn).toHaveBeenCalledWith(
      expect.stringContaining('No target quality profile configured'),
    );
    validateNoRadarrActionsTaken(mockedRadarrApi);
  });

  describe('download client cleanup', () => {
    it('removes the movie downloads after a successful delete when a download client is configured', async () => {
      settings.downloadClientConfigured.mockReturnValue(true);

      const collection = createCollection({
        arrAction: ServarrAction.DELETE,
        radarrSettingsId: 1,
        type: 'movie',
      });
      const collectionMedia = createCollectionMedia(collection, { tmdbId: 1 });

      const mockedRadarrApi = mockRadarrApi(servarrService, logger);
      jest
        .spyOn(mockedRadarrApi, 'getMovieByTmdbId')
        .mockResolvedValue(createRadarrMovie({ id: 5 }));
      jest
        .spyOn(mockedRadarrApi, 'getDownloadIdsForMovie')
        .mockResolvedValue(['hash-1', 'hash-2']);

      await radarrActionHandler.handleAction(collection, collectionMedia);

      expect(mockedRadarrApi.getDownloadIdsForMovie).toHaveBeenCalledWith(5);
      expect(downloadClient.removeDownloads).toHaveBeenCalledWith([
        'hash-1',
        'hash-2',
      ]);
    });

    it('does not remove downloads for a non-file-deleting action (UNMONITOR)', async () => {
      settings.downloadClientConfigured.mockReturnValue(true);

      const collection = createCollection({
        arrAction: ServarrAction.UNMONITOR,
        radarrSettingsId: 1,
        type: 'movie',
      });
      const collectionMedia = createCollectionMedia(collection, { tmdbId: 1 });

      const mockedRadarrApi = mockRadarrApi(servarrService, logger);
      jest
        .spyOn(mockedRadarrApi, 'getMovieByTmdbId')
        .mockResolvedValue(createRadarrMovie({ id: 5 }));
      const downloadIdsSpy = jest.spyOn(
        mockedRadarrApi,
        'getDownloadIdsForMovie',
      );

      await radarrActionHandler.handleAction(collection, collectionMedia);

      expect(downloadIdsSpy).not.toHaveBeenCalled();
      expect(downloadClient.removeDownloads).not.toHaveBeenCalled();
    });
  });

  describe('additional Radarr instances', () => {
    const arrangeInstances = () => {
      const primary = mockRadarrApi(servarrService, logger);
      const second = mockRadarrApi(servarrService, logger);
      const third = mockRadarrApi(servarrService, logger);
      const clients = { 1: primary, 2: second, 3: third };
      servarrService.getRadarrApiClient.mockImplementation(async (id) => {
        const client = clients[id as keyof typeof clients];
        if (!client) {
          throw new Error('Radarr setting not found');
        }
        return client;
      });
      return { primary, second, third };
    };

    const createMirroringCollection = (
      properties: Parameters<typeof createCollection>[0] = {},
    ) =>
      createCollection({
        arrAction: ServarrAction.DELETE,
        radarrSettingsId: 1,
        type: 'movie',
        listExclusions: true,
        additionalArrSettingsIds: [1, 2, 3],
        ...properties,
      });

    it('deletes the movie from every additional instance by its TMDB ID, with the primary delete arguments', async () => {
      const collection = createMirroringCollection();
      const collectionMedia = createCollectionMedia(collection, { tmdbId: 77 });
      const { primary, second, third } = arrangeInstances();
      jest
        .spyOn(primary, 'getMovieByTmdbId')
        .mockResolvedValue(createRadarrMovie({ id: 5, tmdbId: 77 }));
      jest
        .spyOn(second, 'getMovieByTmdbId')
        .mockResolvedValue(createRadarrMovie({ id: 40, tmdbId: 77 }));
      jest
        .spyOn(third, 'getMovieByTmdbId')
        .mockResolvedValue(createRadarrMovie({ id: 41, tmdbId: 77 }));

      const result = await radarrActionHandler.handleAction(
        collection,
        collectionMedia,
      );

      expect(result).toBe(true);
      expect(primary.deleteMovie).toHaveBeenCalledTimes(1);
      expect(primary.deleteMovie).toHaveBeenCalledWith(5, true, true);
      expect(second.getMovieByTmdbId).toHaveBeenCalledWith(77);
      expect(second.deleteMovie).toHaveBeenCalledWith(40, true, true);
      expect(third.deleteMovie).toHaveBeenCalledWith(41, true, true);
    });

    it('also deletes from the additional instances when the primary does not track the movie', async () => {
      const collection = createMirroringCollection();
      const collectionMedia = createCollectionMedia(collection, { tmdbId: 77 });
      const { primary, second } = arrangeInstances();
      jest.spyOn(primary, 'getMovieByTmdbId').mockResolvedValue(null);
      jest
        .spyOn(second, 'getMovieByTmdbId')
        .mockResolvedValue(createRadarrMovie({ id: 40, tmdbId: 77 }));

      const result = await radarrActionHandler.handleAction(
        collection,
        collectionMedia,
      );

      expect(result).toBe(true);
      expect(mediaServer.deleteFromDisk).toHaveBeenCalled();
      expect(second.deleteMovie).toHaveBeenCalledWith(40, true, true);
    });

    // A show-typed collection in a movie library still reaches this handler,
    // and its ids were saved for Sonarr: Sonarr server 2 is not Radarr server 2.
    it('does not repeat the delete with ids saved for Sonarr', async () => {
      const collection = createMirroringCollection({
        type: 'show',
        sonarrSettingsId: 1,
        additionalArrSettingsIds: [2],
      });
      const collectionMedia = createCollectionMedia(collection, { tmdbId: 77 });
      const { primary, second } = arrangeInstances();
      jest
        .spyOn(primary, 'getMovieByTmdbId')
        .mockResolvedValue(createRadarrMovie({ id: 5, tmdbId: 77 }));
      jest
        .spyOn(second, 'getMovieByTmdbId')
        .mockResolvedValue(createRadarrMovie({ id: 40, tmdbId: 77 }));

      await radarrActionHandler.handleAction(collection, collectionMedia);

      expect(primary.deleteMovie).toHaveBeenCalledWith(5, true, true);
      expect(second.deleteMovie).not.toHaveBeenCalled();
    });

    it('keeps the primary delete when an additional instance lacks the movie or fails', async () => {
      const collection = createMirroringCollection({
        additionalArrSettingsIds: [2, 4, 3],
      });
      const collectionMedia = createCollectionMedia(collection, { tmdbId: 77 });
      const { primary, second, third } = arrangeInstances();
      jest
        .spyOn(primary, 'getMovieByTmdbId')
        .mockResolvedValue(createRadarrMovie({ id: 5, tmdbId: 77 }));
      // 2 does not track it, 4 no longer exists, 3 still gets its delete.
      jest.spyOn(second, 'getMovieByTmdbId').mockResolvedValue(null);
      jest
        .spyOn(third, 'getMovieByTmdbId')
        .mockResolvedValue(createRadarrMovie({ id: 41, tmdbId: 77 }));

      const result = await radarrActionHandler.handleAction(
        collection,
        collectionMedia,
      );

      expect(result).toBe(true);
      expect(primary.deleteMovie).toHaveBeenCalledWith(5, true, true);
      expect(second.deleteMovie).not.toHaveBeenCalled();
      expect(third.deleteMovie).toHaveBeenCalledWith(41, true, true);
    });

    it('does not repeat an action other than a delete', async () => {
      const collection = createMirroringCollection({
        arrAction: ServarrAction.UNMONITOR_DELETE_EXISTING,
      });
      const collectionMedia = createCollectionMedia(collection, { tmdbId: 77 });
      const { primary, second } = arrangeInstances();
      jest
        .spyOn(primary, 'getMovieByTmdbId')
        .mockResolvedValue(createRadarrMovie({ id: 5, tmdbId: 77 }));

      await radarrActionHandler.handleAction(collection, collectionMedia);

      expect(primary.deleteMovie).toHaveBeenCalledWith(5, true, true);
      expect(second.getMovieByTmdbId).not.toHaveBeenCalled();
    });
  });
});
