import { MediaItem, MediaItemType } from '@maintainerr/contracts';
import { Mocked, TestBed } from '@suites/unit';
import {
  createCollection,
  createCollectionMedia,
  createCollectionMediaWithMetadata,
  createMediaItem,
  createMediaLibraries,
} from '../../../test/utils/data';
import { RadarrActionHandler } from '../actions/radarr-action-handler';
import { SonarrActionHandler } from '../actions/sonarr-action-handler';
import { SportarrActionHandler } from '../actions/sportarr-action-handler';
import { MediaServerFactory } from '../api/media-server/media-server.factory';
import { IMediaServerService } from '../api/media-server/media-server.interface';
import { OmbiApiService } from '../api/ombi-api/ombi-api.service';
import { SeerrApiService } from '../api/seerr-api/seerr-api.service';
import { MaintainerrLogger } from '../logging/logs.service';
import { MetadataService } from '../metadata/metadata.service';
import { SettingsDataService } from '../settings/settings-data.service';
import { CollectionHandler } from './collection-handler';
import { CollectionsService } from './collections.service';
import { ServarrAction } from './interfaces/collection.interface';
import { RecentlyHandledMediaService } from './recently-handled-media.service';

describe('CollectionHandler', () => {
  let collectionHandler: CollectionHandler;
  let mediaServerFactory: Mocked<MediaServerFactory>;
  let mediaServer: Mocked<IMediaServerService>;
  let collectionsService: Mocked<CollectionsService>;
  let radarrActionHandler: Mocked<RadarrActionHandler>;
  let sonarrActionHandler: Mocked<SonarrActionHandler>;
  let sportarrActionHandler: Mocked<SportarrActionHandler>;
  let seerrApi: Mocked<SeerrApiService>;
  let ombiApi: Mocked<OmbiApiService>;
  let settings: Mocked<SettingsDataService>;
  let metadataService: Mocked<MetadataService>;
  let recentlyHandledMedia: Mocked<RecentlyHandledMediaService>;
  let logger: Mocked<MaintainerrLogger>;

  beforeEach(async () => {
    const { unit, unitRef } =
      await TestBed.solitary(CollectionHandler).compile();

    collectionHandler = unit;
    mediaServerFactory = unitRef.get(MediaServerFactory);
    collectionsService = unitRef.get(CollectionsService);
    radarrActionHandler = unitRef.get(RadarrActionHandler);
    sonarrActionHandler = unitRef.get(SonarrActionHandler);
    sportarrActionHandler = unitRef.get(SportarrActionHandler);
    seerrApi = unitRef.get(SeerrApiService);
    ombiApi = unitRef.get(OmbiApiService);
    settings = unitRef.get(SettingsDataService);
    metadataService = unitRef.get(MetadataService);
    recentlyHandledMedia = unitRef.get(RecentlyHandledMediaService);
    logger = unitRef.get(MaintainerrLogger);

    metadataService.resolveIdsForService.mockResolvedValue(undefined);
    // The sibling-prune cascade returns the collection ids it pruned; default
    // to none so the disk-freeing tests don't iterate `undefined`.
    collectionsService.removeMediaFromOtherCollections.mockResolvedValue([]);
    // Default the Seerr removals to a confirmed removal; the unreachable tests
    // override with undefined.
    seerrApi.removeSeasonRequest.mockResolvedValue(true);
    seerrApi.removeMediaByTmdbId.mockResolvedValue(true);

    // Setup media server mock. `itemExists` defaults to true (item present) so
    // the action-failure tests exercise the retryable path; the gone-item test
    // overrides it to false.
    mediaServer = {
      getMetadata: jest.fn(),
      deleteFromDisk: jest.fn(),
      getLibraries: jest.fn(),
      itemExists: jest.fn().mockResolvedValue(true),
      scanFolder: jest.fn(),
    } as unknown as Mocked<IMediaServerService>;
    mediaServerFactory.getService.mockResolvedValue(mediaServer);
    mockMediaServerMetadata(createMediaItem({ type: 'show' }));
  });

  // Helper to setup media server mock for each test
  const mockMediaServerMetadata = (mediaData: MediaItem) => {
    mediaServer.getMetadata.mockImplementation(async (id) => ({
      ...mediaData,
      id,
    }));
  };

  it('should do nothing if action is DO_NOTHING', async () => {
    const collection = createCollection({
      arrAction: ServarrAction.DO_NOTHING,
      type: 'movie',
    });
    const collectionMedia = createCollectionMedia(collection);

    mediaServer.getLibraries.mockResolvedValue(
      createMediaLibraries({
        id: collection.libraryId.toString(),
      }),
    );

    await expect(
      collectionHandler.handleMedia(collection, collectionMedia),
    ).resolves.toBe('failed');

    expect(collectionsService.removeFromCollection).not.toHaveBeenCalled();
  });

  it('should delete from disk', async () => {
    const collection = createCollection({
      arrAction: ServarrAction.DELETE,
      type: 'show',
    });
    const collectionMedia = createCollectionMedia(collection);

    mediaServer.getLibraries.mockResolvedValue(
      createMediaLibraries({
        id: collection.libraryId.toString(),
      }),
    );

    await expect(
      collectionHandler.handleMedia(collection, collectionMedia),
    ).resolves.toBe('handled');

    expect(collectionsService.removeFromCollection).toHaveBeenCalledTimes(1);
    expect(mediaServer.deleteFromDisk).toHaveBeenCalled();
  });

  it('prunes the item from sibling collections after a file-removal action', async () => {
    const collection = createCollection({
      arrAction: ServarrAction.DELETE,
      type: 'show',
    });
    const collectionMedia = createCollectionMedia(collection);

    mediaServer.getLibraries.mockResolvedValue(
      createMediaLibraries({
        id: collection.libraryId.toString(),
      }),
    );
    // Two sibling collections still listed the now-deleted item.
    collectionsService.removeMediaFromOtherCollections.mockResolvedValue([
      42, 43,
    ]);

    await collectionHandler.handleMedia(collection, collectionMedia);

    expect(
      collectionsService.removeMediaFromOtherCollections,
    ).toHaveBeenCalledWith(
      collectionMedia.mediaServerId,
      collection.id,
      undefined,
    );
    // The dead-link cleanup must run after the item left its own collection,
    // so the sibling removal sees the up-to-date membership.
    expect(
      collectionsService.removeFromCollection.mock.invocationCallOrder[0],
    ).toBeLessThan(
      collectionsService.removeMediaFromOtherCollections.mock
        .invocationCallOrder[0],
    );
    // Each pruned sibling is marked handled so the executor's next pass does
    // not immediately re-add the item and recreate the stale membership.
    expect(recentlyHandledMedia.markHandled).toHaveBeenCalledWith(
      42,
      collectionMedia.mediaServerId,
    );
    expect(recentlyHandledMedia.markHandled).toHaveBeenCalledWith(
      43,
      collectionMedia.mediaServerId,
    );
  });

  it('does not prune sibling collections for unmonitor-only actions (file stays)', async () => {
    const collection = createCollection({
      arrAction: ServarrAction.UNMONITOR,
      sonarrSettingsId: 1,
      type: 'show',
    });
    const collectionMedia = createCollectionMedia(collection);

    mediaServer.getLibraries.mockResolvedValue(
      createMediaLibraries({
        id: collection.libraryId.toString(),
        type: 'show',
      }),
    );
    sonarrActionHandler.handleAction.mockResolvedValue(true);

    await collectionHandler.handleMedia(collection, collectionMedia);

    expect(
      collectionsService.removeMediaFromOtherCollections,
    ).not.toHaveBeenCalled();
  });

  it('records a rule-removal marker when handling an item in an automatic collection', async () => {
    // UNMONITOR leaves the file (and the media-server item) in place, so if the
    // BoxSet removal silently no-ops the item lingers there. The marker is what
    // lets the next run self-heal it instead of re-adopting it as manual (#3298,
    // extended to the handler path).
    const collection = createCollection({
      arrAction: ServarrAction.UNMONITOR,
      sonarrSettingsId: 1,
      type: 'show',
      manualCollection: false,
    });
    const collectionMedia = createCollectionMedia(collection);

    mediaServer.getLibraries.mockResolvedValue(
      createMediaLibraries({
        id: collection.libraryId.toString(),
        type: 'show',
      }),
    );
    sonarrActionHandler.handleAction.mockResolvedValue(true);

    await collectionHandler.handleMedia(collection, collectionMedia);

    expect(collectionsService.markRuleRemoved).toHaveBeenCalledWith(
      collection.id,
      [collectionMedia.mediaServerId],
    );
  });

  it('does not record a rule-removal marker for a manual collection (no rule to reclaim it)', async () => {
    const collection = createCollection({
      arrAction: ServarrAction.UNMONITOR,
      sonarrSettingsId: 1,
      type: 'show',
      manualCollection: true,
    });
    const collectionMedia = createCollectionMedia(collection);

    mediaServer.getLibraries.mockResolvedValue(
      createMediaLibraries({
        id: collection.libraryId.toString(),
        type: 'show',
      }),
    );
    sonarrActionHandler.handleAction.mockResolvedValue(true);

    await collectionHandler.handleMedia(collection, collectionMedia);

    expect(collectionsService.markRuleRemoved).not.toHaveBeenCalled();
  });

  it('should call Radarr action handler', async () => {
    const collection = createCollection({
      arrAction: ServarrAction.DELETE,
      radarrSettingsId: 1,
      type: 'movie',
    });
    const collectionMedia = createCollectionMedia(collection);

    mediaServer.getLibraries.mockResolvedValue(
      createMediaLibraries({
        id: collection.libraryId.toString(),
        type: 'movie',
      }),
    );

    radarrActionHandler.handleAction.mockResolvedValue(true);

    await expect(
      collectionHandler.handleMedia(collection, collectionMedia),
    ).resolves.toBe('handled');

    expect(collectionsService.removeFromCollection).toHaveBeenCalledTimes(1);
    expect(radarrActionHandler.handleAction).toHaveBeenCalled();
    expect(
      radarrActionHandler.handleAction.mock.invocationCallOrder[0],
    ).toBeLessThan(
      collectionsService.removeFromCollection.mock.invocationCallOrder[0],
    );
  });

  // What is read once the first item was compared can be another answer again.
  const answerUntilChecked = (...items: MediaItem[]) => {
    let compared = false;
    mediaServer.getMetadata.mockImplementation(async (id, options) => {
      if (compared) return createMediaItem({ id, path: '/media/another/one' });
      compared = !!options?.fresh && id === items[0].id;
      return items.find((item) => item.id === id);
    });
  };

  it.each([
    [
      '/media/movies/Movie A (2021)/Movie A (2021).mkv',
      '/media/movies/Movie A (2021)',
    ],
    [
      'C:\\Media\\Movie A (2021)\\Movie A (2021).mkv',
      'C:\\Media\\Movie A (2021)',
    ],
  ])(
    'asks the media server to rescan the movie folder after an *arr delete (%s)',
    async (path, folder) => {
      const collection = createCollection({
        arrAction: ServarrAction.DELETE,
        radarrSettingsId: 1,
        type: 'movie',
      });
      const collectionMedia = createCollectionMedia(collection);

      mediaServer.getLibraries.mockResolvedValue(
        createMediaLibraries({
          id: collection.libraryId.toString(),
          type: 'movie',
        }),
      );
      const id = collectionMedia.mediaServerId;
      answerUntilChecked(createMediaItem({ id, type: 'movie', path }));
      radarrActionHandler.handleAction.mockResolvedValue(true);

      await collectionHandler.handleMedia(collection, collectionMedia);

      expect(mediaServer.scanFolder).toHaveBeenCalledWith(
        collection.libraryId.toString(),
        folder,
      );
      expect(
        radarrActionHandler.handleAction.mock.invocationCallOrder[0],
      ).toBeLessThan(mediaServer.scanFolder.mock.invocationCallOrder[0]);
    },
  );

  it('rescans the show folder for a season the server reports no path for', async () => {
    const collection = createCollection({
      arrAction: ServarrAction.UNMONITOR_DELETE_EXISTING,
      sonarrSettingsId: 1,
      type: 'season',
    });
    const collectionMedia = createCollectionMedia(collection);

    mediaServer.getLibraries.mockResolvedValue(
      createMediaLibraries({
        id: collection.libraryId.toString(),
        type: 'show',
      }),
    );
    const season = createMediaItem({
      id: collectionMedia.mediaServerId,
      type: 'season',
      parentId: 'show-1',
    });
    const show = createMediaItem({
      id: 'show-1',
      type: 'show',
      path: '/media/series/Show A',
    });
    answerUntilChecked(season, show);
    sonarrActionHandler.handleAction.mockResolvedValue(true);

    await collectionHandler.handleMedia(collection, collectionMedia);

    expect(mediaServer.scanFolder).toHaveBeenCalledWith(
      collection.libraryId.toString(),
      '/media/series/Show A',
    );
  });

  it('keeps the action handled when the rescan request fails', async () => {
    const collection = createCollection({
      arrAction: ServarrAction.DELETE,
      radarrSettingsId: 1,
      type: 'movie',
    });
    const collectionMedia = createCollectionMedia(collection);

    mediaServer.getLibraries.mockResolvedValue(
      createMediaLibraries({
        id: collection.libraryId.toString(),
        type: 'movie',
      }),
    );
    mockMediaServerMetadata(
      createMediaItem({
        type: 'movie',
        path: '/media/movies/Movie A (2021)/Movie A (2021).mkv',
      }),
    );
    mediaServer.scanFolder.mockRejectedValue(new Error('offline'));
    radarrActionHandler.handleAction.mockResolvedValue(true);

    await expect(
      collectionHandler.handleMedia(collection, collectionMedia),
    ).resolves.toBe('handled');
    expect(logger.warn).toHaveBeenCalled();
  });

  it('should not remove media from collection when Radarr action fails', async () => {
    const collection = createCollection({
      arrAction: ServarrAction.DELETE,
      radarrSettingsId: 1,
      type: 'movie',
    });
    const collectionMedia = createCollectionMedia(collection);

    mediaServer.getLibraries.mockResolvedValue(
      createMediaLibraries({
        id: collection.libraryId.toString(),
        type: 'movie',
      }),
    );
    radarrActionHandler.handleAction.mockResolvedValue(false);

    await expect(
      collectionHandler.handleMedia(collection, collectionMedia),
    ).resolves.toBe('failed');

    expect(collectionsService.removeFromCollection).not.toHaveBeenCalled();
    expect(
      collectionsService.CollectionLogRecordForChild,
    ).not.toHaveBeenCalled();
    expect(collectionsService.saveCollection).not.toHaveBeenCalled();
  });

  it('prunes the item from all collections when it no longer exists on the media server', async () => {
    const collection = createCollection({
      arrAction: ServarrAction.DELETE,
      sonarrSettingsId: 1,
      type: 'show',
    });
    const collectionMedia = createCollectionMedia(collection);

    mediaServer.getLibraries.mockResolvedValue(
      createMediaLibraries({
        id: collection.libraryId.toString(),
        type: 'show',
      }),
    );
    // The action can't run because the item is already gone from the server.
    sonarrActionHandler.handleAction.mockResolvedValue(false);
    mediaServer.itemExists.mockResolvedValue(false);
    collectionsService.removeMediaFromOtherCollections.mockResolvedValue([42]);

    await expect(
      collectionHandler.handleMedia(collection, collectionMedia),
    ).resolves.toBe('removed-missing');

    // Removed from its own collection and cascaded to any sibling still listing
    // it, with each marked handled so it isn't immediately re-added.
    expect(collectionsService.removeFromCollection).toHaveBeenCalledWith(
      collection.id,
      [{ mediaServerId: collectionMedia.mediaServerId }],
      'all',
      undefined,
    );
    expect(
      collectionsService.removeMediaFromOtherCollections,
    ).toHaveBeenCalledWith(
      collectionMedia.mediaServerId,
      collection.id,
      undefined,
    );
    expect(recentlyHandledMedia.markHandled).toHaveBeenCalledWith(
      42,
      collectionMedia.mediaServerId,
    );
    expect(recentlyHandledMedia.markHandled).toHaveBeenCalledWith(
      collection.id,
      collectionMedia.mediaServerId,
    );
    // Not a real handle: no byte accounting / handle log record.
    expect(
      collectionsService.CollectionLogRecordForChild,
    ).not.toHaveBeenCalled();
    expect(collectionsService.saveCollection).not.toHaveBeenCalled();
  });

  it('keeps the item when the existence check is inconclusive (throws)', async () => {
    const collection = createCollection({
      arrAction: ServarrAction.DELETE,
      sonarrSettingsId: 1,
      type: 'show',
    });
    const collectionMedia = createCollectionMedia(collection);

    mediaServer.getLibraries.mockResolvedValue(
      createMediaLibraries({
        id: collection.libraryId.toString(),
        type: 'show',
      }),
    );
    sonarrActionHandler.handleAction.mockResolvedValue(false);
    // A transient failure (network/5xx) must never be read as "gone".
    mediaServer.itemExists.mockRejectedValue(new Error('media server down'));

    await expect(
      collectionHandler.handleMedia(collection, collectionMedia),
    ).resolves.toBe('failed');

    expect(collectionsService.removeFromCollection).not.toHaveBeenCalled();
    expect(
      collectionsService.removeMediaFromOtherCollections,
    ).not.toHaveBeenCalled();
  });

  it.each<[string, MediaItemType, Partial<MediaItem>, string[]]>([
    ['a show', 'show', { parentId: 'library' }, []],
    ['a season and its show', 'season', { parentId: 'show' }, ['forget show']],
    [
      'an episode and its show',
      'episode',
      { parentId: 'season', grandparentId: 'show' },
      ['forget show'],
    ],
  ])(
    'reads %s anew in a sports collection, and in no other',
    async (_, type, parents, forgottenAfterwards) => {
      const sports = createCollection({ type, sportarrSettingsId: 1 });
      const member = createCollectionMedia(sports, { mediaServerId: 'member' });
      const steps: string[] = [];
      mediaServer.resetMetadataCache = jest.fn((id) => {
        steps.push(`forget ${id}`);
      });
      mediaServer.getMetadataBatch = jest.fn().mockImplementation(async () => {
        steps.push('read');
        return [createMediaItem({ id: 'member', type, ...parents })];
      });

      await collectionHandler.forgetFormerMatches(
        { ...sports, sonarrSettingsId: 1 },
        [member],
      );
      expect(steps).toEqual([]);

      await collectionHandler.forgetFormerMatches(sports, [member]);
      expect(steps).toEqual(['forget member', 'read', ...forgottenAfterwards]);
    },
  );

  // A show is matched, or an episode numbered or moved, anew while the former
  // answer is cached: on a mix of both an action could reach another file.
  const show = createMediaItem({ id: 'show', type: 'show' });
  const rematched = { ...show, providerIds: { tvdb: ['another'] } };
  const stranger = { ...show, id: 'another' };
  const episode = createMediaItem({
    id: 'episode',
    type: 'episode',
    parentId: 'season',
    grandparentId: 'show',
  });
  const season: MediaItem = { ...episode, id: 'season', type: 'season' };
  const renumbered = { ...episode, index: -1 };
  const reseasoned = { ...episode, parentIndex: -1 };
  const moved = { ...episode, grandparentId: 'another' };
  const movie = createMediaItem({ id: 'movie', type: 'movie' });
  const otherMovie = { ...movie, providerIds: { tmdb: ['another'] } };
  type Arr = 'radarr' | 'sonarr' | 'sportarr' | 'none';
  type Answers = [item?: MediaItem, parent?: MediaItem];
  const pair: Answers = [episode, show];
  const unnamed: Answers = [{ ...episode, grandparentId: undefined }, season];
  it.each<[string, Arr, Answers, Answers, unknown?]>([
    // The last column is what the action goes by; without it the item waits.
    ['unchanged', 'sonarr', pair, pair, pair],
    ['unchanged', 'sportarr', pair, pair, pair],
    ['a season', 'sonarr', [season, show], [season, show], [season, show]],
    ['a show', 'sportarr', [show], [show], [show, show]],
    ['show unnamed', 'sonarr', unnamed, unnamed, [unnamed[0], unnamed[0]]],
    ['gone', 'sonarr', pair, [], 'nothing'],
    ['gone', 'sportarr', [show], [], []],
    ['gone', 'sonarr', [show], [], [show, show]],
    ['a movie', 'radarr', [movie], [movie], [movie, movie]],
    ['gone', 'radarr', [movie], [], [movie, movie]],
    ['rematched', 'radarr', [movie], [otherMovie]],
    ['excluded', 'radarr', [movie], [movie]],
    ['excluded and gone', 'radarr', [movie], []],
    ['excluded and gone', 'sonarr', [show], []],
    ['excluded, gone and never read', 'radarr', [movie], []],
    ['gone, its show excluded', 'sonarr', pair, []],
    ['unreadable', 'sportarr', [show], []],
    ['excluded', 'sonarr', pair, pair],
    ['rematched, no library listed', 'none', [show], [rematched]],
    ['show rematched', 'sonarr', pair, [episode, rematched]],
    ['show rematched', 'sportarr', pair, [episode, rematched]],
    ['renumbered', 'sonarr', pair, [renumbered, show]],
    ['another season', 'sonarr', pair, [reseasoned, show]],
    ['moved', 'sonarr', pair, [moved, show]],
    ['show unreadable', 'sonarr', [episode], [episode]],
    ['show unreadable', 'sportarr', [episode], [episode]],
    ['show unnamed', 'sportarr', unnamed, unnamed],
    ['another show', 'sportarr', [episode, stranger], [episode, stranger]],
  ])(
    'checks an item with the media server before its action: %s (%s)',
    // Jest hands a `done` over for a fifth parameter without a default.
    async (what, arr, cached, now, goesBy = undefined) => {
      const { id, type } = cached[0]!;
      const collection = createCollection({
        arrAction: ServarrAction.DELETE,
        type,
        forceSeerr: true,
        ...(arr !== 'none' && { [`${arr}SettingsId`]: 1 }),
      });
      const library = {
        id: `${collection.libraryId}`,
        type: type === 'movie' ? ('movie' as const) : ('show' as const),
      };
      mediaServer.getLibraries.mockResolvedValue(
        what.includes('no library') ? [] : createMediaLibraries(library),
      );
      settings.seerrConfigured.mockReturnValue(true);
      const ids = { type: 'tv' as const, tmdb: 7 };
      metadataService.resolveIdsForService.mockResolvedValue(ids);
      mediaServer.itemExists.mockResolvedValue(!what.includes('gone'));
      let compared = false;
      mediaServer.getMetadata.mockImplementation(async (asked, options) => {
        const answers = what.includes('never read') ? [] : cached;
        const answer = (options?.fresh ? now : answers)[asked === id ? 0 : 1];
        // What is read once it was compared can be another answer again.
        if (compared) return { ...show, index: -7 };
        compared = !!options?.fresh && asked === id;
        return answer;
      });
      const action = jest.fn().mockResolvedValue(true);
      radarrActionHandler.handleAction.mockImplementation(action);
      sonarrActionHandler.handleAction.mockImplementation(action);
      sportarrActionHandler.handleAction.mockImplementation(action);
      mediaServer.deleteFromDisk.mockImplementation(action);

      const outcome = await collectionHandler.handleMedia(
        collection,
        createCollectionMedia(collection, { mediaServerId: id }),
        undefined,
        (item) =>
          what.includes('its show excluded')
            ? item.grandparentId === show.id
            : what.includes('excluded') && item.id === id,
      );

      const acts = goesBy && goesBy !== 'nothing';
      const waits = goesBy ? 'removed-missing' : 'failed';
      expect(outcome).toBe(acts ? 'handled' : waits);
      expect(action).toHaveBeenCalledTimes(acts ? 1 : 0);
      const [item, itsShow] = Array.isArray(goesBy) ? goesBy : [];
      expect(action.mock.lastCall?.at(-1)).toEqual(
        Array.isArray(goesBy) ? { item, show: itsShow } : undefined,
      );
      expect(metadataService.resolveIdsForService.mock.lastCall?.[0]).toEqual(
        itsShow,
      );
      expect(seerrApi.removeSeasonRequest.mock.calls).toEqual(
        what === 'a season' ? [[7, season.index]] : [],
      );
    },
  );

  // Reading the size of a season can take a while (its episodes).
  it('waits when the match is corrected while the size is read', async () => {
    const collection = createCollection({
      arrAction: ServarrAction.DELETE,
      type: 'show',
      sonarrSettingsId: 1,
    });
    const media = createCollectionMedia(collection, { sizeBytes: null });
    let current = createMediaItem({ id: media.mediaServerId, type: 'show' });
    const former = current;
    mediaServer.getMetadata.mockImplementation(async (_, options) =>
      options?.fresh ? current : former,
    );
    collectionsService.resolveItemSize.mockImplementation(async () => {
      current = { ...former, providerIds: { tvdb: ['another'] } };
      return 5;
    });
    mediaServer.getLibraries.mockResolvedValue(
      createMediaLibraries({ id: `${collection.libraryId}`, type: 'show' }),
    );

    await expect(
      collectionHandler.handleMedia(collection, media),
    ).resolves.toBe('failed');
    expect(sonarrActionHandler.handleAction).not.toHaveBeenCalled();
  });

  it('leaves the requests of a former match alone after a Sportarr action', async () => {
    const collection = createCollection({
      arrAction: ServarrAction.DELETE,
      forceSeerr: true,
      type: 'show',
      sportarrSettingsId: 1,
    });
    const collectionMedia = createCollectionMedia(collection, { tmdbId: 111 });

    settings.seerrConfigured.mockReturnValue(true);
    sportarrActionHandler.handleAction.mockResolvedValue(true);
    mediaServer.getLibraries.mockResolvedValue(
      createMediaLibraries({
        id: collection.libraryId.toString(),
        type: 'show',
      }),
    );

    await collectionHandler.handleMedia(collection, collectionMedia);
    expect(seerrApi.removeMediaByTmdbId).not.toHaveBeenCalled();

    metadataService.resolveIdsForService.mockResolvedValue({
      type: 'tv',
      tmdb: 222,
    });
    await collectionHandler.handleMedia(collection, collectionMedia);
    expect(seerrApi.removeMediaByTmdbId.mock.calls).toEqual([[222, 'tv']]);
  });

  it('reads the season number before a media-server delete takes the season with it', async () => {
    const collection = createCollection({
      arrAction: ServarrAction.DELETE,
      forceSeerr: true,
      type: 'season',
    });
    const collectionMedia = createCollectionMediaWithMetadata(collection);

    settings.seerrConfigured.mockReturnValue(true);

    mediaServer.getLibraries.mockResolvedValue(
      createMediaLibraries({
        id: collection.libraryId.toString(),
        type: 'show',
      }),
    );
    let deleted = false;
    mediaServer.deleteFromDisk.mockImplementation(async () => {
      deleted = true;
    });
    mediaServer.getMetadata.mockImplementation(async (id) =>
      deleted ? undefined : { ...collectionMedia.mediaData, id },
    );

    await expect(
      collectionHandler.handleMedia(collection, collectionMedia),
    ).resolves.toBe('handled');

    expect(seerrApi.removeSeasonRequest).toHaveBeenCalledWith(
      collectionMedia.tmdbId,
      collectionMedia.mediaData.index,
    );
    expect(seerrApi.removeSeasonRequest).toHaveBeenCalledTimes(1);
  });

  it('does not mutate Seerr requests for episodes (no per-episode request granularity)', async () => {
    const collection = createCollection({
      arrAction: ServarrAction.DELETE,
      forceSeerr: true,
      type: 'episode',
    });
    const collectionMedia = createCollectionMediaWithMetadata(collection);

    settings.seerrConfigured.mockReturnValue(true);

    mediaServer.getLibraries.mockResolvedValue(
      createMediaLibraries({
        id: collection.libraryId.toString(),
        type: 'show',
      }),
    );
    mockMediaServerMetadata(collectionMedia.mediaData);

    await expect(
      collectionHandler.handleMedia(collection, collectionMedia),
    ).resolves.toBe('handled');

    // Removing one episode must not delete the whole season's request (which
    // covers the still-present episodes); rely on Seerr's availability sync.
    expect(seerrApi.removeSeasonRequest).not.toHaveBeenCalled();
    expect(seerrApi.removeMediaByTmdbId).not.toHaveBeenCalled();
  });

  it('removes the season request for DELETE_SHOW_IF_EMPTY when forced', async () => {
    const collection = createCollection({
      arrAction: ServarrAction.DELETE_SHOW_IF_EMPTY,
      forceSeerr: true,
      sonarrSettingsId: 1,
      type: 'season',
    });
    const collectionMedia = createCollectionMediaWithMetadata(collection);

    settings.seerrConfigured.mockReturnValue(true);

    mediaServer.getLibraries.mockResolvedValue(
      createMediaLibraries({
        id: collection.libraryId.toString(),
        type: 'show',
      }),
    );
    mockMediaServerMetadata(collectionMedia.mediaData);
    sonarrActionHandler.handleAction.mockResolvedValue(true);

    await expect(
      collectionHandler.handleMedia(collection, collectionMedia),
    ).resolves.toBe('handled');

    expect(seerrApi.removeSeasonRequest).toHaveBeenCalledWith(
      collectionMedia.tmdbId,
      collectionMedia.mediaData.index,
    );
  });

  it('does not touch Seerr for UNMONITOR_SHOW_IF_EMPTY (no files are removed)', async () => {
    const collection = createCollection({
      arrAction: ServarrAction.UNMONITOR_SHOW_IF_EMPTY,
      forceSeerr: true,
      sonarrSettingsId: 1,
      type: 'season',
    });
    const collectionMedia = createCollectionMediaWithMetadata(collection);

    settings.seerrConfigured.mockReturnValue(true);
    mediaServer.getLibraries.mockResolvedValue(
      createMediaLibraries({
        id: collection.libraryId.toString(),
        type: 'show',
      }),
    );
    sonarrActionHandler.handleAction.mockResolvedValue(true);

    await expect(
      collectionHandler.handleMedia(collection, collectionMedia),
    ).resolves.toBe('handled');

    expect(seerrApi.removeSeasonRequest).not.toHaveBeenCalled();
    expect(seerrApi.removeMediaByTmdbId).not.toHaveBeenCalled();
  });

  it('should not mutate Seerr requests for CHANGE_QUALITY_PROFILE and should still remove media from collection', async () => {
    const collection = createCollection({
      arrAction: ServarrAction.CHANGE_QUALITY_PROFILE,
      forceSeerr: true,
      sonarrSettingsId: 1,
      type: 'show',
    });
    const collectionMedia = createCollectionMediaWithMetadata(collection);

    settings.seerrConfigured.mockReturnValue(true);
    mediaServer.getLibraries.mockResolvedValue(
      createMediaLibraries({
        id: collection.libraryId.toString(),
        type: 'show',
      }),
    );
    sonarrActionHandler.handleAction.mockResolvedValue(true);

    await expect(
      collectionHandler.handleMedia(collection, collectionMedia),
    ).resolves.toBe('handled');

    expect(sonarrActionHandler.handleAction).toHaveBeenCalledWith(
      collection,
      collectionMedia,
      undefined,
      expect.objectContaining({ item: expect.anything() }),
    );
    expect(seerrApi.removeSeasonRequest).not.toHaveBeenCalled();
    expect(seerrApi.removeMediaByTmdbId).not.toHaveBeenCalled();
    expect(collectionsService.removeFromCollection).toHaveBeenCalledTimes(1);
    expect(collectionsService.CollectionLogRecordForChild).toHaveBeenCalledWith(
      collectionMedia.mediaServerId,
      collection.id,
      'handle',
    );
    expect(collectionsService.saveCollection).toHaveBeenCalledWith(
      expect.objectContaining({
        handledMediaAmount: 1,
      }),
    );
  });

  it('persists the cleared link when removing the last item empties (and deletes) the collection', async () => {
    const collection = createCollection({
      arrAction: ServarrAction.DELETE,
      type: 'movie',
      mediaServerId: 'dead-boxset-id',
    });
    const collectionMedia = createCollectionMedia(collection);

    mediaServer.getLibraries.mockResolvedValue(
      createMediaLibraries({
        id: collection.libraryId.toString(),
        type: 'movie',
      }),
    );

    // Removing the last item empties the collection: removeFromCollection
    // deletes the media-server BoxSet and returns the persisted collection with
    // mediaServerId cleared.
    collectionsService.removeFromCollection.mockResolvedValue({
      ...collection,
      mediaServerId: null,
    } as typeof collection);

    await collectionHandler.handleMedia(collection, collectionMedia);

    // The post-handle save must carry the cleared link forward - saving the
    // stale snapshot would resurrect the dead BoxSet id and force the next rule
    // run to rediscover it via a 404.
    expect(collectionsService.saveCollection).toHaveBeenCalledWith(
      expect.objectContaining({
        mediaServerId: null,
        handledMediaAmount: 1,
      }),
    );
  });

  // #3427: a removal that never reached Seerr logged as though it had, so a run
  // against an unreachable Seerr read as fully successful.
  it.each([{ title: 'a season', type: 'season' as const, index: 1 }])(
    'warns instead of claiming the Seerr removal for $title',
    async ({ type, index }) => {
      const collection = createCollection({
        arrAction: ServarrAction.DELETE,
        forceSeerr: true,
        type,
      });
      const collectionMedia = createCollectionMedia(collection);

      settings.seerrConfigured.mockReturnValue(true);
      seerrApi.removeSeasonRequest.mockResolvedValue(undefined);
      seerrApi.removeMediaByTmdbId.mockResolvedValue(undefined);
      mockMediaServerMetadata({ index } as MediaItem);
      mediaServer.getLibraries.mockResolvedValue(
        createMediaLibraries({
          id: collection.libraryId.toString(),
          type: type === 'season' ? 'show' : 'movie',
        }),
      );

      await collectionHandler.handleMedia(collection, collectionMedia);

      expect(logger.warn).toHaveBeenCalledWith(
        expect.stringContaining("[Seerr] Couldn't remove"),
      );
      expect(logger.log).not.toHaveBeenCalledWith(
        expect.stringContaining('[Seerr] Removed'),
      );
    },
  );

  it('should call removeMediaByTmdbId for movies', async () => {
    const collection = createCollection({
      arrAction: ServarrAction.DELETE,
      forceSeerr: true,
      type: 'movie',
    });
    const collectionMedia = createCollectionMedia(collection);

    settings.seerrConfigured.mockReturnValue(true);

    mediaServer.getLibraries.mockResolvedValue(
      createMediaLibraries({
        id: collection.libraryId.toString(),
        type: 'movie',
      }),
    );

    await expect(
      collectionHandler.handleMedia(collection, collectionMedia),
    ).resolves.toBe('handled');

    expect(seerrApi.removeMediaByTmdbId).toHaveBeenCalledWith(
      collectionMedia.tmdbId,
      'movie',
    );
    expect(seerrApi.removeMediaByTmdbId).toHaveBeenCalledTimes(1);
  });

  it('removes the Ombi request when forced, independently of Seerr', async () => {
    const collection = createCollection({
      arrAction: ServarrAction.DELETE,
      forceOmbi: true,
      type: 'movie',
    });
    const collectionMedia = createCollectionMedia(collection);

    settings.ombiConfigured.mockReturnValue(true);
    ombiApi.removeMediaByTmdbId.mockResolvedValue(true);
    mediaServer.getLibraries.mockResolvedValue(
      createMediaLibraries({
        id: collection.libraryId.toString(),
        type: 'movie',
      }),
    );

    await expect(
      collectionHandler.handleMedia(collection, collectionMedia),
    ).resolves.toBe('handled');

    expect(ombiApi.removeMediaByTmdbId).toHaveBeenCalledWith(
      collectionMedia.tmdbId,
      'movie',
    );
    expect(seerrApi.removeMediaByTmdbId).not.toHaveBeenCalled();
    expect(logger.log).toHaveBeenCalledWith(
      expect.stringContaining('[Ombi] Removed'),
    );
  });

  it('should still remove a show as tv when the library is no longer listed', async () => {
    const collection = createCollection({
      arrAction: ServarrAction.DELETE,
      forceSeerr: true,
      type: 'show',
    });
    const collectionMedia = createCollectionMedia(collection);

    settings.seerrConfigured.mockReturnValue(true);

    // The media server no longer lists the collection's library, so the lookup
    // misses. Reading the type off it would send the show's TMDB id to the
    // movie endpoint, where it can name an unrelated film.
    mediaServer.getLibraries.mockResolvedValue([]);

    await expect(
      collectionHandler.handleMedia(collection, collectionMedia),
    ).resolves.toBe('handled');

    expect(seerrApi.removeMediaByTmdbId).toHaveBeenCalledWith(
      collectionMedia.tmdbId,
      'tv',
    );
  });

  it('leaves Seerr and Ombi requests alone when the collection has not opted in', async () => {
    const collection = createCollection({
      arrAction: ServarrAction.DELETE,
      forceSeerr: false,
      forceOmbi: false,
      type: 'movie',
    });
    const collectionMedia = createCollectionMedia(collection);

    // Both are configured, so only the collection's opt-out can skip them.
    settings.seerrConfigured.mockReturnValue(true);
    settings.ombiConfigured.mockReturnValue(true);
    mediaServer.getLibraries.mockResolvedValue(
      createMediaLibraries({
        id: collection.libraryId.toString(),
        type: 'movie',
      }),
    );

    await expect(
      collectionHandler.handleMedia(collection, collectionMedia),
    ).resolves.toBe('handled');

    expect(seerrApi.removeMediaByTmdbId).not.toHaveBeenCalled();
    expect(seerrApi.removeSeasonRequest).not.toHaveBeenCalled();
    expect(ombiApi.removeMediaByTmdbId).not.toHaveBeenCalled();
  });

  it('should not remove media from collection when Seerr cleanup fails', async () => {
    const collection = createCollection({
      arrAction: ServarrAction.DELETE,
      forceSeerr: true,
      type: 'movie',
    });
    const collectionMedia = createCollectionMedia(collection);

    settings.seerrConfigured.mockReturnValue(true);
    mediaServer.getLibraries.mockResolvedValue(
      createMediaLibraries({
        id: collection.libraryId.toString(),
        type: 'movie',
      }),
    );
    seerrApi.removeMediaByTmdbId.mockRejectedValue(new Error('seerr failed'));

    await expect(
      collectionHandler.handleMedia(collection, collectionMedia),
    ).rejects.toThrow('seerr failed');

    expect(collectionsService.removeFromCollection).not.toHaveBeenCalled();
    expect(
      collectionsService.CollectionLogRecordForChild,
    ).not.toHaveBeenCalled();
    expect(collectionsService.saveCollection).not.toHaveBeenCalled();
  });

  it('credits cached sizeBytes to handledMediaSizeBytes for delete-style actions', async () => {
    const collection = createCollection({
      arrAction: ServarrAction.DELETE,
      type: 'episode',
    });
    const collectionMedia = createCollectionMedia(collection);
    collectionMedia.sizeBytes = 1_500_000_000 as any;

    mediaServer.getLibraries.mockResolvedValue(
      createMediaLibraries({
        id: collection.libraryId.toString(),
        type: 'show',
      }),
    );

    await collectionHandler.handleMedia(collection, collectionMedia);

    expect(collectionsService.resolveItemSize).not.toHaveBeenCalled();
    expect(collectionsService.saveCollection).toHaveBeenCalledWith(
      expect.objectContaining({
        handledMediaAmount: 1,
        handledMediaSizeBytes: 1_500_000_000,
      }),
    );
  });

  it('falls back to media-server lookup when sizeBytes is null on a delete-style action', async () => {
    const collection = createCollection({
      arrAction: ServarrAction.DELETE,
      type: 'episode',
    });
    const collectionMedia = createCollectionMedia(collection);
    collectionMedia.sizeBytes = null as any;

    mediaServer.getLibraries.mockResolvedValue(
      createMediaLibraries({
        id: collection.libraryId.toString(),
        type: 'show',
      }),
    );
    collectionsService.resolveItemSize.mockResolvedValue(2_000_000_000);

    await collectionHandler.handleMedia(collection, collectionMedia);

    expect(collectionsService.resolveItemSize).toHaveBeenCalledWith(
      mediaServer,
      collectionMedia.mediaServerId,
    );
    expect(
      collectionsService.resolveItemSize.mock.invocationCallOrder[0],
    ).toBeLessThan(mediaServer.deleteFromDisk.mock.invocationCallOrder[0]);
    expect(collectionsService.saveCollection).toHaveBeenCalledWith(
      expect.objectContaining({
        handledMediaAmount: 1,
        handledMediaSizeBytes: 2_000_000_000,
      }),
    );
  });

  it('should not call SeerrApiService if Seerr is not configured', async () => {
    // Opted in, so only the missing Seerr configuration can skip it.
    const collection = createCollection({
      arrAction: ServarrAction.DELETE,
      forceSeerr: true,
      type: 'movie',
    });
    const collectionMedia = createCollectionMedia(collection);

    settings.seerrConfigured.mockReturnValue(false);

    mediaServer.getLibraries.mockResolvedValue(
      createMediaLibraries({
        id: collection.libraryId.toString(),
        type: 'movie',
      }),
    );

    await collectionHandler.handleMedia(collection, collectionMedia);

    expect(seerrApi.removeMediaByTmdbId).not.toHaveBeenCalled();
    expect(seerrApi.removeSeasonRequest).not.toHaveBeenCalled();
  });
});
