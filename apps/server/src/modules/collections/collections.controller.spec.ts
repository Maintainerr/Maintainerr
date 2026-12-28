import { ServarrAction } from '@maintainerr/contracts';
import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import { ZodValidationPipe } from 'nestjs-zod';
import {
  createCollection,
  createCollectionMedia,
} from '../../../test/utils/data';
import { MaintainerrLogger } from '../logging/logs.service';
import {
  ExecutionLockService,
  RULES_COLLECTIONS_EXECUTION_LOCK_KEY,
} from '../tasks/execution-lock.service';
import { CollectionHandler } from './collection-handler';
import { CollectionWorkerService } from './collection-worker.service';
import {
  CollectionsController,
  manualCollectionActionBodySchema,
} from './collections.controller';
import {
  CollectionPosterService,
  InvalidCollectionPosterError,
} from './collection-poster.service';
import { CollectionsService } from './collections.service';
import { CollectionMediaManualMembershipSource } from './entities/collection_media.entities';

describe('CollectionsController', () => {
  let controller: CollectionsController;

  const episodeCollection = {
    type: 'episode' as const,
    libraryId: '2',
    title: 'Episodes',
    isActive: true,
    arrAction: ServarrAction.UNMONITOR_DELETE_EXISTING,
  };

  const collectionsService = {
    createCollectionWithChildren: jest.fn(),
    updateCollection: jest.fn(),
    getCollectionRecord: jest.fn(),
    getCollectionMediaRecord: jest.fn(),
    MediaCollectionActionWithContext: jest.fn(),
    bulkMediaCollectionAction: jest.fn(),
    postponeCollectionMedia: jest.fn(),
    logPostponedCollectionMedia: jest.fn(),
  } as unknown as jest.Mocked<CollectionsService>;

  const collectionWorkerService = {
    isRunning: jest.fn(),
    execute: jest.fn(),
    executeForCollection: jest.fn(),
    getExclusionCheck: jest.fn(),
  } as unknown as jest.Mocked<CollectionWorkerService>;

  const executionLock = {
    tryAcquire: jest.fn(),
    acquireWithin: jest.fn(),
    isRuleQueueProcessing: jest.fn(),
  } as unknown as jest.Mocked<ExecutionLockService>;

  const collectionHandler = {
    forgetFormerMatches: jest.fn(),
    handleMedia: jest.fn(),
  } as unknown as jest.Mocked<CollectionHandler>;

  const collectionPosterService = {
    loadStoredPoster: jest.fn(),
    storePoster: jest.fn(),
    removeStoredPoster: jest.fn(),
    pushToMediaServer: jest.fn(),
    refreshCollectionOnMediaServer: jest.fn(),
  } as unknown as jest.Mocked<CollectionPosterService>;

  const logger = {
    setContext: jest.fn(),
  } as unknown as jest.Mocked<MaintainerrLogger>;

  beforeEach(() => {
    jest.clearAllMocks();
    controller = new CollectionsController(
      collectionsService,
      collectionWorkerService,
      executionLock,
      collectionHandler,
      collectionPosterService,
      logger,
    );

    collectionWorkerService.isRunning.mockReturnValue(false);
    executionLock.isRuleQueueProcessing.mockReturnValue(false);
    executionLock.tryAcquire.mockReturnValue(jest.fn());
    collectionPosterService.pushToMediaServer.mockResolvedValue({
      attempted: true,
      pushed: true,
    });
    collectionPosterService.refreshCollectionOnMediaServer.mockResolvedValue({
      requested: true,
    });
  });

  it.each([
    [
      'manual collection add action without collectionId',
      manualCollectionActionBodySchema,
      {
        mediaId: '10',
        context: {
          id: 1,
          type: 'movie',
        },
        action: 0,
      },
    ],
    [
      'manual collection action body with an empty context id',
      manualCollectionActionBodySchema,
      {
        collectionId: 1,
        mediaId: '10',
        context: {
          id: '',
          type: 'season',
        },
        action: 0,
      },
    ],
  ])('rejects invalid %s payloads', (name, schema, payload) => {
    const pipe = new ZodValidationPipe(schema);

    expect(() =>
      pipe.transform(payload, {
        type: 'body',
        metatype: Object,
        data: '',
      }),
    ).toThrow('Validation failed');
  });

  // Refused on create and update (#4137). The PUT leaves the Sonarr server
  // out, so the stored one decides.
  it.each([
    {
      route: 'POST',
      save: () =>
        controller.createCollection({
          collection: { ...episodeCollection, sonarrSettingsId: 1 },
        }),
      write: 'createCollectionWithChildren' as const,
    },
    {
      route: 'PUT',
      save: () => controller.updateCollection({ ...episodeCollection, id: 42 }),
      write: 'updateCollection' as const,
    },
  ])(
    '$route rejects an action Sonarr cannot take on episodes',
    async ({ save, write }) => {
      collectionsService.getCollectionRecord.mockResolvedValue(
        createCollection({ id: 42, type: 'episode', sonarrSettingsId: 1 }),
      );

      await expect(save()).rejects.toMatchObject({
        status: 400,
        message:
          'UNMONITOR_DELETE_EXISTING is not supported for episode collections managed by Sonarr. Supported: DELETE, UNMONITOR, DO_NOTHING',
      });
      expect(collectionsService[write]).not.toHaveBeenCalled();
    },
  );

  it('answers 500 when the update fails', async () => {
    collectionsService.getCollectionRecord.mockResolvedValue(
      createCollection({ id: 42 }),
    );
    collectionsService.updateCollection.mockResolvedValueOnce(undefined);

    await expect(
      controller.updateCollection({
        ...episodeCollection,
        type: 'movie',
        arrAction: ServarrAction.DO_NOTHING,
        id: 42,
      }),
    ).rejects.toMatchObject({ status: 500 });
  });

  // No editor offers it, but API clients sent it before #4146 refused it, and
  // Radarr's handler runs it as Delete. The check is shared by every save path.
  it("saves Radarr's unmonitor and delete existing on a movie collection as sent", async () => {
    await controller.createCollection({
      collection: {
        ...episodeCollection,
        type: 'movie',
        libraryId: '1',
        title: 'Movies',
        radarrSettingsId: 1,
      },
    });

    expect(
      collectionsService.createCollectionWithChildren.mock.calls[0][0],
    ).toMatchObject({ arrAction: ServarrAction.UNMONITOR_DELETE_EXISTING });
  });

  it('allows manual removal actions without a collection id', async () => {
    collectionsService.MediaCollectionActionWithContext.mockResolvedValue({
      collection: createCollection(),
      serverRejectedIds: [],
      resolvedCount: 1,
    });

    await controller.ManualActionOnCollection({
      mediaId: '10',
      context: {
        id: '1',
        type: 'movie',
      },
      action: 1,
    });

    expect(
      collectionsService.MediaCollectionActionWithContext,
    ).toHaveBeenCalledWith(
      undefined,
      {
        id: '1',
        type: 'movie',
      },
      { mediaServerId: '10' },
      'remove',
    );
  });

  // A rejected add used to answer 201, so the modal closed as though it had
  // worked and the 400 only appeared in the debug log (#3381).
  describe('manual add failures', () => {
    const addRequest = {
      mediaId: '10',
      context: { id: '10', type: 'show' as const },
      collectionId: 7,
      action: 0 as const,
    };

    it('reports the items the media server refused', async () => {
      collectionsService.MediaCollectionActionWithContext.mockResolvedValue({
        collection: createCollection(),
        serverRejectedIds: ['10'],
        resolvedCount: 1,
      });

      await expect(
        controller.ManualActionOnCollection(addRequest),
      ).rejects.toThrow('refused 1 of 1');
    });

    it('reports an add the media server never answered for', async () => {
      // Not a refusal: the write may or may not have landed. Answering 201 is
      // the false success #3383 removed.
      collectionsService.MediaCollectionActionWithContext.mockResolvedValue({
        collection: createCollection(),
        serverRejectedIds: [],
        serverUnconfirmedIds: ['10'],
        resolvedCount: 1,
      });

      await expect(
        controller.ManualActionOnCollection(addRequest),
      ).rejects.toThrow('did not answer for 1 of 1');
    });

    it('reports a context that resolves to nothing', async () => {
      collectionsService.MediaCollectionActionWithContext.mockResolvedValue({
        collection: createCollection(),
        serverRejectedIds: [],
        resolvedCount: 0,
      });

      await expect(
        controller.ManualActionOnCollection(addRequest),
      ).rejects.toThrow('cannot be applied');
    });

    it('returns the collection when every item lands', async () => {
      const collection = createCollection();
      collectionsService.MediaCollectionActionWithContext.mockResolvedValue({
        collection,
        serverRejectedIds: [],
        resolvedCount: 1,
      });

      await expect(
        controller.ManualActionOnCollection(addRequest),
      ).resolves.toBe(collection);
    });
  });

  describe('bulkMediaCollectionAction', () => {
    it('delegates the selection and returns per-item results', async () => {
      const response = {
        results: [
          { mediaId: '10', code: 1 as const },
          { mediaId: '11', code: 0 as const, message: 'Failed' },
        ],
      };
      collectionsService.bulkMediaCollectionAction.mockResolvedValue(response);

      await expect(
        controller.bulkMediaCollectionAction({
          mediaIds: ['10', '11'],
          collectionId: 7,
          action: 0,
          mediaType: 'movie',
        }),
      ).resolves.toEqual(response);
      expect(collectionsService.bulkMediaCollectionAction).toHaveBeenCalledWith(
        ['10', '11'],
        7,
        'add',
        'movie',
        undefined,
      );
    });

    it('removes from every collection when none is named', async () => {
      collectionsService.bulkMediaCollectionAction.mockResolvedValue({
        results: [],
      });

      await controller.bulkMediaCollectionAction({
        mediaIds: ['10'],
        action: 1,
        mediaType: 'movie',
      });

      expect(collectionsService.bulkMediaCollectionAction).toHaveBeenCalledWith(
        ['10'],
        undefined,
        'remove',
        'movie',
        undefined,
      );
    });

    it('rejects an add with no collection to add to', async () => {
      await expect(
        controller.bulkMediaCollectionAction({
          mediaIds: ['10'],
          action: 0,
          mediaType: 'movie',
        }),
      ).rejects.toThrow('A collection is required');
      expect(
        collectionsService.bulkMediaCollectionAction,
      ).not.toHaveBeenCalled();
    });
  });

  it('accepts a hex-GUID context.id for manual season/episode actions (Jellyfin/Emby, #3185)', () => {
    const pipe = new ZodValidationPipe(manualCollectionActionBodySchema);

    // Jellyfin/Emby item ids are 32-char hex GUIDs, not numeric Plex
    // ratingKeys. Coercing them to a number yields NaN, which previously
    // failed validation and 400'd the manual add/remove request.
    const seasonAction = pipe.transform(
      {
        mediaId: '1815bdf1952bd0c75d37a59662895df8',
        action: 0,
        collectionId: 7,
        context: { id: 'cdc55c8c59d63f58697e499aeb6ca210', type: 'season' },
      },
      { type: 'body', metatype: Object, data: '' },
    );
    expect(seasonAction.context.id).toBe('cdc55c8c59d63f58697e499aeb6ca210');

    // Numeric Plex ratingKeys continue to validate unchanged.
    const movieAction = pipe.transform(
      {
        mediaId: '10',
        action: 1,
        context: { id: 12345, type: 'movie' },
      },
      { type: 'body', metatype: Object, data: '' },
    );
    expect(Number(movieAction.context.id)).toBe(12345);
  });

  it.each([
    ['by a rule', {}],
    [
      'by hand',
      {
        isManual: true,
        includedByRule: false,
        manualMembershipSource: CollectionMediaManualMembershipSource.LOCAL,
      },
    ],
  ])('handles a collection item added %s', async (_, membership) => {
    const collection = createCollection();
    const media = createCollectionMedia(collection, membership);

    collectionsService.getCollectionRecord.mockResolvedValue(collection);
    collectionsService.getCollectionMediaRecord.mockResolvedValue(media);
    collectionHandler.handleMedia.mockResolvedValue('handled');
    // The action refuses an item that is excluded, once it is told which are.
    const isExcluded = jest.fn();
    collectionWorkerService.getExclusionCheck.mockImplementation(async (id) =>
      id === collection.id ? isExcluded : undefined,
    );

    await expect(
      controller.handleCollectionMedia({
        collectionId: collection.id,
        mediaId: media.mediaServerId,
      }),
    ).resolves.toBeUndefined();

    expect(collectionsService.getCollectionRecord).toHaveBeenCalledWith(
      collection.id,
    );
    expect(collectionsService.getCollectionMediaRecord).toHaveBeenCalledWith(
      collection.id,
      media.mediaServerId,
    );
    expect(collectionHandler.handleMedia).toHaveBeenCalledWith(
      collection,
      media,
      undefined,
      isExcluded,
    );
    expect(executionLock.tryAcquire).toHaveBeenCalledWith(
      RULES_COLLECTIONS_EXECUTION_LOCK_KEY,
    );
  });

  it('rejects an item the collection only lists for another rule group', async () => {
    const collection = createCollection();
    collectionsService.getCollectionRecord.mockResolvedValue(collection);
    collectionsService.getCollectionMediaRecord.mockResolvedValue(
      createCollectionMedia(collection, {
        isManual: true,
        includedByRule: false,
        manualMembershipSource: CollectionMediaManualMembershipSource.AUTOMATIC,
      }),
    );

    await expect(
      controller.handleCollectionMedia({
        collectionId: collection.id,
        mediaId: 'media-1',
      }),
    ).rejects.toThrow(ConflictException);

    expect(collectionHandler.handleMedia).not.toHaveBeenCalled();
  });

  it('drops a former match before it handles a collection item', async () => {
    const collection = createCollection();
    const media = createCollectionMedia(collection);
    collectionsService.getCollectionRecord.mockResolvedValue(collection);
    collectionsService.getCollectionMediaRecord.mockResolvedValue(media);
    collectionHandler.handleMedia.mockImplementation(async () => {
      expect(collectionHandler.forgetFormerMatches).toHaveBeenCalledWith(
        collection,
        [media],
      );
      return 'handled';
    });

    await controller.handleCollectionMedia({
      collectionId: collection.id,
      mediaId: media.mediaServerId,
    });

    expect(collectionHandler.handleMedia).toHaveBeenCalled();
  });

  it('rejects item handling when the shared execution lock is already held', async () => {
    const collection = createCollection();
    const media = createCollectionMedia(collection);

    collectionsService.getCollectionRecord.mockResolvedValue(collection);
    collectionsService.getCollectionMediaRecord.mockResolvedValue(media);
    executionLock.tryAcquire.mockReturnValue(null);

    await expect(
      controller.handleCollectionMedia({
        collectionId: collection.id,
        mediaId: media.mediaServerId,
      }),
    ).rejects.toThrow(ConflictException);

    expect(collectionHandler.handleMedia).not.toHaveBeenCalled();
  });

  it('rejects item handling while the collection worker is running', async () => {
    collectionWorkerService.isRunning.mockReturnValue(true);

    await expect(
      controller.handleCollectionMedia({
        collectionId: 42,
        mediaId: 'media-1',
      }),
    ).rejects.toThrow(ConflictException);

    expect(collectionsService.getCollectionRecord).not.toHaveBeenCalled();
  });

  it('rejects item handling while the rule executor is running', async () => {
    executionLock.isRuleQueueProcessing.mockReturnValue(true);

    await expect(
      controller.handleCollectionMedia({
        collectionId: 42,
        mediaId: 'media-1',
      }),
    ).rejects.toThrow(ConflictException);

    expect(collectionsService.getCollectionRecord).not.toHaveBeenCalled();
  });

  it('throws when the media is not in the collection', async () => {
    const collection = createCollection();

    collectionsService.getCollectionRecord.mockResolvedValue(collection);
    collectionsService.getCollectionMediaRecord.mockResolvedValue(undefined);

    await expect(
      controller.handleCollectionMedia({
        collectionId: collection.id,
        mediaId: 'missing-media',
      }),
    ).rejects.toThrow(NotFoundException);

    expect(collectionHandler.handleMedia).not.toHaveBeenCalled();
  });

  it('throws when the collection action cannot be executed', async () => {
    const collection = createCollection();
    const media = createCollectionMedia(collection);

    collectionsService.getCollectionRecord.mockResolvedValue(collection);
    collectionsService.getCollectionMediaRecord.mockResolvedValue(media);
    collectionHandler.handleMedia.mockResolvedValue('failed');

    await expect(
      controller.handleCollectionMedia({
        collectionId: collection.id,
        mediaId: media.mediaServerId,
      }),
    ).rejects.toThrow(ConflictException);
  });

  it('does not throw when the item was pruned because it no longer exists', async () => {
    const collection = createCollection();
    const media = createCollectionMedia(collection);

    collectionsService.getCollectionRecord.mockResolvedValue(collection);
    collectionsService.getCollectionMediaRecord.mockResolvedValue(media);
    collectionHandler.handleMedia.mockResolvedValue('removed-missing');

    await expect(
      controller.handleCollectionMedia({
        collectionId: collection.id,
        mediaId: media.mediaServerId,
      }),
    ).resolves.not.toThrow();
  });

  describe('postponeCollectionMedia', () => {
    const body = { collectionId: 3, mediaId: '5', days: 14 };

    it('postpones under the execution lock and returns the result', async () => {
      const release = jest.fn();
      executionLock.acquireWithin.mockResolvedValue(release);
      const result = {
        collectionId: 3,
        mediaServerId: '5',
        addDate: new Date(2026, 6, 8),
        deleteAfterDays: 30,
        deletionDate: new Date(2026, 7, 7),
      };
      (
        collectionsService.postponeCollectionMedia as jest.Mock
      ).mockResolvedValue(result);

      await expect(controller.postponeCollectionMedia(body)).resolves.toBe(
        result,
      );
      expect(collectionsService.postponeCollectionMedia).toHaveBeenCalledWith(
        3,
        '5',
        14,
      );
      expect(release).toHaveBeenCalled();
    });

    it('logs the postpone only after the lock is released', async () => {
      const releaseOrder: string[] = [];
      const release = jest.fn(() => releaseOrder.push('release'));
      executionLock.acquireWithin.mockResolvedValue(release);
      (
        collectionsService.postponeCollectionMedia as jest.Mock
      ).mockResolvedValue({ collectionId: 3, mediaServerId: '5' });
      (
        collectionsService.logPostponedCollectionMedia as jest.Mock
      ).mockImplementation(async () => {
        releaseOrder.push('log');
      });

      await controller.postponeCollectionMedia(body);

      expect(releaseOrder).toEqual(['release', 'log']);
      expect(
        collectionsService.logPostponedCollectionMedia,
      ).toHaveBeenCalledWith(3, '5', 14);
    });

    it('throws ConflictException when the execution lock stays held', async () => {
      executionLock.acquireWithin.mockResolvedValue(null);

      await expect(controller.postponeCollectionMedia(body)).rejects.toThrow(
        ConflictException,
      );
      expect(collectionsService.postponeCollectionMedia).not.toHaveBeenCalled();
    });

    it('throws NotFoundException and releases the lock when the item is missing', async () => {
      const release = jest.fn();
      executionLock.acquireWithin.mockResolvedValue(release);
      (
        collectionsService.postponeCollectionMedia as jest.Mock
      ).mockResolvedValue(undefined);

      await expect(controller.postponeCollectionMedia(body)).rejects.toThrow(
        NotFoundException,
      );
      expect(release).toHaveBeenCalled();
      expect(
        collectionsService.logPostponedCollectionMedia,
      ).not.toHaveBeenCalled();
    });
  });

  describe('uploadCollectionPoster', () => {
    it('maps invalid images to BadRequestException', async () => {
      const collection = createCollection();
      const file = {
        originalname: 'poster.png',
        buffer: Buffer.from('image-bytes'),
      };

      collectionsService.getCollectionRecord.mockResolvedValue(collection);
      collectionPosterService.storePoster.mockRejectedValueOnce(
        new InvalidCollectionPosterError('Uploaded file is not a valid image'),
      );

      await expect(
        controller.uploadCollectionPoster(collection.id, file),
      ).rejects.toThrow(BadRequestException);
    });
  });

  describe('deleteCollectionPoster', () => {
    it('removes the stored poster and asks the media server to refresh metadata', async () => {
      const collection = createCollection({ mediaServerId: 'remote-id' });
      collectionsService.getCollectionRecord.mockResolvedValue(collection);

      await expect(
        controller.deleteCollectionPoster(collection.id),
      ).resolves.toEqual({ cleared: true, refreshRequested: true });

      expect(collectionPosterService.removeStoredPoster).toHaveBeenCalledWith(
        collection.id,
      );
      expect(
        collectionPosterService.refreshCollectionOnMediaServer,
      ).toHaveBeenCalledWith('remote-id');
    });
  });

  it('hands only that collection to the handler, and not while it runs', async () => {
    const collection = createCollection({ id: 7 });
    collectionsService.getCollectionRecord.mockImplementation(async (id) =>
      id === 7 ? collection : null,
    );
    collectionWorkerService.executeForCollection.mockResolvedValue();

    await controller.handleOneCollection(7);
    await expect(controller.handleOneCollection(8)).rejects.toBeInstanceOf(
      NotFoundException,
    );
    collectionWorkerService.isRunning.mockReturnValue(true);
    await expect(controller.handleOneCollection(7)).rejects.toMatchObject({
      status: 409,
    });

    expect(collectionWorkerService.executeForCollection.mock.calls).toEqual([
      [collection],
    ]);
    expect(collectionWorkerService.execute).not.toHaveBeenCalled();
  });
});
