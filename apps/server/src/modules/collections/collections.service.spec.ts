import {
  ECollectionLogType,
  MaintainerrEvent,
  MediaCollection,
  MediaServerFeature,
  MediaServerType,
  ServarrAction,
} from '@maintainerr/contracts';
import { BadGatewayException } from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { getRepositoryToken } from '@nestjs/typeorm';
import { Mocked, TestBed } from '@suites/unit';
import {
  DataSource,
  FindOperator,
  Repository,
  SelectQueryBuilder,
  UpdateResult,
} from 'typeorm';
import {
  createCollection,
  createCollectionMedia,
  createMediaItem,
} from '../../../test/utils/data';
import { TracearrApiService } from '../api/tracearr-api/tracearr-api.service';
import { ServarrTagService } from '../actions/servarr-tag.service';
import {
  ENRICHMENT_ID_CHUNK,
  MediaItemEnrichmentService,
} from '../api/media-server/media-item-enrichment.service';
import { MediaServerFactory } from '../api/media-server/media-server.factory';
import { IMediaServerService } from '../api/media-server/media-server.interface';
import { MaintainerrLogger } from '../logging/logs.service';
import { MetadataService } from '../metadata/metadata.service';
import { OverlayProcessorService } from '../overlays/overlay-processor.service';
import { Exclusion } from '../rules/entities/exclusion.entities';
import { RuleGroup } from '../rules/entities/rule-group.entities';
import { SettingsDataService } from '../settings/settings-data.service';
import { CollectionPosterService } from './collection-poster.service';
import { CollectionsService } from './collections.service';
import { Collection } from './entities/collection.entities';
import { CollectionLog } from './entities/collection_log.entities';
import { CollectionMediaRuleRemoval } from './entities/collection_media_rule_removal.entities';
import {
  CollectionMedia,
  CollectionMediaManualMembershipSource,
} from './entities/collection_media.entities';

describe('CollectionsService', () => {
  let service: CollectionsService;
  let mediaServerFactory: Mocked<MediaServerFactory>;
  let mediaServer: Mocked<IMediaServerService>;
  let dataSource: Mocked<DataSource>;
  let collectionRepo: Mocked<Repository<Collection>>;
  let collectionMediaRepo: Mocked<Repository<CollectionMedia>>;
  let ruleGroupRepo: Mocked<Repository<RuleGroup>>;
  let exclusionRepo: Mocked<Repository<Exclusion>>;
  let collectionLogRepo: Mocked<Repository<CollectionLog>>;
  let ruleRemovalRepo: Mocked<Repository<CollectionMediaRuleRemoval>>;
  let metadataService: Mocked<MetadataService>;
  let mediaItemEnrichmentService: Mocked<MediaItemEnrichmentService>;
  let settingsDataService: Mocked<SettingsDataService>;
  let collectionPosterService: Mocked<CollectionPosterService>;
  let overlayProcessor: Mocked<OverlayProcessorService>;
  let servarrTagService: Mocked<ServarrTagService>;
  let tracearrApi: Mocked<TracearrApiService>;
  let eventEmitter: Mocked<EventEmitter2>;
  let logger: Mocked<MaintainerrLogger>;

  afterEach(() => jest.restoreAllMocks());

  beforeEach(async () => {
    const { unit, unitRef } =
      await TestBed.solitary(CollectionsService).compile();

    service = unit;
    mediaServerFactory = unitRef.get(MediaServerFactory);
    servarrTagService = unitRef.get(ServarrTagService);
    tracearrApi = unitRef.get(TracearrApiService);
    dataSource = unitRef.get(DataSource);
    collectionRepo = unitRef.get(getRepositoryToken(Collection) as string);
    collectionMediaRepo = unitRef.get(
      getRepositoryToken(CollectionMedia) as string,
    );
    ruleGroupRepo = unitRef.get(getRepositoryToken(RuleGroup) as string);
    exclusionRepo = unitRef.get(getRepositoryToken(Exclusion) as string);
    collectionLogRepo = unitRef.get(
      getRepositoryToken(CollectionLog) as string,
    );
    ruleRemovalRepo = unitRef.get(
      getRepositoryToken(CollectionMediaRuleRemoval) as string,
    );
    // stopMediaServerSync unlinks inside a transaction. Run the callback and
    // hand back the same repository mocks, so these cases still assert on the
    // writes; the rollback itself needs a real database and is covered in
    // stop-media-server-sync.integration.spec.ts.
    dataSource.transaction.mockImplementation((runInTransaction: any) =>
      runInTransaction({ withRepository: (repo: unknown) => repo }),
    );
    metadataService = unitRef.get(MetadataService);
    mediaItemEnrichmentService = unitRef.get(MediaItemEnrichmentService);
    mediaItemEnrichmentService.enrichItems.mockImplementation(
      async (items) => items,
    );
    settingsDataService = unitRef.get(SettingsDataService);
    collectionPosterService = unitRef.get(CollectionPosterService);
    overlayProcessor = unitRef.get(OverlayProcessorService);
    eventEmitter = unitRef.get(EventEmitter2);
    logger = unitRef.get(MaintainerrLogger);
    metadataService.resolveIds.mockResolvedValue({
      tmdb: 1,
      type: 'movie',
    } as any);
    metadataService.getDetails.mockResolvedValue({
      externalIds: { tmdb: 1 },
      posterUrl: undefined,
    } as any);

    mediaServer = {
      supportsFeature: jest.fn().mockReturnValue(false),
      createCollection: jest
        .fn()
        .mockResolvedValue({ id: 'remote-collection' }),
      addBatchToCollection: jest
        .fn()
        .mockResolvedValue({ refused: [], unknown: [] }),
      removeBatchFromCollection: jest
        .fn()
        .mockResolvedValue({ refused: [], unknown: [] }),
      getCollection: jest.fn().mockResolvedValue(undefined),
      getCollections: jest.fn().mockResolvedValue([]),
      getCollectionChildren: jest.fn().mockResolvedValue([]),
      getAllIdsForContextAction: jest.fn().mockResolvedValue([]),
      getLibraries: jest.fn().mockResolvedValue([{ id: 'library-1' }]),
      getMetadata: jest.fn().mockResolvedValue(undefined),
      getMetadataBatch: jest.fn().mockResolvedValue([]),
      getChildrenMetadata: jest.fn().mockResolvedValue([]),
      itemExists: jest.fn().mockResolvedValue(true),
      removeFromCollection: jest.fn().mockResolvedValue(undefined),
      deleteCollection: jest.fn().mockResolvedValue(undefined),
      cleanupCollectionForLibrary: jest.fn().mockResolvedValue(undefined),
      updateCollection: jest.fn().mockResolvedValue(undefined),
    } as unknown as Mocked<IMediaServerService>;

    collectionMediaRepo.create.mockImplementation((entityLike) =>
      Object.assign(new CollectionMedia(), entityLike),
    );
    // TypeORM's find always resolves an array; without a default the sibling
    // lookups read undefined and fail in a way production never can.
    collectionRepo.find.mockResolvedValue([]);
    ruleRemovalRepo.find.mockResolvedValue([]);

    mediaServerFactory.getService.mockResolvedValue(mediaServer);
    mediaServerFactory.getConfiguredServerType.mockResolvedValue(
      MediaServerType.PLEX,
    );
    settingsDataService.media_server_type = MediaServerType.PLEX;
    jest
      .spyOn(service, 'updateCollectionTotalSize')
      .mockResolvedValue(undefined);
  });

  describe('postponeCollectionMedia', () => {
    it('pushes the deadline out by whole days and normalises addDate to midnight', async () => {
      jest.useFakeTimers().setSystemTime(new Date(2026, 6, 1, 9, 0, 0));
      try {
        const collection = createCollection({ id: 1, deleteAfterDays: 30 });
        const media = createCollectionMedia(collection, {
          id: 5,
          mediaServerId: 'item-5',
          // deliberately mid-day, to prove normalisation to midnight
          addDate: new Date(2026, 5, 24, 16, 12, 49),
        });
        collectionRepo.findOne.mockResolvedValue(collection);
        collectionMediaRepo.findOne.mockResolvedValue(media);
        const logSpy = jest
          .spyOn(service, 'addLogRecord')
          .mockResolvedValue(undefined);

        const result = await service.postponeCollectionMedia(1, 'item-5', 14);

        // The log is the caller's second step, outside the execution lock.
        expect(logSpy).not.toHaveBeenCalled();

        // June 24 + 14 days = July 8 2026, at local midnight
        expect(collectionMediaRepo.update).toHaveBeenCalledWith(5, {
          addDate: new Date(2026, 6, 8),
        });
        expect(result).toEqual({
          collectionId: 1,
          mediaServerId: 'item-5',
          addDate: new Date(2026, 6, 8),
          deleteAfterDays: 30,
          // July 8 + 30 days = Aug 7 2026
          deletionDate: new Date(2026, 7, 7),
        });
      } finally {
        jest.useRealTimers();
      }
    });

    it('counts the days from today when the deadline has already passed', async () => {
      jest.useFakeTimers().setSystemTime(new Date(2026, 6, 27, 15, 30, 0));
      try {
        const collection = createCollection({ id: 1, deleteAfterDays: 30 });
        const media = createCollectionMedia(collection, {
          id: 5,
          mediaServerId: 'item-5',
          // due on May 31, so 57 days overdue by now
          addDate: new Date(2026, 4, 1),
        });
        collectionRepo.findOne.mockResolvedValue(collection);
        collectionMediaRepo.findOne.mockResolvedValue(media);
        jest.spyOn(service, 'addLogRecord').mockResolvedValue(undefined);

        const result = await service.postponeCollectionMedia(1, 'item-5', 2);

        // Shifting the stored May 1 addDate would land the deadline back in
        // June and the next handler run would delete the item regardless.
        expect(collectionMediaRepo.update).toHaveBeenCalledWith(5, {
          addDate: new Date(2026, 5, 29),
        });
        // June 29 + 30 days = July 29, two days from today
        expect(result?.deletionDate).toEqual(new Date(2026, 6, 29));
      } finally {
        jest.useRealTimers();
      }
    });

    it('logs the resolved media title when the media server can supply it', async () => {
      const collection = createCollection({ id: 1, deleteAfterDays: 30 });
      const media = createCollectionMedia(collection, {
        id: 5,
        mediaServerId: 'item-5',
        addDate: new Date(2026, 5, 24),
      });
      collectionRepo.findOne.mockResolvedValue(collection);
      collectionMediaRepo.findOne.mockResolvedValue(media);
      mediaServer.getMetadata.mockResolvedValue({
        type: 'movie',
        title: 'Sample Movie',
      } as never);
      const logSpy = jest
        .spyOn(service, 'addLogRecord')
        .mockResolvedValue(undefined);

      await service.logPostponedCollectionMedia(1, 'item-5', 7);

      expect(logSpy).toHaveBeenCalledWith(
        collection,
        'Postponed deletion of "Sample Movie" by 7 day(s)',
        ECollectionLogType.MEDIA,
      );
    });

    it('never throws when the log record cannot be written', async () => {
      const collection = createCollection({ id: 1, deleteAfterDays: 30 });
      collectionRepo.findOne.mockResolvedValue(collection);
      jest
        .spyOn(service, 'addLogRecord')
        .mockRejectedValue(new Error('database is locked'));

      await expect(
        service.logPostponedCollectionMedia(1, 'item-5', 7),
      ).resolves.toBeUndefined();
    });

    it('resets the full window to today at midnight when days is omitted', async () => {
      jest.useFakeTimers().setSystemTime(new Date(2026, 6, 19, 15, 30, 0));
      try {
        const collection = createCollection({ id: 1, deleteAfterDays: 30 });
        const media = createCollectionMedia(collection, {
          id: 5,
          mediaServerId: 'item-5',
          addDate: new Date(2026, 4, 1),
        });
        collectionRepo.findOne.mockResolvedValue(collection);
        collectionMediaRepo.findOne.mockResolvedValue(media);

        const result = await service.postponeCollectionMedia(1, 'item-5');

        expect(collectionMediaRepo.update).toHaveBeenCalledWith(5, {
          addDate: new Date(2026, 6, 19),
        });
        expect(result?.addDate).toEqual(new Date(2026, 6, 19));
        // today + 30 days = Aug 18 2026
        expect(result?.deletionDate).toEqual(new Date(2026, 7, 18));
      } finally {
        jest.useRealTimers();
      }
    });

    it('returns undefined and does not write when the item is not in the collection', async () => {
      collectionRepo.findOne.mockResolvedValue(createCollection({ id: 1 }));
      collectionMediaRepo.findOne.mockResolvedValue(null);

      const result = await service.postponeCollectionMedia(1, 'missing', 14);

      expect(result).toBeUndefined();
      expect(collectionMediaRepo.update).not.toHaveBeenCalled();
    });
  });

  describe('removeMediaFromOtherCollections', () => {
    it('prunes the item from sibling collections, deduped and excluding the source', async () => {
      collectionMediaRepo.find.mockResolvedValue([
        { collectionId: 1, mediaServerId: 'item-1' },
        { collectionId: 2, mediaServerId: 'item-1' },
        { collectionId: 2, mediaServerId: 'item-1' },
        { collectionId: 3, mediaServerId: 'item-1' },
      ] as CollectionMedia[]);
      collectionRepo.find.mockResolvedValue([
        createCollection({ id: 2, mediaServerId: 'remote-collection-2' }),
        createCollection({ id: 3, mediaServerId: 'remote-collection-3' }),
      ] as Collection[]);

      const removeSpy = jest
        .spyOn(service as never, 'removeFromCollectionInternal')
        .mockResolvedValue(createCollection() as never);

      const pruned = await service.removeMediaFromOtherCollections('item-1', 1);

      expect(collectionMediaRepo.find).toHaveBeenCalledWith({
        where: { mediaServerId: 'item-1' },
      });
      expect(collectionRepo.find).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            id: expect.anything(),
          }),
        }),
      );
      // Collection 1 is the source (excluded); 2 (deduped to one call) and 3
      // are the siblings that still listed the now-deleted item.
      expect(mediaServer.removeBatchFromCollection).toHaveBeenCalledTimes(2);
      expect(mediaServer.removeBatchFromCollection).toHaveBeenCalledWith(
        'remote-collection-2',
        ['item-1'],
      );
      expect(mediaServer.removeBatchFromCollection).toHaveBeenCalledWith(
        'remote-collection-3',
        ['item-1'],
      );
      expect(removeSpy).toHaveBeenCalledTimes(2);
      expect(removeSpy).toHaveBeenCalledWith(
        2,
        [{ mediaServerId: 'item-1' }],
        false,
        'all',
        true,
        undefined,
      );
      expect(removeSpy).toHaveBeenCalledWith(
        3,
        [{ mediaServerId: 'item-1' }],
        false,
        'all',
        true,
        undefined,
      );
      // Returns the pruned sibling ids so the caller can suppress re-adds.
      expect(pruned).toEqual([2, 3]);
    });

    it('removes a shared media-server collection only once before pruning each local sibling', async () => {
      collectionMediaRepo.find.mockResolvedValue([
        { collectionId: 1, mediaServerId: 'item-1' },
        { collectionId: 2, mediaServerId: 'item-1' },
        { collectionId: 3, mediaServerId: 'item-1' },
      ] as CollectionMedia[]);
      collectionRepo.find.mockResolvedValue([
        createCollection({ id: 2, mediaServerId: 'shared-remote-collection' }),
        createCollection({ id: 3, mediaServerId: 'shared-remote-collection' }),
      ] as Collection[]);

      const removeSpy = jest
        .spyOn(service as never, 'removeFromCollectionInternal')
        .mockResolvedValue(createCollection() as never);

      const pruned = await service.removeMediaFromOtherCollections('item-1', 1);

      expect(mediaServer.removeBatchFromCollection).toHaveBeenCalledTimes(1);
      expect(mediaServer.removeBatchFromCollection).toHaveBeenCalledWith(
        'shared-remote-collection',
        ['item-1'],
      );
      expect(removeSpy).toHaveBeenCalledTimes(2);
      expect(pruned).toEqual([2, 3]);
    });

    it('skips local pruning when the shared media-server removal fails', async () => {
      collectionMediaRepo.find.mockResolvedValue([
        { collectionId: 1, mediaServerId: 'item-1' },
        { collectionId: 2, mediaServerId: 'item-1' },
        { collectionId: 3, mediaServerId: 'item-1' },
      ] as CollectionMedia[]);
      collectionRepo.find.mockResolvedValue([
        createCollection({ id: 2, mediaServerId: 'shared-remote-collection' }),
        createCollection({ id: 3, mediaServerId: 'shared-remote-collection' }),
      ] as Collection[]);
      mediaServer.removeBatchFromCollection.mockResolvedValue({
        refused: ['item-1'],
        unknown: [],
      });

      const removeSpy = jest
        .spyOn(service as never, 'removeFromCollectionInternal')
        .mockResolvedValue(createCollection() as never);

      await expect(
        service.removeMediaFromOtherCollections('item-1', 1),
      ).resolves.toEqual([]);

      expect(removeSpy).not.toHaveBeenCalled();
    });
  });

  // One IN list for every id would pass SQLite's 32766 parameter ceiling, and
  // the handler would act on members no rule wants (#3431).
  it('flags a long list of members in chunks', async () => {
    const ids = Array.from(
      { length: ENRICHMENT_ID_CHUNK + 1 },
      (unused, index) => `item-${index}`,
    );
    const flagged: string[] = [];
    collectionMediaRepo.update.mockImplementation(async (where, changes) => {
      const { value } = (
        where as unknown as { mediaServerId: FindOperator<string[]> }
      ).mediaServerId;
      if (value.length > ENRICHMENT_ID_CHUNK) {
        throw new Error('too many SQL variables');
      }
      if (changes.ruleEvaluationFailed) {
        flagged.push(...value);
      }
      return {} as UpdateResult;
    });

    await service.setCollectionMediaRuleEvaluationFailed(1, ids, true);

    expect(flagged).toEqual(ids);
  });

  it('persists overlay settings when creating a collection', async () => {
    const queryBuilder = {
      insert: jest.fn(),
      into: jest.fn(),
      values: jest.fn(),
      execute: jest.fn().mockResolvedValue({ generatedMaps: [{ id: 42 }] }),
    };

    queryBuilder.insert.mockReturnValue(queryBuilder);
    queryBuilder.into.mockReturnValue(queryBuilder);
    queryBuilder.values.mockReturnValue(queryBuilder);
    dataSource.createQueryBuilder.mockReturnValue(queryBuilder as any);
    collectionPosterService.loadStoredPoster.mockResolvedValue(null);

    await service.createCollection(
      createCollection({
        type: 'show',
        overlayEnabled: true,
        overlayTemplateId: 7,
        overlayScope: 'show_only',
        mediaServerId: null,
      }),
    );

    // The insert names its columns, so one left out falls back to the
    // column default without an error.
    expect(queryBuilder.values).toHaveBeenCalledWith(
      expect.arrayContaining([
        expect.objectContaining({
          overlayEnabled: true,
          overlayTemplateId: 7,
          overlayScope: 'show_only',
        }),
      ]),
    );
    expect(collectionPosterService.loadStoredPoster).toHaveBeenCalledWith(42);
    expect(collectionPosterService.pushToMediaServer).not.toHaveBeenCalled();
  });

  it('re-pushes a stored poster when creating a media-server collection', async () => {
    const queryBuilder = {
      insert: jest.fn(),
      into: jest.fn(),
      values: jest.fn(),
      execute: jest.fn().mockResolvedValue({ generatedMaps: [{ id: 42 }] }),
    };

    queryBuilder.insert.mockReturnValue(queryBuilder);
    queryBuilder.into.mockReturnValue(queryBuilder);
    queryBuilder.values.mockReturnValue(queryBuilder);
    dataSource.createQueryBuilder.mockReturnValue(queryBuilder as any);
    collectionPosterService.loadStoredPoster.mockResolvedValue({
      buffer: Buffer.from('jpeg-bytes'),
      contentType: 'image/jpeg',
    });

    await service.createCollection(
      createCollection({ mediaServerId: null }),
      false,
    );

    expect(collectionPosterService.pushToMediaServer).toHaveBeenCalledWith(
      'remote-collection',
      expect.any(Buffer),
      'image/jpeg',
    );
  });

  it('removes stored poster bytes when deleting a collection from the database', async () => {
    collectionRepo.delete.mockResolvedValue({} as any);

    await (service as any).RemoveCollectionFromDB(createCollection({ id: 77 }));

    expect(collectionPosterService.removeStoredPoster).toHaveBeenCalledWith(77);
  });

  it('still returns success when stored poster cleanup fails after the database row is deleted', async () => {
    collectionRepo.delete.mockResolvedValue({} as any);
    collectionPosterService.removeStoredPoster.mockImplementation(() => {
      throw new Error('EACCES');
    });

    await expect(
      (service as any).RemoveCollectionFromDB(createCollection({ id: 78 })),
    ).resolves.toEqual({ status: 'OK', code: 1, message: 'Success' });
  });

  // The state rows cascade away with the collection row, so a poster not
  // restored here stays overlaid with nothing left pointing at it.
  it('restores the overlays of a collection before deleting it, and deletes it either way', async () => {
    const deleteWithRevert = async (id: number, revert: Promise<unknown>) => {
      const collection = createCollection({ id, mediaServerId: null });
      collectionRepo.findOne.mockResolvedValue(collection);
      collectionRepo.delete.mockResolvedValue({} as any);
      jest
        .spyOn(service as any, 'checkAutomaticMediaServerLink')
        .mockResolvedValue(collection);
      overlayProcessor.revertCollection.mockReturnValue(revert as any);

      return service.deleteCollection(id);
    };

    expect(await deleteWithRevert(90, Promise.resolve(1))).toMatchObject({
      code: 1,
    });
    expect(overlayProcessor.revertCollection).toHaveBeenCalledWith(90);
    expect(collectionRepo.delete).toHaveBeenCalledWith(90);

    expect(
      await deleteWithRevert(91, Promise.reject(new Error('server down'))),
    ).toMatchObject({ code: 1 });
    expect(collectionRepo.delete).toHaveBeenCalledWith(91);
  });

  it('does not delete a collection when some removals fail', async () => {
    const collection = createCollection({
      id: 1,
      mediaServerId: 'remote-collection',
      manualCollection: false,
    });
    const collectionMedia = [
      createCollectionMedia(collection, { mediaServerId: 'item-1' }),
      createCollectionMedia(collection, { mediaServerId: 'item-2' }),
    ];

    collectionRepo.findOne.mockResolvedValue(collection);
    collectionMediaRepo.find.mockResolvedValue(collectionMedia);
    jest
      .spyOn(service as any, 'checkAutomaticMediaServerLink')
      .mockResolvedValue(collection);
    jest
      .spyOn(service as any, 'removeChildrenFromCollection')
      .mockResolvedValue(['item-1']);

    await service.removeFromCollection(collection.id, [
      { mediaServerId: 'item-1' },
      { mediaServerId: 'item-2' },
    ]);

    expect(mediaServer.deleteCollection).not.toHaveBeenCalled();
  });

  it('removes the *arr membership tag from items that leave the collection', async () => {
    const collection = createCollection({
      id: 1,
      mediaServerId: 'remote-collection',
      manualCollection: false,
      tagInArr: true,
    });
    const collectionMedia = [
      createCollectionMedia(collection, {
        mediaServerId: 'item-1',
        tmdbId: 101,
      }),
      createCollectionMedia(collection, { mediaServerId: 'item-2' }),
    ];

    collectionRepo.findOne.mockResolvedValue(collection);
    collectionMediaRepo.find.mockResolvedValue(collectionMedia);
    jest
      .spyOn(service as any, 'checkAutomaticMediaServerLink')
      .mockResolvedValue(collection);
    jest
      .spyOn(service as any, 'removeChildrenFromCollection')
      .mockResolvedValue(['item-1']);

    await service.removeFromCollection(collection.id, [
      { mediaServerId: 'item-1' },
      { mediaServerId: 'item-2' },
    ]);

    // Only the item that was actually removed is untagged, with its cached
    // provider ids as resolution fallbacks.
    expect(servarrTagService.syncMembershipTags).toHaveBeenCalledWith(
      collection,
      [],
      [expect.objectContaining({ mediaServerId: 'item-1', tmdbId: 101 })],
      undefined,
    );
  });

  it('treats a media server collection link as shared when another local collection points to it', async () => {
    collectionRepo.count.mockResolvedValue(1);

    await expect(
      service.isMediaServerCollectionShared(
        createCollection({
          id: 9,
          mediaServerId: 'remote-collection',
        }),
      ),
    ).resolves.toBe(true);

    expect(collectionRepo.count).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          mediaServerId: 'remote-collection',
        }),
      }),
    );
  });

  it('returns rule-owned media server ids from sibling collections sharing a media server collection', async () => {
    const collection = createCollection({
      id: 1,
      mediaServerId: 'remote-collection',
    });
    const sibling = createCollection({
      id: 2,
      mediaServerId: 'remote-collection',
    });
    collectionRepo.find.mockResolvedValue([sibling]);
    collectionMediaRepo.find.mockResolvedValue([
      createCollectionMedia(sibling, {
        mediaServerId: 'rule-owned',
        includedByRule: true,
        manualMembershipSource: null,
      }),
      createCollectionMedia(sibling, {
        mediaServerId: 'manual-only',
        includedByRule: false,
        manualMembershipSource: CollectionMediaManualMembershipSource.LOCAL,
      }),
    ]);

    const result = await service.getSiblingRuleOwnedMediaServerIds(collection);

    expect(Array.from(result)).toEqual(['rule-owned']);
  });

  // Now that a custom collection's members are no longer adopted, an automatic
  // collection can genuinely drain to zero while a custom one still points at
  // the same media server collection - and that one is the user's own.
  it('does not delete a media server collection a custom collection still points at', async () => {
    const collection = createCollection({
      id: 12,
      mediaServerId: 'remote-collection',
      manualCollection: false,
    });

    collectionRepo.findOne.mockResolvedValue(collection);
    collectionMediaRepo.find
      .mockResolvedValueOnce([
        createCollectionMedia(collection, { mediaServerId: 'item-1' }),
      ])
      .mockResolvedValue([]);
    collectionRepo.save.mockImplementation(
      async (value) => value as Collection,
    );
    // The only other collection on this media server collection is a custom
    // one, so the same-kind question answers "not shared".
    collectionRepo.count.mockResolvedValue(1);
    jest
      .spyOn(service, 'isMediaServerCollectionShared')
      .mockResolvedValue(false);
    jest
      .spyOn(service as any, 'checkAutomaticMediaServerLink')
      .mockResolvedValue(collection);
    jest
      .spyOn(service as any, 'removeChildrenFromCollection')
      .mockResolvedValue(['item-1']);

    await service.removeFromCollection(collection.id, [
      { mediaServerId: 'item-1' },
    ]);

    expect(mediaServer.deleteCollection).not.toHaveBeenCalled();
  });

  it('keeps the link when the sibling lookup fails', async () => {
    const collection = createCollection({
      id: 13,
      mediaServerId: 'remote-collection',
      manualCollection: false,
    });

    collectionRepo.findOne.mockResolvedValue(collection);
    collectionMediaRepo.find
      .mockResolvedValueOnce([
        createCollectionMedia(collection, { mediaServerId: 'item-1' }),
      ])
      .mockResolvedValue([]);
    collectionRepo.save.mockImplementation(
      async (value) => value as Collection,
    );
    collectionRepo.count.mockRejectedValue(new Error('database is locked'));
    jest
      .spyOn(service, 'isMediaServerCollectionShared')
      .mockResolvedValue(false);
    jest
      .spyOn(service as any, 'checkAutomaticMediaServerLink')
      .mockResolvedValue(collection);
    jest
      .spyOn(service as any, 'removeChildrenFromCollection')
      .mockResolvedValue(['item-1']);

    await service.removeFromCollection(collection.id, [
      { mediaServerId: 'item-1' },
    ]);

    // Unlinking on a failed lookup orphans the server collection and revokes
    // the guard for every later run.
    expect(mediaServer.deleteCollection).not.toHaveBeenCalled();
    expect(collectionRepo.save).not.toHaveBeenCalledWith(
      expect.objectContaining({ mediaServerId: null }),
    );
  });

  it('does not delete a shared media server collection when one rule empties locally', async () => {
    const collection = createCollection({
      id: 11,
      mediaServerId: 'remote-collection',
      manualCollection: false,
    });
    const collectionMedia = [
      createCollectionMedia(collection, { mediaServerId: 'item-1' }),
    ];

    collectionRepo.findOne.mockResolvedValue(collection);
    collectionMediaRepo.find
      .mockResolvedValueOnce(collectionMedia)
      .mockResolvedValue([]);
    collectionRepo.save.mockImplementation(
      async (value) => value as Collection,
    );
    jest
      .spyOn(service as any, 'checkAutomaticMediaServerLink')
      .mockResolvedValue(collection);
    jest
      .spyOn(service as any, 'removeChildrenFromCollection')
      .mockResolvedValue(['item-1']);
    jest
      .spyOn(service, 'isMediaServerCollectionLinkedElsewhere')
      .mockResolvedValue(true);

    await service.removeFromCollection(collection.id, [
      { mediaServerId: 'item-1' },
    ]);

    expect(mediaServer.deleteCollection).not.toHaveBeenCalled();
    expect(collectionRepo.save).toHaveBeenCalledWith(
      expect.objectContaining({ id: 11, mediaServerId: null }),
    );
  });

  it('keeps a shared empty automatic collection during link checks', async () => {
    const collection = createCollection({
      id: 12,
      mediaServerId: 'remote-collection',
      manualCollection: false,
      title: 'Shared Empty',
      libraryId: 'library-1',
    });

    mediaServer.getCollection.mockResolvedValue({
      id: 'remote-collection',
      title: 'Shared Empty',
      childCount: 0,
    } as any);
    mediaServer.getCollectionChildren.mockResolvedValue([]);
    collectionMediaRepo.find.mockResolvedValue([]);
    jest
      .spyOn(service, 'isMediaServerCollectionShared')
      .mockResolvedValue(true);

    const result = await service.checkAutomaticMediaServerLink(collection);

    expect(mediaServer.deleteCollection).not.toHaveBeenCalled();
    expect(result.mediaServerId).toBe('remote-collection');
  });

  // Sibling recovery after a shared-collection heal depends on this
  // clearing: the surviving rule group must drop its dead link so the
  // next add pass recreates the collection.
  it('clears the automatic link when the collection is gone and no title match exists', async () => {
    const collection = createCollection({
      id: 28,
      mediaServerId: 'deleted-remote-collection',
      manualCollection: false,
      title: 'Healed Sibling',
      libraryId: 'library-1',
    });

    mediaServer.getCollection.mockResolvedValue(undefined);
    collectionRepo.save.mockImplementation(async (c) => c as Collection);
    jest
      .spyOn(service as any, 'findMediaServerCollection')
      .mockResolvedValue(undefined);

    const result = await service.checkAutomaticMediaServerLink(collection);

    expect(result.mediaServerId).toBeNull();
    expect(collectionRepo.save).toHaveBeenCalledWith(
      expect.objectContaining({ id: 28, mediaServerId: null }),
    );
    expect(mediaServer.deleteCollection).not.toHaveBeenCalled();
  });

  // Saved, the update was answered as failed when its log write then failed.
  it('reports a saved update whose log write fails', async () => {
    const dbCollection = createCollection({ id: 37, mediaServerId: null });
    collectionRepo.findOne.mockResolvedValue(dbCollection);
    collectionRepo.save.mockImplementation(async (c) => c as Collection);
    jest
      .spyOn(service, 'addLogRecord')
      .mockRejectedValueOnce(new Error('database or disk is full'));

    const result = await service.updateCollection({
      id: 37,
      title: 'Renamed',
      type: dbCollection.type,
      libraryId: dbCollection.libraryId,
      isActive: true,
      arrAction: dbCollection.arrAction,
    });

    expect(result?.dbCollection?.title).toBe('Renamed');
  });

  // #3344 on the save path: a media server hiccup while a rule group is saved
  // must not drop the link or delete the collection either.
  it('keeps the link and skips the media server update when the save-time lookup fails', async () => {
    const dbCollection = createCollection({
      id: 32,
      mediaServerId: 'live-collection',
      manualCollection: false,
      title: 'Old Title',
      libraryId: 'library-1',
      type: 'movie',
    });

    const logQueryBuilder = {
      insert: jest.fn(),
      into: jest.fn(),
      values: jest.fn(),
      execute: jest.fn().mockResolvedValue({ generatedMaps: [{ id: 1 }] }),
    };
    logQueryBuilder.insert.mockReturnValue(logQueryBuilder);
    logQueryBuilder.into.mockReturnValue(logQueryBuilder);
    logQueryBuilder.values.mockReturnValue(logQueryBuilder);
    dataSource.createQueryBuilder.mockReturnValue(logQueryBuilder as any);

    collectionRepo.findOne.mockResolvedValue(dbCollection);
    collectionRepo.save.mockImplementation(async (c) => c as Collection);
    mediaServer.getCollection.mockRejectedValue(new Error('Plex unreachable'));

    const result = await service.updateCollection({
      ...dbCollection,
      title: 'New Title',
    });

    expect(mediaServer.updateCollection).not.toHaveBeenCalled();
    expect(mediaServer.deleteCollection).not.toHaveBeenCalled();
    expect(result?.dbCollection?.mediaServerId).toBe('live-collection');
  });

  // An unverified link cannot follow a change of collection: kept, it pointed a
  // collection made automatic at the user's own and deleted it on deactivation,
  // or sent a retargeted one's changes to the old collection.
  it.each([
    [
      'refuses a manual collection made automatic',
      { manualCollection: false },
      true,
    ],
    [
      'refuses a manual collection pointed at another one',
      { manualCollection: true, manualCollectionName: 'Other' },
      true,
    ],
    ['refuses a link given in the update', { mediaServerId: 'other' }, true],
    ['refuses a link cleared in the update', { mediaServerId: null }, true],
    ['keeps the link through an edit that leaves the flag out', {}, false],
  ])('%s when the lookup fails', async (_case, change, refused) => {
    const dbCollection = createCollection({
      id: 35,
      mediaServerId: 'user-collection',
      manualCollection: true,
      manualCollectionName: 'Favourites',
      libraryId: 'library-1',
      type: 'movie',
    });
    collectionRepo.findOne.mockResolvedValue(dbCollection);
    collectionRepo.save.mockImplementation(async (c) => c as Collection);
    jest.spyOn(service, 'addLogRecord').mockResolvedValue(undefined);
    mediaServer.getCollection.mockRejectedValue(new Error('Jellyfin 404'));

    const update = service.updateCollection({
      id: 35,
      title: 'Renamed',
      type: 'movie',
      libraryId: 'library-1',
      isActive: true,
      arrAction: dbCollection.arrAction,
      ...change,
    });

    if (refused) {
      await expect(update).rejects.toBeInstanceOf(BadGatewayException);
    } else {
      expect((await update)?.dbCollection?.mediaServerId).toBe(
        'user-collection',
      );
    }
    expect(collectionRepo.save).toHaveBeenCalledTimes(refused ? 0 : 1);
  });

  // A custom collection got the visibility options only when its rule group was
  // made with it (#4381).
  describe('visibility of a custom collection', () => {
    const customCollection = (mediaServerId: string | null) =>
      createCollection({
        id: 36,
        mediaServerId,
        manualCollection: true,
        manualCollectionName: 'Favourites',
        libraryId: 'library-1',
        type: 'movie',
        visibleOnRecommended: true,
        visibleOnHome: false,
      });
    const shown = (recommended: boolean, home: boolean) => ({
      libraryId: 'library-1',
      collectionId: 'user-collection',
      recommended,
      ownHome: home,
      sharedHome: home,
    });

    beforeEach(() => {
      mediaServer.supportsFeature.mockImplementation(
        (feature) => feature === MediaServerFeature.COLLECTION_VISIBILITY,
      );
      mediaServer.updateCollectionVisibility = jest.fn();
      collectionRepo.save.mockImplementation(async (c) => c as Collection);
      jest.spyOn(service, 'addLogRecord').mockResolvedValue(undefined);
    });

    it.each([
      {
        title: 'Favourites',
        type: 'movie' as const,
        sent: [[shown(false, true)]],
      },
      // The next run links whatever has the name and the type by then.
      { title: 'Renamed on the server', type: 'movie' as const, sent: [] },
      { title: 'Favourites', type: 'show' as const, sent: [] },
    ])('follows an edit of "$title" ($type)', async ({ sent, ...found }) => {
      collectionRepo.findOne.mockResolvedValue(
        customCollection('user-collection'),
      );
      mediaServer.getCollection.mockResolvedValue({
        id: 'user-collection',
        ...found,
      } as MediaCollection);

      // The rule editor's save names no media server collection.
      const { mediaServerId, ...edited } = customCollection('user-collection');
      const { dbCollection } = await service.updateCollection({
        ...edited,
        visibleOnRecommended: false,
        visibleOnHome: true,
      });

      expect(dbCollection.mediaServerId).toBe(mediaServerId);
      expect(mediaServer.updateCollectionVisibility.mock.calls).toEqual(sent);
      expect(mediaServer.updateCollection).not.toHaveBeenCalled();
    });

    it.each([
      // A run that waited would write its row over an edit made meanwhile.
      [null, () => new Promise<void>(() => undefined)],
      ['former-collection', () => Promise.reject(new Error('refused'))],
    ])(
      'is set once with a new link after %s, without holding the run up',
      async (former, answer) => {
        mediaServer.getCollections.mockResolvedValue([
          { id: 'user-collection', title: 'Favourites' } as MediaCollection,
        ]);
        mediaServer.updateCollectionVisibility.mockImplementation(answer);

        // Not without the link stored.
        collectionRepo.save.mockRejectedValueOnce(new Error('locked'));
        await expect(
          service.relinkManualCollection(customCollection(former)),
        ).rejects.toThrow('locked');
        expect(mediaServer.updateCollectionVisibility).not.toHaveBeenCalled();

        const linked = await service.relinkManualCollection(
          customCollection(former),
        );
        expect(collectionRepo.save).toHaveBeenLastCalledWith(
          expect.objectContaining({ mediaServerId: 'user-collection' }),
        );
        expect(collectionRepo.save).toHaveBeenCalledTimes(2);

        // Sent by the run that links it, and by no later one.
        const { calls } = mediaServer.updateCollectionVisibility.mock;
        await new Promise(setImmediate);
        expect(calls).toEqual([[shown(true, false)]]);
        await service.relinkManualCollection(linked);
        await new Promise(setImmediate);
        expect(calls).toHaveLength(1);
      },
    );
  });

  // Radarr server 2 and Sonarr server 2 are different servers, so a switch to
  // Sonarr keeps only the additional servers the update itself names.
  it.each([
    { carried: undefined, saved: null },
    { carried: [4], saved: [4] },
  ])(
    'keeps $saved as additional servers when switching *arr with $carried',
    async ({ carried, saved }) => {
      const dbCollection = createCollection({
        id: 33,
        mediaServerId: null,
        type: 'movie',
        radarrSettingsId: 1,
        additionalArrSettingsIds: [2],
      });
      collectionRepo.findOne.mockResolvedValue(dbCollection);
      collectionRepo.save.mockImplementation(async (c) => c as Collection);
      jest.spyOn(service, 'addLogRecord').mockResolvedValue(undefined);

      const result = await service.updateCollection({
        id: 33,
        title: dbCollection.title,
        type: 'show',
        libraryId: 'shows',
        isActive: true,
        arrAction: dbCollection.arrAction,
        radarrSettingsId: null,
        sonarrSettingsId: 1,
        ...(carried && { additionalArrSettingsIds: carried }),
      });

      expect(result?.dbCollection?.additionalArrSettingsIds).toEqual(saved);
    },
  );

  // Additional servers stay only while the action can use them before and
  // after the update, on the same *arr: the standalone endpoint cannot
  // reselect them, so they would act again unseen when Delete comes back.
  // Delete to Do nothing is cleared by both rules, so it needs no row.
  it.each([
    [
      'cleared by an update of a row saved with Do nothing',
      ServarrAction.DO_NOTHING,
      ServarrAction.DO_NOTHING,
      null,
    ],
    [
      'cleared when Delete comes back to a row saved with Do nothing',
      ServarrAction.DO_NOTHING,
      ServarrAction.DELETE,
      null,
    ],
    [
      'kept through an update that keeps Delete',
      ServarrAction.DELETE,
      ServarrAction.DELETE,
      [2],
    ],
  ])('additional servers are %s', async (_case, saved, arrAction, expected) => {
    const dbCollection = createCollection({
      id: 34,
      mediaServerId: null,
      type: 'movie',
      arrAction: saved,
      radarrSettingsId: 1,
      additionalArrSettingsIds: [2],
    });
    collectionRepo.findOne.mockResolvedValue(dbCollection);
    collectionRepo.save.mockImplementation(async (c) => c as Collection);
    jest.spyOn(service, 'addLogRecord').mockResolvedValue(undefined);

    const result = await service.updateCollection({
      id: 34,
      title: dbCollection.title,
      type: 'movie',
      libraryId: dbCollection.libraryId,
      isActive: true,
      arrAction,
    });

    expect(result?.dbCollection?.additionalArrSettingsIds).toEqual(expected);
  });

  // #3344: unlinking on a failed lookup orphans the real collection - the next
  // add creates a second one beside it, with the same title and the same media.
  it('keeps the automatic link when the collection cannot be verified', async () => {
    const collection = createCollection({
      id: 31,
      mediaServerId: 'live-collection',
      manualCollection: false,
      title: 'Unverifiable',
      libraryId: 'library-1',
    });

    mediaServer.getCollection.mockRejectedValue(new Error('Plex unreachable'));
    const findMediaServerCollection = jest.spyOn(
      service as any,
      'findMediaServerCollection',
    );

    const result = await service.checkAutomaticMediaServerLink(collection);

    expect(result.mediaServerId).toBe('live-collection');
    expect(findMediaServerCollection).not.toHaveBeenCalled();
    expect(collectionRepo.save).not.toHaveBeenCalled();
    expect(mediaServer.deleteCollection).not.toHaveBeenCalled();
  });

  // A transient failure to fetch the library list must not abort the reconcile
  // or mislabel the library as missing - clear the stale link with the neutral
  // auto-create message, exactly like an empty-but-valid library.
  it('treats a throwing library fetch as inconclusive and clears the link neutrally', async () => {
    const collection = createCollection({
      id: 31,
      mediaServerId: null,
      manualCollection: false,
      title: 'Transient Library Blip',
      libraryId: 'library-1',
    });

    mediaServer.getCollection.mockResolvedValue(undefined);
    mediaServer.getLibraries.mockRejectedValue(new Error('network blip'));
    collectionRepo.save.mockImplementation(async (c) => c as Collection);
    jest
      .spyOn(service as any, 'findMediaServerCollection')
      .mockResolvedValue(undefined);

    const result = await service.checkAutomaticMediaServerLink(collection);

    expect(result.mediaServerId).toBeNull();
    expect(logger.debug).not.toHaveBeenCalledWith(
      expect.stringContaining('no longer exists on the media server'),
    );
  });

  it('resyncs only items missing from a shared partially-drifted automatic collection', async () => {
    const collection = createCollection({
      id: 15,
      mediaServerId: 'remote-collection',
      manualCollection: false,
      title: 'Shared Partial Drift',
      libraryId: 'library-1',
    });

    mediaServer.getCollection.mockResolvedValue({
      id: 'remote-collection',
      title: 'Shared Partial Drift',
      childCount: 1,
    } as any);
    // Plex still has one of our items but lost the other two.
    mediaServer.getCollectionChildren.mockResolvedValue([
      { id: 'rule-owned-still-present' },
    ] as any);
    collectionMediaRepo.find.mockResolvedValue([
      createCollectionMedia(collection, {
        mediaServerId: 'rule-owned-still-present',
        includedByRule: true,
        manualMembershipSource: null,
      }),
      createCollectionMedia(collection, {
        mediaServerId: 'rule-owned-missing-1',
        includedByRule: true,
        manualMembershipSource: null,
      }),
      createCollectionMedia(collection, {
        mediaServerId: 'rule-owned-missing-2',
        includedByRule: true,
        manualMembershipSource: null,
      }),
    ]);
    jest
      .spyOn(service, 'isMediaServerCollectionShared')
      .mockResolvedValue(true);

    const result = await service.checkAutomaticMediaServerLink(collection);

    expect(mediaServer.deleteCollection).not.toHaveBeenCalled();
    expect(result.mediaServerId).toBe('remote-collection');
    expect(mediaServer.addBatchToCollection).toHaveBeenCalledWith(
      'remote-collection',
      ['rule-owned-missing-1', 'rule-owned-missing-2'],
    );
  });

  it('deletes and unlinks a shared empty automatic collection that rejects every resynced item', async () => {
    const collection = createCollection({
      id: 17,
      mediaServerId: 'remote-collection',
      manualCollection: false,
      title: 'Shared Empty Rejecting',
      libraryId: 'library-1',
    });

    mediaServer.getCollection.mockResolvedValue({
      id: 'remote-collection',
      title: 'Shared Empty Rejecting',
      childCount: 0,
    } as any);
    mediaServer.getCollectionChildren.mockResolvedValue([]);
    mediaServer.addBatchToCollection.mockResolvedValue({
      refused: ['rule-owned-1', 'rule-owned-2'],
      unknown: [],
    });
    collectionMediaRepo.find.mockResolvedValue([
      createCollectionMedia(collection, {
        mediaServerId: 'rule-owned-1',
        includedByRule: true,
        manualMembershipSource: null,
      }),
      createCollectionMedia(collection, {
        mediaServerId: 'rule-owned-2',
        includedByRule: true,
        manualMembershipSource: null,
      }),
    ]);
    collectionRepo.save.mockImplementation(async (c) => c as Collection);
    jest
      .spyOn(service, 'isMediaServerCollectionShared')
      .mockResolvedValue(true);

    const result = await service.checkAutomaticMediaServerLink(collection);

    expect(mediaServer.deleteCollection).toHaveBeenCalledWith(
      'remote-collection',
    );
    expect(result.mediaServerId).toBeNull();
  });

  it('keeps a shared empty automatic collection when only some resynced items are rejected', async () => {
    const collection = createCollection({
      id: 18,
      mediaServerId: 'remote-collection',
      manualCollection: false,
      title: 'Shared Empty Partial Reject',
      libraryId: 'library-1',
    });

    mediaServer.getCollection.mockResolvedValue({
      id: 'remote-collection',
      title: 'Shared Empty Partial Reject',
      childCount: 0,
    } as any);
    mediaServer.getCollectionChildren.mockResolvedValue([]);
    mediaServer.addBatchToCollection.mockResolvedValue({
      refused: ['rule-owned-2'],
      unknown: [],
    });
    collectionMediaRepo.find.mockResolvedValue([
      createCollectionMedia(collection, {
        mediaServerId: 'rule-owned-1',
        includedByRule: true,
        manualMembershipSource: null,
      }),
      createCollectionMedia(collection, {
        mediaServerId: 'rule-owned-2',
        includedByRule: true,
        manualMembershipSource: null,
      }),
    ]);
    jest
      .spyOn(service, 'isMediaServerCollectionShared')
      .mockResolvedValue(true);

    const result = await service.checkAutomaticMediaServerLink(collection);

    expect(mediaServer.deleteCollection).not.toHaveBeenCalled();
    expect(result.mediaServerId).toBe('remote-collection');
  });

  it('keeps the shared collection when emptiness cannot be confirmed at heal time', async () => {
    const collection = createCollection({
      id: 19,
      mediaServerId: 'remote-collection',
      manualCollection: false,
      title: 'Shared Empty Unconfirmed',
      libraryId: 'library-1',
    });

    // Link check sees the collection; the heal's verification read fails
    // (e.g. the server went unreachable), so deletion must not proceed.
    mediaServer.getCollection
      .mockResolvedValueOnce({
        id: 'remote-collection',
        title: 'Shared Empty Unconfirmed',
        childCount: 0,
      } as any)
      .mockResolvedValue(undefined);
    mediaServer.getCollectionChildren.mockResolvedValue([]);
    mediaServer.addBatchToCollection.mockResolvedValue({
      refused: ['rule-owned-1'],
      unknown: [],
    });
    collectionMediaRepo.find.mockResolvedValue([
      createCollectionMedia(collection, {
        mediaServerId: 'rule-owned-1',
        includedByRule: true,
        manualMembershipSource: null,
      }),
    ]);
    jest
      .spyOn(service, 'isMediaServerCollectionShared')
      .mockResolvedValue(true);

    const result = await service.checkAutomaticMediaServerLink(collection);

    expect(mediaServer.deleteCollection).not.toHaveBeenCalled();
    expect(result.mediaServerId).toBe('remote-collection');
  });

  // #2766 scoped the sibling lookup to automatic collections because that was
  // the report it fixed (two same-titled rule groups). A custom collection
  // sharing the same media server collection is just as foreign to this rule,
  // and adopting its members subjects them to this rule's deleteAfterDays.
  it('getSiblingRuleOwnedMediaServerIds counts a manual sibling collection too', async () => {
    const collection = createCollection({
      id: 20,
      mediaServerId: 'remote-collection',
      manualCollection: false,
    });
    const manualSibling = createCollection({
      id: 21,
      mediaServerId: 'remote-collection',
      manualCollection: true,
    });
    collectionRepo.find.mockResolvedValue([manualSibling]);
    collectionMediaRepo.find.mockResolvedValue([
      createCollectionMedia(manualSibling, {
        mediaServerId: 'owned-by-the-custom-collection',
        includedByRule: true,
        manualMembershipSource: null,
      }),
    ]);

    const result = await service.getSiblingRuleOwnedMediaServerIds(collection);

    expect(Array.from(result)).toEqual(['owned-by-the-custom-collection']);
    // The query must no longer filter siblings by kind.
    expect(collectionRepo.find).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.not.objectContaining({
          manualCollection: expect.anything(),
        }),
      }),
    );
  });

  it('getSiblingRuleOwnedMediaServerIds throws on repository failure', async () => {
    const collection = createCollection({
      id: 21,
      mediaServerId: 'remote-collection',
      manualCollection: false,
    });
    collectionRepo.find.mockRejectedValue(new Error('db down'));

    await expect(
      service.getSiblingRuleOwnedMediaServerIds(collection),
    ).rejects.toThrow('db down');
  });

  const makeRuleRemovalQb = (
    markers: { mediaServerId: string; direction?: string }[],
  ) => ({
    select: jest.fn().mockReturnThis(),
    addSelect: jest.fn().mockReturnThis(),
    where: jest.fn().mockReturnThis(),
    andWhere: jest.fn().mockReturnThis(),
    getRawMany: jest.fn().mockResolvedValue(markers),
    delete: jest.fn().mockReturnThis(),
    execute: jest.fn().mockResolvedValue({ affected: 0 }),
  });

  it('reconcileRuleRemovedOrphans skips manual collections', async () => {
    const result = await service.reconcileRuleRemovedOrphans(
      createCollection({
        id: 5,
        mediaServerId: 'coll',
        manualCollection: true,
      }),
      [{ id: 'x' }] as any,
      new Set(),
      true,
    );

    expect(result).toEqual(new Set());
    expect(ruleRemovalRepo.createQueryBuilder).not.toHaveBeenCalled();
  });

  it('reconcileRuleRemovedOrphans self-heals a lingering orphan and clears its marker once removed', async () => {
    const qb = makeRuleRemovalQb([{ mediaServerId: 'orphan' }]);
    ruleRemovalRepo.createQueryBuilder.mockReturnValue(qb as any);
    collectionMediaRepo.find.mockResolvedValue([]); // no current members
    mediaServer.removeBatchFromCollection.mockResolvedValue({
      refused: [],
      unknown: [],
    }); // removed ok

    const result = await service.reconcileRuleRemovedOrphans(
      createCollection({
        id: 5,
        mediaServerId: 'coll',
        manualCollection: false,
      }),
      [{ id: 'orphan' }] as any,
      new Set(),
      true,
    );

    expect(result).toEqual(new Set(['orphan']));
    expect(mediaServer.removeBatchFromCollection).toHaveBeenCalledWith('coll', [
      'orphan',
    ]);
    // The marker exists to retry a FAILED removal. Carrying a succeeded one
    // into the next run means a hand re-add is removed again instead of
    // adopted as the manual member #3298 says a manual re-add should produce.
    expect(qb.delete).toHaveBeenCalled();
  });

  // #3298 scoped the shared-collection protection to rule-owned sibling ids, so
  // a sibling's manual-only member was unprotected - the self-heal deleted it
  // out of the shared collection the sibling still lists it in.
  it('reconcileRuleRemovedOrphans leaves an item a sibling holds as a manual member', async () => {
    const qb = makeRuleRemovalQb([{ mediaServerId: 'sibling-manual' }]);
    ruleRemovalRepo.createQueryBuilder.mockReturnValue(qb as any);
    collectionRepo.find.mockResolvedValue([
      createCollection({ id: 9, mediaServerId: 'coll' }),
    ]);
    // Keyed on the query rather than call order: this collection has no
    // members, the sibling holds the item.
    collectionMediaRepo.find.mockImplementation(async (options?: any) =>
      options?.where?.collectionId === 5
        ? []
        : [
            createCollectionMedia(undefined, {
              collectionId: 9,
              mediaServerId: 'sibling-manual',
              isManual: true,
              includedByRule: false,
            }),
          ],
    );

    const result = await service.reconcileRuleRemovedOrphans(
      createCollection({
        id: 5,
        mediaServerId: 'coll',
        manualCollection: false,
      }),
      [{ id: 'sibling-manual' }] as any,
      new Set(), // not rule-owned by the sibling - manual only
      true,
    );

    expect(result).toEqual(new Set());
    expect(mediaServer.removeBatchFromCollection).not.toHaveBeenCalled();
  });

  it('reconcileRuleRemovedOrphans still returns the orphan when self-heal removal throws', async () => {
    const qb = makeRuleRemovalQb([{ mediaServerId: 'orphan' }]);
    ruleRemovalRepo.createQueryBuilder.mockReturnValue(qb as any);
    collectionMediaRepo.find.mockResolvedValue([]); // no current members
    // A side-effect failure must not drop orphanIds - otherwise a just-removed
    // orphan would be re-adopted as a manual member by the caller.
    mediaServer.removeBatchFromCollection.mockRejectedValue(new Error('boom'));

    const result = await service.reconcileRuleRemovedOrphans(
      createCollection({
        id: 5,
        mediaServerId: 'coll',
        manualCollection: false,
      }),
      [{ id: 'orphan' }] as any,
      new Set(),
      true,
    );

    expect(result).toEqual(new Set(['orphan']));
  });

  it('reconcileRuleRemovedOrphans does not self-heal an item that is a current member (stale marker)', async () => {
    const qb = makeRuleRemovalQb([{ mediaServerId: 'member' }]);
    ruleRemovalRepo.createQueryBuilder.mockReturnValue(qb as any);
    // The marked item is back as a collection member (a stale marker whose
    // clear-on-add didn't land): it must not be removed from the server.
    collectionMediaRepo.find.mockResolvedValue([
      { mediaServerId: 'member' },
    ] as any);

    const result = await service.reconcileRuleRemovedOrphans(
      createCollection({
        id: 5,
        mediaServerId: 'coll',
        manualCollection: false,
      }),
      [{ id: 'member' }] as any,
      new Set(),
      true,
    );

    expect(result).toEqual(new Set());
    expect(mediaServer.removeBatchFromCollection).not.toHaveBeenCalled();
    expect(qb.delete).toHaveBeenCalled(); // stale marker cleared
  });

  it('reconcileRuleRemovedOrphans holds an unconfirmed add on the server instead of removing it', async () => {
    // A rule asked for this item and the write was never answered. Plex commits
    // a write it has begun processing, so the child being present means the add
    // landed: it is ours, must not be adopted as a hand-added member, and must
    // not be taken back out from under a rule that still wants it.
    const qb = makeRuleRemovalQb([
      { mediaServerId: 'added-unconfirmed', direction: 'add' },
    ]);
    ruleRemovalRepo.createQueryBuilder.mockReturnValue(qb as any);
    collectionMediaRepo.find.mockResolvedValue([]); // no membership row yet

    const result = await service.reconcileRuleRemovedOrphans(
      createCollection({
        id: 5,
        mediaServerId: 'coll',
        manualCollection: false,
      }),
      [{ id: 'added-unconfirmed' }] as any,
      new Set(),
      true,
    );

    // Returned as an orphan purely to suppress adoption; never removed, and the
    // marker is kept until a membership row is written or the child is gone.
    expect(result).toEqual(new Set(['added-unconfirmed']));
    expect(mediaServer.removeBatchFromCollection).not.toHaveBeenCalled();
    expect(qb.delete).not.toHaveBeenCalled();
  });

  it('reconcileRuleRemovedOrphans clears an unconfirmed add whose item never arrived', async () => {
    const qb = makeRuleRemovalQb([
      { mediaServerId: 'never-landed', direction: 'add' },
    ]);
    ruleRemovalRepo.createQueryBuilder.mockReturnValue(qb as any);
    collectionMediaRepo.find.mockResolvedValue([]);

    const result = await service.reconcileRuleRemovedOrphans(
      createCollection({
        id: 5,
        mediaServerId: 'coll',
        manualCollection: false,
      }),
      [{ id: 'something-else' }] as any,
      new Set(),
      true,
    );

    expect(result).toEqual(new Set());
    expect(mediaServer.removeBatchFromCollection).not.toHaveBeenCalled();
    expect(qb.delete).toHaveBeenCalled();
  });

  it('reconcileRuleRemovedOrphans leaves a sibling-owned item in place and clears its marker', async () => {
    const qb = makeRuleRemovalQb([{ mediaServerId: 'shared' }]);
    ruleRemovalRepo.createQueryBuilder.mockReturnValue(qb as any);
    collectionMediaRepo.find.mockResolvedValue([]); // no current members

    const result = await service.reconcileRuleRemovedOrphans(
      createCollection({
        id: 5,
        mediaServerId: 'coll',
        manualCollection: false,
      }),
      [{ id: 'shared' }] as any,
      new Set(['shared']), // owned by a sibling rule group
      true,
    );

    // Not an orphan: never removed from the server, marker cleared.
    expect(result).toEqual(new Set());
    expect(mediaServer.removeBatchFromCollection).not.toHaveBeenCalled();
    expect(qb.delete).toHaveBeenCalled();
  });

  it('reconcileRuleRemovedOrphans clears the marker once the item is gone from the server', async () => {
    const qb = makeRuleRemovalQb([{ mediaServerId: 'gone' }]);
    ruleRemovalRepo.createQueryBuilder.mockReturnValue(qb as any);
    collectionMediaRepo.find.mockResolvedValue([]); // no current members

    const result = await service.reconcileRuleRemovedOrphans(
      createCollection({
        id: 5,
        mediaServerId: 'coll',
        manualCollection: false,
      }),
      [{ id: 'other' }] as any,
      new Set(),
      true,
    );

    expect(result).toEqual(new Set());
    expect(mediaServer.removeBatchFromCollection).not.toHaveBeenCalled();
    expect(qb.delete).toHaveBeenCalled();
    expect(qb.execute).toHaveBeenCalled();
  });

  it('reconcileRuleRemovedOrphans keeps a marker when the child read is not trustworthy (ambiguous empty)', async () => {
    const qb = makeRuleRemovalQb([{ mediaServerId: 'maybe-gone' }]);
    ruleRemovalRepo.createQueryBuilder.mockReturnValue(qb as any);
    collectionMediaRepo.find.mockResolvedValue([]);

    const result = await service.reconcileRuleRemovedOrphans(
      createCollection({
        id: 5,
        mediaServerId: 'coll',
        manualCollection: false,
      }),
      [] as any, // empty snapshot...
      new Set(),
      false, // ...that is NOT trustworthy (e.g. Jellyfin/Emby transient [])
    );

    // Absent under an untrustworthy read: neither self-healed nor cleared.
    expect(result).toEqual(new Set());
    expect(mediaServer.removeBatchFromCollection).not.toHaveBeenCalled();
    expect(qb.delete).not.toHaveBeenCalled();
  });

  it('isMediaServerCollectionShared filters siblings by manualCollection', async () => {
    collectionRepo.count.mockResolvedValue(0);

    await service.isMediaServerCollectionShared(
      createCollection({
        id: 22,
        mediaServerId: 'remote-collection',
        manualCollection: false,
      }),
    );

    expect(collectionRepo.count).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          manualCollection: false,
        }),
      }),
    );
  });

  it('trusts Plex metadata childCount before stale child enumeration when checking automatic links', async () => {
    const collection = createCollection({
      id: 9,
      mediaServerId: 'remote-collection',
      manualCollection: false,
      title: 'Plex Collection',
      libraryId: 'library-1',
    });

    mediaServer.getCollection.mockResolvedValue({
      id: 'remote-collection',
      title: 'Plex Collection',
      childCount: 311,
    } as any);

    const result = await service.checkAutomaticMediaServerLink(collection);

    expect(mediaServer.getCollectionChildren).not.toHaveBeenCalled();
    expect(mediaServer.deleteCollection).not.toHaveBeenCalled();
    expect(result.mediaServerId).toBe('remote-collection');
  });

  it('repopulates a drained Jellyfin automatic collection from local rule-owned items', async () => {
    settingsDataService.media_server_type = MediaServerType.JELLYFIN;
    const collection = createCollection({
      id: 40,
      mediaServerId: 'remote-collection',
      manualCollection: false,
      title: 'Jellyfin Drained',
      libraryId: 'library-1',
    });

    mediaServer.getCollection.mockResolvedValue({
      id: 'remote-collection',
      title: 'Jellyfin Drained',
      childCount: 0,
    } as any);
    mediaServer.getCollectionChildren.mockResolvedValue([]);
    collectionMediaRepo.find.mockResolvedValue([
      createCollectionMedia(collection, {
        mediaServerId: 'rule-owned-1',
        includedByRule: true,
        manualMembershipSource: null,
      }),
      createCollectionMedia(collection, {
        mediaServerId: 'rule-owned-2',
        includedByRule: true,
        manualMembershipSource: null,
      }),
      createCollectionMedia(collection, {
        mediaServerId: 'manual-only',
        includedByRule: false,
        manualMembershipSource: CollectionMediaManualMembershipSource.LOCAL,
      }),
    ]);

    const result = await service.checkAutomaticMediaServerLink(collection);

    // Empty BoxSets are not auto-deleted; repopulate in place, never delete.
    expect(mediaServer.deleteCollection).not.toHaveBeenCalled();
    expect(result.mediaServerId).toBe('remote-collection');
    expect(mediaServer.addBatchToCollection).toHaveBeenCalledWith(
      'remote-collection',
      ['rule-owned-1', 'rule-owned-2'],
    );
  });

  it('skips the drift resync and keeps the link when Jellyfin children cannot be enumerated', async () => {
    settingsDataService.media_server_type = MediaServerType.JELLYFIN;
    const collection = createCollection({
      id: 43,
      mediaServerId: 'remote-collection',
      manualCollection: false,
      title: 'Jellyfin Unreadable',
      libraryId: 'library-1',
    });

    mediaServer.getCollection.mockResolvedValue({
      id: 'remote-collection',
      title: 'Jellyfin Unreadable',
      childCount: 117,
    } as any);
    mediaServer.getCollectionChildren.mockRejectedValue(
      new Error('Request failed with status code 500'),
    );
    collectionMediaRepo.find.mockResolvedValue([
      createCollectionMedia(collection, {
        mediaServerId: 'rule-owned-1',
        includedByRule: true,
        manualMembershipSource: null,
      }),
    ]);

    const result = await service.checkAutomaticMediaServerLink(collection);

    // A failed read is not an empty BoxSet - no blind re-add, link intact.
    expect(mediaServer.addBatchToCollection).not.toHaveBeenCalled();
    expect(mediaServer.deleteCollection).not.toHaveBeenCalled();
    expect(result.mediaServerId).toBe('remote-collection');
    expect(logger.warn).toHaveBeenCalledWith(
      expect.stringContaining(
        'Could not enumerate media server collection remote-collection',
      ),
    );
  });

  it('skips the shared-collection drift resync when Plex children cannot be enumerated', async () => {
    const collection = createCollection({
      id: 17,
      mediaServerId: 'remote-collection',
      manualCollection: false,
      title: 'Shared Unreadable',
      libraryId: 'library-1',
    });

    mediaServer.getCollection.mockResolvedValue({
      id: 'remote-collection',
      title: 'Shared Unreadable',
      childCount: 3,
    } as any);
    mediaServer.getCollectionChildren.mockRejectedValue(
      new Error('Plex api communication failure'),
    );
    collectionMediaRepo.find.mockResolvedValue([
      createCollectionMedia(collection, {
        mediaServerId: 'rule-owned-1',
        includedByRule: true,
        manualMembershipSource: null,
      }),
    ]);
    jest
      .spyOn(service, 'isMediaServerCollectionShared')
      .mockResolvedValue(true);

    const result = await service.checkAutomaticMediaServerLink(collection);

    expect(mediaServer.addBatchToCollection).not.toHaveBeenCalled();
    expect(mediaServer.deleteCollection).not.toHaveBeenCalled();
    expect(result.mediaServerId).toBe('remote-collection');
  });

  it('keeps a Plex collection when both its child count and children read are inconclusive', async () => {
    const collection = createCollection({
      id: 18,
      mediaServerId: 'remote-collection',
      manualCollection: false,
      title: 'Unknown Count',
      libraryId: 'library-1',
    });

    // No usable childCount metadata, and the children read fails: the
    // empty-delete must not run on an unconfirmed 0.
    mediaServer.getCollection.mockResolvedValue({
      id: 'remote-collection',
      title: 'Unknown Count',
      childCount: undefined,
    } as any);
    mediaServer.getCollectionChildren.mockRejectedValue(
      new Error('Plex api communication failure'),
    );
    jest
      .spyOn(service, 'isMediaServerCollectionShared')
      .mockResolvedValue(false);

    const result = await service.checkAutomaticMediaServerLink(collection);

    expect(mediaServer.deleteCollection).not.toHaveBeenCalled();
    expect(result.mediaServerId).toBe('remote-collection');
  });

  it.each([{ serverType: MediaServerType.JELLYFIN, name: 'Jellyfin' }])(
    'keeps an empty $name automatic collection with no rule-owned items',
    async ({ serverType, name }) => {
      settingsDataService.media_server_type = serverType;
      const collection = createCollection({
        id: 45,
        mediaServerId: 'remote-collection',
        manualCollection: false,
        title: `${name} Empty NoLocal`,
        libraryId: 'library-1',
      });

      mediaServer.getCollection.mockResolvedValue({
        id: 'remote-collection',
        title: `${name} Empty NoLocal`,
        childCount: 0,
      } as any);
      mediaServer.getCollectionChildren.mockResolvedValue([]);
      collectionMediaRepo.find.mockResolvedValue([]);

      const result = await service.checkAutomaticMediaServerLink(collection);

      expect(result.mediaServerId).toBe('remote-collection');
      expect(mediaServer.addBatchToCollection).not.toHaveBeenCalled();
      expect(mediaServer.deleteCollection).not.toHaveBeenCalled();
    },
  );

  it('does not resync a Jellyfin collection that was only just linked by title', async () => {
    settingsDataService.media_server_type = MediaServerType.JELLYFIN;
    // mediaServerId null on entry → freshly linked this run; the server may not
    // have finished indexing, so the resync must not fire yet.
    const collection = createCollection({
      id: 43,
      mediaServerId: null,
      manualCollection: false,
      title: 'Jellyfin Fresh Link',
      libraryId: 'library-1',
    });

    collectionRepo.save.mockImplementation(async (c) => c as Collection);
    jest.spyOn(service as any, 'findMediaServerCollection').mockResolvedValue({
      id: 'remote-collection',
      title: 'Jellyfin Fresh Link',
      childCount: 0,
    });

    const result = await service.checkAutomaticMediaServerLink(collection);

    expect(result.mediaServerId).toBe('remote-collection');
    expect(mediaServer.getCollectionChildren).not.toHaveBeenCalled();
    expect(mediaServer.addBatchToCollection).not.toHaveBeenCalled();
  });

  it('rolls back a remote add when local bookkeeping fails', async () => {
    const collection = createCollection({
      id: 2,
      mediaServerId: 'remote-collection',
    });

    collectionRepo.findOne.mockResolvedValue(collection);
    collectionMediaRepo.find.mockResolvedValue([]);
    jest
      .spyOn(service as any, 'checkAutomaticMediaServerLink')
      .mockResolvedValue(collection);
    jest
      .spyOn(service as any, 'insertCollectionMediaMembership')
      .mockRejectedValue(new Error('local bookkeeping failed'));

    await service.addToCollection(collection.id, [{ mediaServerId: 'item-1' }]);

    expect(mediaServer.addBatchToCollection).toHaveBeenCalledWith(
      'remote-collection',
      ['item-1'],
    );
    expect(mediaServer.removeFromCollection).toHaveBeenCalledWith(
      'remote-collection',
      'item-1',
    );
    expect(eventEmitter.emit).not.toHaveBeenCalledWith(
      MaintainerrEvent.CollectionMedia_Added,
      expect.anything(),
    );
    expect(mediaServer.deleteCollection).not.toHaveBeenCalled();
  });

  it('emits CollectionMedia_Added only for items the media server accepted', async () => {
    const collection = createCollection({
      id: 20,
      mediaServerId: 'remote-collection',
      manualCollection: false,
      title: 'Partial Add',
    });

    collectionRepo.findOne.mockResolvedValue(collection);
    collectionMediaRepo.find.mockResolvedValue([]);
    mediaServer.addBatchToCollection.mockResolvedValue({
      refused: ['item-2'],
      unknown: [],
    });
    jest
      .spyOn(service as any, 'checkAutomaticMediaServerLink')
      .mockResolvedValue(collection);
    jest
      .spyOn(service as any, 'insertCollectionMediaMembership')
      .mockResolvedValue(undefined);

    await service.addToCollection(collection.id, [
      { mediaServerId: 'item-1' },
      { mediaServerId: 'item-2' },
    ]);

    expect(eventEmitter.emit).toHaveBeenCalledWith(
      MaintainerrEvent.CollectionMedia_Added,
      expect.objectContaining({
        mediaItems: [expect.objectContaining({ mediaServerId: 'item-1' })],
      }),
    );
    expect(mediaServer.deleteCollection).not.toHaveBeenCalled();
  });

  it('reports ids it could not add because the collection has no media server link', async () => {
    // The find-or-create above could not produce a link (an unresolvable manual
    // collection name, or a library search that threw). Nothing is written
    // locally or remotely, so an empty rejection list would report a no-op as a
    // success and close the modal on nothing.
    const collection = createCollection({
      id: 30,
      mediaServerId: null,
      manualCollection: true,
      manualCollectionName: 'Gone From The Server',
      title: 'Unlinked Collection',
    });

    collectionRepo.findOne.mockResolvedValue(collection);
    collectionMediaRepo.find.mockResolvedValue([]);
    collectionRepo.save.mockImplementation(async (c) => c as Collection);
    mediaServer.getCollections.mockResolvedValue([]);
    jest
      .spyOn(service as any, 'checkAutomaticMediaServerLink')
      .mockResolvedValue(collection);

    const result = await (service as any).addToCollectionInternal(
      collection.id,
      [{ mediaServerId: 'item-1' }],
    );

    expect(result.unlinkedIds).toEqual(['item-1']);
    expect(collectionMediaRepo.save).not.toHaveBeenCalled();
    expect(mediaServer.addBatchToCollection).not.toHaveBeenCalled();
  });

  it('heals an empty automatic collection when the media server rejects every add', async () => {
    const collection = createCollection({
      id: 21,
      mediaServerId: 'remote-collection',
      manualCollection: false,
      title: 'Rejecting Collection',
    });

    collectionRepo.findOne.mockResolvedValue(collection);
    collectionMediaRepo.find.mockResolvedValue([]);
    collectionRepo.save.mockImplementation(async (c) => c as Collection);
    mediaServer.addBatchToCollection.mockResolvedValue({
      refused: ['item-1', 'item-2'],
      unknown: [],
    });
    mediaServer.getCollection.mockResolvedValue({
      id: 'remote-collection',
      title: 'Rejecting Collection',
      childCount: 0,
    } as any);
    jest
      .spyOn(service as any, 'checkAutomaticMediaServerLink')
      .mockResolvedValue(collection);

    await service.addToCollection(collection.id, [
      { mediaServerId: 'item-1' },
      { mediaServerId: 'item-2' },
    ]);

    expect(eventEmitter.emit).not.toHaveBeenCalledWith(
      MaintainerrEvent.CollectionMedia_Added,
      expect.anything(),
    );
    expect(mediaServer.deleteCollection).toHaveBeenCalledWith(
      'remote-collection',
    );
    expect(collectionRepo.save).toHaveBeenCalledWith(
      expect.objectContaining({ id: 21, mediaServerId: null }),
    );
  });

  let outOfTime: AbortController;
  it.each([
    ['is not listed', async () => []],
    // Its group could stay linked for the others, and its next run would drop
    // the marker of the one that shows up later.
    [
      'is not listed with the others yet',
      async () => [createMediaItem({ id: 'item-1' })],
    ],
    [
      'cannot be looked up',
      async () => {
        throw new Error('timeout');
      },
    ],
    [
      'is not answered for in time',
      () => {
        setImmediate(() => outOfTime.abort());
        return new Promise<never>(() => undefined);
      },
    ],
  ])(
    'records an unconfirmed add that %s as a marker and writes no membership row',
    async (_name, children) => {
      outOfTime = new AbortController();
      jest.spyOn(AbortSignal, 'timeout').mockReturnValue(outOfTime.signal);
      mediaServer.getCollectionChildren.mockImplementation(children);
      const collection = createCollection({
        id: 24,
        mediaServerId: 'remote-collection',
        manualCollection: false,
        title: 'Slow Collection',
      });

      collectionRepo.findOne.mockResolvedValue(collection);
      collectionMediaRepo.find.mockResolvedValue([]);
      collectionRepo.save.mockImplementation(async (c) => c as Collection);
      mediaServer.addBatchToCollection.mockResolvedValue({
        refused: [],
        unknown: ['item-1', 'item-2'],
      });
      jest
        .spyOn(service as any, 'checkAutomaticMediaServerLink')
        .mockResolvedValue(collection);
      const markRuleRemoved = jest.spyOn(service, 'markRuleRemoved');

      const added = await service.addToCollection(collection.id, [
        { mediaServerId: 'item-1' },
        { mediaServerId: 'item-2' },
        { mediaServerId: 'answered' },
      ]);

      expect(added?.id).toBe(24);

      // No row: the server never confirmed it. But the attempt is recorded, so the
      // manual child import cannot read the resulting server child as a hand-add.
      expect(
        collectionMediaRepo.save.mock.calls.map(([row]) => row.mediaServerId),
      ).toEqual(['answered']);
      expect(markRuleRemoved).toHaveBeenCalledWith(
        24,
        ['item-1', 'item-2'],
        'add',
      );
      // Kept, a list from before the items show up would drop their markers.
      expect(mediaServer.getCollectionChildren).toHaveBeenCalledWith(
        'remote-collection',
        { fresh: true, abortSignal: outOfTime.signal },
      );
    },
  );

  // Its group would hold no row for it, and could give up a shared collection
  // that another group then takes the item in from as added by hand.
  it.each([
    ['by an automatic group', false, false],
    ['by a custom group', true, false],
    ['by hand', false, true],
  ])(
    'takes unanswered adds %s for answered once they are all there',
    async (_name, manualCollection, manual) => {
      const collection = createCollection({
        id: 27,
        mediaServerId: 'remote-collection',
        manualCollection,
      });
      collectionRepo.findOne.mockResolvedValue(collection);
      collectionMediaRepo.find.mockResolvedValue([]);
      mediaServer.addBatchToCollection.mockResolvedValue({
        refused: ['refused'],
        unknown: ['first', 'second'],
      });
      jest
        .spyOn(service as any, 'checkAutomaticMediaServerLink')
        .mockResolvedValue(collection);
      jest
        .spyOn(service, 'clearRuleRemovedMarker')
        .mockResolvedValue(undefined);
      const markRuleRemoved = jest.spyOn(service, 'markRuleRemoved');
      const savedIds = () =>
        collectionMediaRepo.save.mock.calls.map(([row]) => row.mediaServerId);
      // A restart during the read must find the markers, and the other's row.
      const marked = manual || manualCollection ? [] : ['first', 'second'];
      mediaServer.getCollectionChildren.mockImplementation(async () => {
        expect(markRuleRemoved.mock.calls.flatMap(([, ids]) => ids)).toEqual(
          marked,
        );
        expect(savedIds()).toEqual(['answered']);
        return ['refused', 'first', 'second'].map((id) =>
          createMediaItem({ id }),
        );
      });

      const result = await (service as any).addToCollectionInternal(
        collection.id,
        ['refused', 'first', 'answered', 'second'].map((mediaServerId) => ({
          mediaServerId,
        })),
        manual,
      );

      expect(
        collectionMediaRepo.save.mock.calls.map(([row]) => [
          row.mediaServerId,
          row.includedByRule,
          row.manualMembershipSource,
        ]),
      ).toEqual(
        ['answered', 'first', 'second'].map((id) => [
          id,
          !manual,
          manual ? CollectionMediaManualMembershipSource.LOCAL : null,
        ]),
      );
      expect(result).toMatchObject({
        serverRejectedIds: ['refused'],
        serverUnconfirmedIds: [],
        unpersistedIds: [],
      });
    },
  );

  it('does not look for adds that got an answer', async () => {
    const collection = createCollection({
      id: 28,
      mediaServerId: 'remote-collection',
      manualCollection: false,
    });
    collectionRepo.findOne.mockResolvedValue(collection);
    collectionMediaRepo.find.mockResolvedValue([]);
    mediaServer.addBatchToCollection.mockResolvedValue({
      refused: ['refused'],
      unknown: [],
    });
    jest
      .spyOn(service as any, 'checkAutomaticMediaServerLink')
      .mockResolvedValue(collection);

    await service.addToCollection(collection.id, [
      { mediaServerId: 'refused' },
      { mediaServerId: 'added' },
    ]);

    expect(mediaServer.getCollectionChildren).not.toHaveBeenCalled();
  });

  it('does not suppress adoption for a manual add the server never confirmed', async () => {
    // Adoption is what fulfils a manual add. A marker would tell the next run to
    // hold the child out of it, leaving the item on the server with no membership
    // and no rule to re-add it - the user's add silently doing nothing forever.
    const collection = createCollection({
      id: 26,
      mediaServerId: 'remote-collection',
      manualCollection: false,
      title: 'Automatic Collection',
    });

    collectionRepo.findOne.mockResolvedValue(collection);
    collectionMediaRepo.find.mockResolvedValue([]);
    collectionRepo.save.mockImplementation(async (c) => c as Collection);
    mediaServer.addBatchToCollection.mockResolvedValue({
      refused: [],
      unknown: ['item-1'],
    });
    jest
      .spyOn(service as any, 'checkAutomaticMediaServerLink')
      .mockResolvedValue(collection);
    const markRuleRemoved = jest.spyOn(service, 'markRuleRemoved');

    await service.addToCollection(
      collection.id,
      [{ mediaServerId: 'item-1' }],
      true,
    );

    expect(markRuleRemoved).not.toHaveBeenCalled();
  });

  it('does not heal an empty collection whose adds were merely unanswered', async () => {
    // An unanswered write says nothing about whether the collection can hold the
    // items, so it must not arm the delete-and-recreate heal.
    const collection = createCollection({
      id: 25,
      mediaServerId: 'remote-collection',
      manualCollection: false,
      title: 'Unanswered Collection',
    });

    collectionRepo.findOne.mockResolvedValue(collection);
    collectionMediaRepo.find.mockResolvedValue([]);
    collectionRepo.save.mockImplementation(async (c) => c as Collection);
    mediaServer.addBatchToCollection.mockResolvedValue({
      refused: [],
      unknown: ['item-1'],
    });
    mediaServer.getCollection.mockResolvedValue({
      id: 'remote-collection',
      title: 'Unanswered Collection',
      childCount: 0,
    } as any);
    jest
      .spyOn(service as any, 'checkAutomaticMediaServerLink')
      .mockResolvedValue(collection);

    await service.addToCollection(collection.id, [{ mediaServerId: 'item-1' }]);

    expect(mediaServer.deleteCollection).not.toHaveBeenCalled();
  });

  it('does not heal when the rejecting collection still has children', async () => {
    const collection = createCollection({
      id: 22,
      mediaServerId: 'remote-collection',
      manualCollection: false,
      title: 'Rejecting Populated Collection',
    });

    collectionRepo.findOne.mockResolvedValue(collection);
    collectionMediaRepo.find.mockResolvedValue([]);
    mediaServer.addBatchToCollection.mockResolvedValue({
      refused: ['item-1'],
      unknown: [],
    });
    mediaServer.getCollection.mockResolvedValue({
      id: 'remote-collection',
      title: 'Rejecting Populated Collection',
      childCount: 3,
    } as any);
    jest
      .spyOn(service as any, 'checkAutomaticMediaServerLink')
      .mockResolvedValue(collection);

    await service.addToCollection(collection.id, [{ mediaServerId: 'item-1' }]);

    expect(mediaServer.deleteCollection).not.toHaveBeenCalled();
  });

  it('does not heal on Jellyfin even when an empty collection rejects every add', async () => {
    const collection = createCollection({
      id: 26,
      mediaServerId: 'remote-collection',
      manualCollection: false,
      title: 'Rejecting Jellyfin Collection',
    });

    mediaServerFactory.getConfiguredServerType.mockResolvedValue(
      MediaServerType.JELLYFIN,
    );
    settingsDataService.media_server_type = MediaServerType.JELLYFIN;
    collectionRepo.findOne.mockResolvedValue(collection);
    collectionMediaRepo.find.mockResolvedValue([]);
    mediaServer.addBatchToCollection.mockResolvedValue({
      refused: ['item-1'],
      unknown: [],
    });
    mediaServer.getCollection.mockResolvedValue({
      id: 'remote-collection',
      title: 'Rejecting Jellyfin Collection',
      childCount: 0,
    } as any);
    jest
      .spyOn(service as any, 'checkAutomaticMediaServerLink')
      .mockResolvedValue(collection);

    await service.addToCollection(collection.id, [{ mediaServerId: 'item-1' }]);

    expect(mediaServer.deleteCollection).not.toHaveBeenCalled();
  });

  it('does not heal a manual collection that rejects every add', async () => {
    const collection = createCollection({
      id: 27,
      mediaServerId: 'remote-collection',
      manualCollection: true,
      title: 'Rejecting Manual Collection',
    });

    collectionRepo.findOne.mockResolvedValue(collection);
    collectionMediaRepo.find.mockResolvedValue([]);
    mediaServer.addBatchToCollection.mockResolvedValue({
      refused: ['item-1'],
      unknown: [],
    });
    mediaServer.getCollection.mockResolvedValue({
      id: 'remote-collection',
      title: 'Rejecting Manual Collection',
      childCount: 0,
    } as any);
    jest
      .spyOn(service as any, 'checkAutomaticMediaServerLink')
      .mockResolvedValue(collection);

    await service.addToCollection(
      collection.id,
      [{ mediaServerId: 'item-1' }],
      true,
    );

    expect(mediaServer.deleteCollection).not.toHaveBeenCalled();
  });

  it('does not heal the same collection twice without an accepted add in between', async () => {
    const collection = createCollection({
      id: 23,
      mediaServerId: 'remote-collection',
      manualCollection: false,
      title: 'Repeat Rejecting Collection',
    });

    collectionRepo.findOne.mockResolvedValue(collection);
    collectionMediaRepo.find.mockResolvedValue([]);
    collectionRepo.save.mockImplementation(async (c) => c as Collection);
    mediaServer.addBatchToCollection.mockResolvedValue({
      refused: ['item-1'],
      unknown: [],
    });
    mediaServer.getCollection.mockResolvedValue({
      id: 'remote-collection',
      title: 'Repeat Rejecting Collection',
      childCount: 0,
    } as any);
    jest
      .spyOn(service as any, 'checkAutomaticMediaServerLink')
      .mockResolvedValue(collection);

    await service.addToCollection(collection.id, [{ mediaServerId: 'item-1' }]);
    expect(mediaServer.deleteCollection).toHaveBeenCalledTimes(1);

    // Relinked to a recreated collection that also rejects everything.
    collection.mediaServerId = 'remote-collection-2';
    await service.addToCollection(collection.id, [{ mediaServerId: 'item-1' }]);

    expect(mediaServer.deleteCollection).toHaveBeenCalledTimes(1);
  });

  it('heals again once the media server has accepted adds in between', async () => {
    const collection = createCollection({
      id: 24,
      mediaServerId: 'remote-collection',
      manualCollection: false,
      title: 'Recovering Collection',
    });

    collectionRepo.findOne.mockResolvedValue(collection);
    collectionMediaRepo.find.mockResolvedValue([]);
    collectionRepo.save.mockImplementation(async (c) => c as Collection);
    mediaServer.getCollection.mockResolvedValue({
      id: 'remote-collection',
      title: 'Recovering Collection',
      childCount: 0,
    } as any);
    jest
      .spyOn(service as any, 'checkAutomaticMediaServerLink')
      .mockResolvedValue(collection);
    jest
      .spyOn(service as any, 'insertCollectionMediaMembership')
      .mockResolvedValue(undefined);

    // First pass: everything rejected → heal.
    mediaServer.addBatchToCollection.mockResolvedValueOnce({
      refused: ['item-1'],
      unknown: [],
    });
    await service.addToCollection(collection.id, [{ mediaServerId: 'item-1' }]);
    expect(mediaServer.deleteCollection).toHaveBeenCalledTimes(1);

    // Recreated collection accepts the add → guard resets.
    collection.mediaServerId = 'remote-collection-2';
    mediaServer.addBatchToCollection.mockResolvedValueOnce({
      refused: [],
      unknown: [],
    });
    await service.addToCollection(collection.id, [{ mediaServerId: 'item-1' }]);
    expect(mediaServer.deleteCollection).toHaveBeenCalledTimes(1);

    // A later total rejection may heal again.
    mediaServer.addBatchToCollection.mockResolvedValueOnce({
      refused: ['item-2'],
      unknown: [],
    });
    await service.addToCollection(collection.id, [{ mediaServerId: 'item-2' }]);
    expect(mediaServer.deleteCollection).toHaveBeenCalledTimes(2);
  });

  it('pushes a stored poster the first time a rule run creates the media-server collection', async () => {
    const collection = createCollection({
      id: 4,
      mediaServerId: null,
      manualCollection: false,
      libraryId: 'library-1',
      title: 'New Collection',
    });
    const collectionMedia = [
      createCollectionMedia(collection, { mediaServerId: 'item-1' }),
    ];

    collectionRepo.findOne.mockResolvedValue(collection);
    collectionMediaRepo.find.mockResolvedValue(collectionMedia);
    collectionRepo.save.mockResolvedValue({
      ...collection,
      mediaServerId: 'remote-collection',
    } as Collection);
    jest
      .spyOn(service as any, 'checkAutomaticMediaServerLink')
      .mockResolvedValue(collection);
    collectionPosterService.loadStoredPoster.mockResolvedValue({
      buffer: Buffer.from('jpeg-bytes'),
      contentType: 'image/jpeg',
    });

    await service.addToCollection(collection.id, []);

    expect(collectionPosterService.loadStoredPoster).toHaveBeenCalledWith(4);
    expect(collectionPosterService.pushToMediaServer).toHaveBeenCalledWith(
      'remote-collection',
      expect.any(Buffer),
      'image/jpeg',
    );
  });

  it('reuses an existing automatic media server collection before creating a new one', async () => {
    const collection = createCollection({
      id: 5,
      mediaServerId: null,
      manualCollection: false,
      libraryId: 'library-1',
      title: 'Existing Remote Collection',
    });
    const collectionMedia = [
      createCollectionMedia(collection, { mediaServerId: 'item-1' }),
    ];

    collectionRepo.findOne.mockResolvedValue(collection);
    collectionMediaRepo.find.mockResolvedValue(collectionMedia);
    collectionRepo.save.mockResolvedValue({
      ...collection,
      mediaServerId: 'remote-existing',
    } as Collection);
    jest
      .spyOn(service as any, 'checkAutomaticMediaServerLink')
      .mockResolvedValue(collection);
    jest
      .spyOn(service as any, 'findMediaServerCollection')
      .mockResolvedValue({ id: 'remote-existing' });

    await service.addToCollection(collection.id, []);

    expect(mediaServer.createCollection).not.toHaveBeenCalled();
    expect(collectionRepo.save).toHaveBeenCalledWith(
      expect.objectContaining({ mediaServerId: 'remote-existing' }),
    );
    expect(mediaServer.addBatchToCollection).toHaveBeenCalledWith(
      'remote-existing',
      ['item-1'],
    );
  });

  it('marks an existing manual item as rule-included without re-adding it to the media server', async () => {
    const collection = createCollection({
      id: 8,
      mediaServerId: 'remote-collection',
      manualCollection: false,
    });
    const existingManualItem = createCollectionMedia(collection, {
      id: 81,
      mediaServerId: 'item-1',
      includedByRule: false,
      manualMembershipSource: CollectionMediaManualMembershipSource.LOCAL,
    });

    collectionRepo.findOne.mockResolvedValue(collection);
    collectionMediaRepo.find.mockResolvedValue([existingManualItem]);
    collectionMediaRepo.save.mockImplementation(async (value) => value as any);
    jest
      .spyOn(service as any, 'checkAutomaticMediaServerLink')
      .mockResolvedValue(collection);

    await service.addToCollection(collection.id, [{ mediaServerId: 'item-1' }]);

    expect(mediaServer.addBatchToCollection).not.toHaveBeenCalled();
    expect(collectionMediaRepo.save).toHaveBeenCalledWith(
      expect.objectContaining({
        id: 81,
        mediaServerId: 'item-1',
        includedByRule: true,
        manualMembershipSource: CollectionMediaManualMembershipSource.LOCAL,
      }),
    );

    // One an automatic group's rule put there becomes a shared one as well.
    Object.assign(existingManualItem, { manualMembershipSource: 'automatic' });
    collectionMediaRepo.findOneBy.mockResolvedValue(existingManualItem);
    await service.addToCollection(collection.id, [{ mediaServerId: 'item-1' }]);
    expect(collectionMediaRepo.save).toHaveBeenLastCalledWith(
      expect.objectContaining({ manualMembershipSource: 'shared' }),
    );
  });

  it('removes only the rule membership when an item is also manually included', async () => {
    const collection = createCollection({
      id: 10,
      mediaServerId: 'remote-collection',
      manualCollection: false,
    });
    const manualAndRuleItem = createCollectionMedia(collection, {
      id: 101,
      mediaServerId: 'item-1',
      includedByRule: true,
      manualMembershipSource: CollectionMediaManualMembershipSource.LOCAL,
    });

    collectionRepo.findOne.mockResolvedValue(collection);
    collectionMediaRepo.find.mockResolvedValue([manualAndRuleItem]);
    collectionMediaRepo.save.mockImplementation(async (value) => value as any);
    jest
      .spyOn(service as any, 'checkAutomaticMediaServerLink')
      .mockResolvedValue(collection);
    const removeChildrenFromCollectionSpy = jest
      .spyOn(service as any, 'removeChildrenFromCollection')
      .mockResolvedValue([]);

    await service.removeFromCollection(
      collection.id,
      [
        {
          mediaServerId: 'item-1',
          reason: {
            type: 'media_removed_by_rule',
            data: undefined as any,
          },
        },
      ],
      'rule',
    );

    expect(removeChildrenFromCollectionSpy).not.toHaveBeenCalled();
    expect(collectionMediaRepo.save).toHaveBeenCalledWith(
      expect.objectContaining({
        id: 101,
        mediaServerId: 'item-1',
        includedByRule: false,
        manualMembershipSource: CollectionMediaManualMembershipSource.LOCAL,
      }),
    );

    // What an automatic group's rule put there is let go by the server first.
    Object.assign(manualAndRuleItem, { manualMembershipSource: 'automatic' });
    await service.removeFromCollection(
      collection.id,
      [{ mediaServerId: 'item-1' }],
      'manual',
    );
    expect(removeChildrenFromCollectionSpy).toHaveBeenCalled();
  });

  it('reconciles shared manual collections by removing bleed rows and importing true shared manual items', async () => {
    const firstCollection = createCollection({
      id: 20,
      mediaServerId: 'shared-collection',
      manualCollection: true,
      manualCollectionName: 'Shared Collection',
    });
    const secondCollection = createCollection({
      id: 21,
      mediaServerId: 'shared-collection',
      manualCollection: true,
      manualCollectionName: 'Shared Collection',
    });
    const bleedRow = createCollectionMedia(firstCollection, {
      id: 201,
      mediaServerId: 'item-owned-by-second',
      includedByRule: false,
      manualMembershipSource: CollectionMediaManualMembershipSource.LEGACY,
    });
    const secondRuleRow = createCollectionMedia(secondCollection, {
      id: 202,
      mediaServerId: 'item-owned-by-second',
      includedByRule: true,
      manualMembershipSource: null,
    });

    collectionRepo.find.mockResolvedValue([firstCollection, secondCollection]);
    collectionMediaRepo.find.mockResolvedValue([bleedRow, secondRuleRow]);
    ruleGroupRepo.find.mockResolvedValue([
      { id: 301, collectionId: 20 },
      { id: 302, collectionId: 21 },
    ] as any);
    exclusionRepo.find.mockResolvedValue([]);
    collectionMediaRepo.save.mockImplementation(async (value) => value as any);
    mediaServer.getCollectionChildren.mockResolvedValue([
      createMediaItem({ id: 'item-owned-by-second', type: 'movie' }),
      createMediaItem({ id: 'item-manual-shared', type: 'movie' }),
    ]);
    const insertCollectionMediaMembershipSpy = jest
      .spyOn(service as any, 'insertCollectionMediaMembership')
      .mockResolvedValue(undefined);
    jest
      .spyOn(service as any, 'resolveCollectionMediaArtwork')
      .mockResolvedValue({});

    await service.reconcileSharedManualCollectionState(firstCollection);

    expect(collectionMediaRepo.delete).toHaveBeenCalledWith({ id: 201 });
    expect(insertCollectionMediaMembershipSpy).toHaveBeenCalledTimes(2);
    expect(insertCollectionMediaMembershipSpy).toHaveBeenCalledWith(
      20,
      'item-manual-shared',
      {
        includedByRule: false,
        manualMembershipSource: CollectionMediaManualMembershipSource.SHARED,
      },
      { type: 'media_added_manually' },
    );
    expect(insertCollectionMediaMembershipSpy).toHaveBeenCalledWith(
      21,
      'item-manual-shared',
      {
        includedByRule: false,
        manualMembershipSource: CollectionMediaManualMembershipSource.SHARED,
      },
      { type: 'media_added_manually' },
    );
  });

  it('preserves local provenance for shared manual items while importing sibling shared rows', async () => {
    const collection = createCollection({
      id: 30,
      mediaServerId: 'shared-collection',
      manualCollection: true,
      manualCollectionName: 'Shared Collection',
    });
    const siblingCollection = createCollection({
      id: 31,
      mediaServerId: 'shared-collection',
      manualCollection: true,
      manualCollectionName: 'Shared Collection',
    });
    const localManualRow = createCollectionMedia(collection, {
      id: 301,
      mediaServerId: 'item-1',
      includedByRule: false,
      manualMembershipSource: CollectionMediaManualMembershipSource.LOCAL,
    });

    collectionRepo.find.mockResolvedValue([collection, siblingCollection]);
    collectionMediaRepo.find.mockResolvedValue([localManualRow]);
    ruleGroupRepo.find.mockResolvedValue([]);
    exclusionRepo.find.mockResolvedValue([]);
    collectionMediaRepo.save.mockImplementation(async (value) => value as any);
    mediaServer.getCollectionChildren.mockResolvedValue([
      createMediaItem({ id: 'item-1', type: 'movie' }),
    ]);
    const insertCollectionMediaMembershipSpy = jest
      .spyOn(service as any, 'insertCollectionMediaMembership')
      .mockResolvedValue(undefined);

    await service.reconcileSharedManualCollectionState(collection);

    expect(collectionMediaRepo.save).not.toHaveBeenCalledWith(
      expect.objectContaining({
        id: 301,
        manualMembershipSource: CollectionMediaManualMembershipSource.SHARED,
      }),
    );
    expect(insertCollectionMediaMembershipSpy).toHaveBeenCalledWith(
      31,
      'item-1',
      {
        includedByRule: false,
        manualMembershipSource: CollectionMediaManualMembershipSource.SHARED,
      },
      { type: 'media_added_manually' },
    );
  });

  // 45 is automatic, 46 and 47 are custom, on one media server collection.
  it("takes in what only an automatic group's rule collected as that, until it is added by hand", async () => {
    const { AUTOMATIC, LOCAL, SHARED } = CollectionMediaManualMembershipSource;
    const linked = [45, 46, 47].map((id) =>
      createCollection({
        id,
        mediaServerId: 'shared-collection',
        manualCollection: id !== 45,
      }),
    );
    const members = [
      [46, 'now-by-hand', AUTOMATIC, false],
      [47, 'now-by-hand', LOCAL, false],
      [45, 'by-rule', null, true],
      [46, 'automatic-group-left', AUTOMATIC, false],
      [45, 'by-both-rules', null, true],
      [46, 'by-both-rules', AUTOMATIC, true],
      [47, 'by-both-rules', AUTOMATIC, false],
      [45, 'by-hand', null, true],
      [47, 'by-hand', LOCAL, false],
      [46, 'postponed', AUTOMATIC, false],
      [47, 'postponed', LOCAL, false],
      [46, 'withdrawn', AUTOMATIC, false],
      [47, 'withdrawn', LOCAL, false],
      [46, 'rule-then-hand', AUTOMATIC, true],
      [47, 'rule-then-hand', LOCAL, false],
      [47, 'left-the-server', AUTOMATIC, false],
    ].map(
      ([collectionId, mediaServerId, source, includedByRule], id) =>
        ({
          id,
          collectionId,
          mediaServerId,
          manualMembershipSource: source,
          includedByRule,
          addDate: new Date(2020, 0, 1),
        }) as CollectionMedia,
    );
    // What happened to them since the reconcile read them.
    collectionMediaRepo.findOneBy.mockImplementation(async (where) => {
      const row = members[(where as CollectionMedia).id];
      if (row.mediaServerId === 'withdrawn') return null;
      return row.mediaServerId === 'postponed'
        ? ({ ...row, addDate: new Date(2100, 0, 1) } as CollectionMedia)
        : row;
    });
    collectionRepo.find.mockImplementation(async ({ where }) =>
      'id' in where ? [] : linked,
    );
    collectionMediaRepo.find.mockImplementation(async ({ where }) => {
      const { value } = (
        where as unknown as { collectionId: FindOperator<number[]> }
      ).collectionId;
      return members.filter(({ collectionId }) => value.includes(collectionId));
    });
    ruleGroupRepo.find.mockResolvedValue([]);
    ruleRemovalRepo.find.mockResolvedValue([
      { mediaServerId: 'unanswered-add' } as CollectionMediaRuleRemoval,
    ]);
    jest.spyOn(service, 'clearRuleRemovedMarker').mockResolvedValue(undefined);
    mediaServer.getCollectionChildren.mockResolvedValue(
      [...members.slice(0, -1), { mediaServerId: 'unanswered-add' }].map(
        ({ mediaServerId: id }) => createMediaItem({ id, type: 'movie' }),
      ),
    );

    // The first one refused, the others follow all the same.
    collectionMediaRepo.save.mockRejectedValueOnce(new Error('refused'));
    await service.reconcileSharedManualCollectionState(linked[1]);

    const [stored, today, later] = [
      new Date(2020, 0, 1),
      new Date(),
      new Date(2100, 0, 1),
    ].map((date) => date.toDateString());
    expect(
      collectionMediaRepo.save.mock.calls.map(([saved]) => [
        saved.collectionId,
        saved.mediaServerId,
        saved.manualMembershipSource,
        saved.includedByRule,
        new Date(saved.addDate as Date).toDateString(),
      ]),
    ).toEqual([
      [46, 'now-by-hand', SHARED, false, today],
      [46, 'by-rule', AUTOMATIC, false, today],
      [46, 'by-hand', SHARED, false, today],
      [46, 'postponed', SHARED, false, later],
      [46, 'rule-then-hand', SHARED, false, stored],
      [46, 'unanswered-add', AUTOMATIC, false, today],
      [47, 'by-rule', AUTOMATIC, false, today],
      [47, 'automatic-group-left', AUTOMATIC, false, today],
      [47, 'unanswered-add', AUTOMATIC, false, today],
    ]);
    expect(collectionMediaRepo.delete.mock.calls).toEqual([
      [{ id: members.length - 1 }],
    ]);
  });

  it('clears missing manual-only rows in shared collections instead of re-adding them to the media server', async () => {
    const collection = createCollection({
      id: 32,
      mediaServerId: 'shared-collection',
      manualCollection: true,
      manualCollectionName: 'Shared Collection',
    });
    const siblingCollection = createCollection({
      id: 33,
      mediaServerId: 'shared-collection',
      manualCollection: true,
      manualCollectionName: 'Shared Collection',
    });
    const localManualRow = createCollectionMedia(collection, {
      id: 321,
      mediaServerId: 'item-1',
      includedByRule: false,
      manualMembershipSource: CollectionMediaManualMembershipSource.LOCAL,
    });

    collectionRepo.find.mockResolvedValue([collection, siblingCollection]);
    collectionMediaRepo.find.mockResolvedValue([localManualRow]);
    ruleGroupRepo.find.mockResolvedValue([]);
    exclusionRepo.find.mockResolvedValue([]);
    mediaServer.getCollectionChildren.mockResolvedValue([]);

    await service.reconcileSharedManualCollectionState(collection);

    expect(mediaServer.addBatchToCollection).not.toHaveBeenCalled();
    expect(collectionMediaRepo.delete).toHaveBeenCalledWith({ id: 321 });
  });

  it('neither adopts nor drops a shared manual child while it is in the media server trash', async () => {
    const collection = createCollection({
      id: 36,
      mediaServerId: 'shared-collection',
      manualCollection: true,
      manualCollectionName: 'Shared Collection',
    });
    const siblingCollection = createCollection({
      id: 37,
      mediaServerId: 'shared-collection',
      manualCollection: true,
      manualCollectionName: 'Shared Collection',
    });
    const sharedRow = createCollectionMedia(collection, {
      id: 361,
      mediaServerId: 'item-held',
      includedByRule: false,
      manualMembershipSource: CollectionMediaManualMembershipSource.SHARED,
    });
    const importedRow = createCollectionMedia(collection, {
      id: 362,
      mediaServerId: 'item-imported',
      includedByRule: false,
      manualMembershipSource: CollectionMediaManualMembershipSource.LOCAL,
    });

    collectionRepo.find.mockResolvedValue([collection, siblingCollection]);
    collectionMediaRepo.find.mockResolvedValue([sharedRow, importedRow]);
    ruleGroupRepo.find.mockResolvedValue([
      { id: 361, collectionId: 36, useRules: true },
      { id: 371, collectionId: 37, useRules: true },
    ] as never);
    exclusionRepo.find.mockResolvedValue([]);
    mediaServer.getCollectionChildren.mockResolvedValue([
      createMediaItem({ id: 'item-held', type: 'movie', trashed: true }),
      createMediaItem({ id: 'item-imported', type: 'movie', trashed: true }),
      createMediaItem({ id: 'item-trashed', type: 'movie', trashed: true }),
    ]);
    const insertCollectionMediaMembershipSpy = jest
      .spyOn(service as any, 'insertCollectionMediaMembership')
      .mockResolvedValue(undefined);

    await service.reconcileSharedManualCollectionState(collection);

    expect(insertCollectionMediaMembershipSpy).not.toHaveBeenCalled();
    expect(collectionMediaRepo.delete).not.toHaveBeenCalled();
  });

  it('still shares a trashed child with a group that does not use rules', async () => {
    const withoutRules = createCollection({
      id: 38,
      mediaServerId: 'shared-collection',
      manualCollection: true,
      manualCollectionName: 'Shared Collection',
    });
    const siblingCollection = createCollection({
      id: 40,
      mediaServerId: 'shared-collection',
      manualCollection: true,
      manualCollectionName: 'Shared Collection',
    });

    collectionRepo.find.mockResolvedValue([withoutRules, siblingCollection]);
    collectionMediaRepo.find.mockResolvedValue([]);
    ruleGroupRepo.find.mockResolvedValue([
      { id: 381, collectionId: 38, useRules: false },
      { id: 401, collectionId: 40, useRules: true },
    ] as never);
    exclusionRepo.find.mockResolvedValue([]);
    mediaServer.getCollectionChildren.mockResolvedValue([
      createMediaItem({ id: 'item-trashed', type: 'movie', trashed: true }),
    ]);
    const insertCollectionMediaMembershipSpy = jest
      .spyOn(service as any, 'insertCollectionMediaMembership')
      .mockResolvedValue(undefined);

    await service.reconcileSharedManualCollectionState(withoutRules);

    expect(
      insertCollectionMediaMembershipSpy.mock.calls.map(
        ([collectionId, mediaServerId]) => `${collectionId} ${mediaServerId}`,
      ),
    ).toEqual(['38 item-trashed']);
  });

  it('asks for the trash state when the shared reconcile reads the children itself', async () => {
    const collection = createCollection({
      id: 43,
      mediaServerId: 'shared-collection',
      manualCollection: true,
      manualCollectionName: 'Shared Collection',
    });
    const siblingCollection = createCollection({
      id: 44,
      mediaServerId: 'shared-collection',
      manualCollection: true,
      manualCollectionName: 'Shared Collection',
    });
    collectionRepo.find.mockResolvedValue([collection, siblingCollection]);
    collectionMediaRepo.find.mockResolvedValue([]);
    ruleGroupRepo.find.mockResolvedValue([]);
    exclusionRepo.find.mockResolvedValue([]);
    mediaServer.getCollectionChildren.mockResolvedValue([]);

    await service.reconcileSharedManualCollectionState(collection);

    expect(mediaServer.getCollectionChildren).toHaveBeenCalledWith(
      'shared-collection',
      { trashState: true },
    );
  });

  it.each([
    {
      name: 'one the media server already lists',
      addedBefore: false,
      listedBefore: true,
      unanswered: false,
      expected: ['41 item-trashed local', '42 item-trashed shared'],
    },
    {
      name: 'one added again',
      addedBefore: true,
      listedBefore: true,
      unanswered: false,
      expected: ['41 item-trashed local', '42 item-trashed shared'],
    },
    {
      name: 'one whose add went unanswered, and that is listed late',
      addedBefore: false,
      listedBefore: false,
      unanswered: true,
      expected: ['41 item-trashed shared', '42 item-trashed shared'],
    },
  ])(
    'still shares a trashed item added by hand with the sibling collection: $name',
    async ({ addedBefore, listedBefore, unanswered, expected }) => {
      const collection = createCollection({
        id: 41,
        mediaServerId: 'shared-collection',
        manualCollection: true,
        manualCollectionName: 'Shared Collection',
      });
      const siblingCollection = createCollection({
        id: 42,
        mediaServerId: 'shared-collection',
        manualCollection: true,
        manualCollectionName: 'Shared Collection',
      });
      const trashedItem = createMediaItem({
        id: 'item-trashed',
        type: 'movie',
        trashed: true,
      });
      const rows: CollectionMedia[] = addedBefore
        ? [
            createCollectionMedia(collection, {
              id: 411,
              mediaServerId: trashedItem.id,
              includedByRule: false,
              manualMembershipSource:
                CollectionMediaManualMembershipSource.LOCAL,
            }),
          ]
        : [];

      collectionRepo.findOne.mockResolvedValue(collection);
      collectionRepo.count.mockResolvedValue(1);
      collectionRepo.find.mockResolvedValue([collection, siblingCollection]);
      collectionMediaRepo.find.mockImplementation(async () => [...rows]);
      collectionMediaRepo.save.mockImplementation(async (row) => {
        rows.push(row as CollectionMedia);
        return row as any;
      });
      ruleGroupRepo.find.mockResolvedValue([
        { id: 411, collectionId: 41, useRules: true },
        { id: 421, collectionId: 42, useRules: true },
      ] as never);
      exclusionRepo.find.mockResolvedValue([]);
      mediaServer.getCollectionChildren
        .mockResolvedValueOnce(listedBefore ? [trashedItem] : [])
        .mockResolvedValue([trashedItem]);
      if (unanswered) {
        mediaServer.getCollectionChildren.mockResolvedValueOnce([]);
      }
      mediaServer.addBatchToCollection.mockResolvedValue({
        refused: [],
        unknown: unanswered ? [trashedItem.id] : [],
      });
      jest
        .spyOn(service as any, 'checkAutomaticMediaServerLink')
        .mockResolvedValue(collection);
      jest
        .spyOn(service as any, 'resolveCollectionMediaArtwork')
        .mockResolvedValue({});
      jest
        .spyOn(service, 'clearRuleRemovedMarker')
        .mockResolvedValue(undefined);

      await service.addToCollection(
        collection.id,
        [{ mediaServerId: trashedItem.id }],
        true,
      );

      expect(
        rows.map(
          (row) =>
            `${row.collectionId} ${row.mediaServerId} ${row.manualMembershipSource}`,
        ),
      ).toEqual(expected);
    },
  );

  it('does not count an import from the media server as an add by hand', async () => {
    const collection = createCollection({
      id: 43,
      mediaServerId: 'shared-collection',
      manualCollection: true,
      manualCollectionName: 'Shared Collection',
    });
    const siblingCollection = createCollection({
      id: 44,
      mediaServerId: 'shared-collection',
      manualCollection: true,
      manualCollectionName: 'Shared Collection',
    });
    const trashedItem = createMediaItem({
      id: 'item-trashed',
      type: 'movie',
      trashed: true,
    });
    const rows: CollectionMedia[] = [];

    collectionRepo.findOne.mockResolvedValue(collection);
    collectionRepo.count.mockResolvedValue(1);
    collectionRepo.find.mockResolvedValue([collection, siblingCollection]);
    collectionMediaRepo.find.mockImplementation(async () => [...rows]);
    collectionMediaRepo.save.mockImplementation(async (row) => {
      rows.push(row as CollectionMedia);
      return row as any;
    });
    ruleGroupRepo.find.mockResolvedValue([
      { id: 431, collectionId: 43, useRules: false },
      { id: 441, collectionId: 44, useRules: true },
    ] as never);
    exclusionRepo.find.mockResolvedValue([]);
    mediaServer.getCollectionChildren.mockResolvedValue([trashedItem]);
    jest
      .spyOn(service as any, 'resolveCollectionMediaArtwork')
      .mockResolvedValue({});
    jest.spyOn(service, 'clearRuleRemovedMarker').mockResolvedValue(undefined);

    await service.syncMediaServerChildrenToCollection(collection, [
      { mediaServerId: trashedItem.id },
    ]);

    expect(
      rows.map(
        (row) =>
          `${row.collectionId} ${row.mediaServerId} ${row.manualMembershipSource}`,
      ),
    ).toEqual(['43 item-trashed local']);
  });

  it('preserves newly added local rows in shared collections when child enumeration is stale after add', async () => {
    const collection = createCollection({
      id: 34,
      mediaServerId: 'shared-collection',
      manualCollection: true,
      manualCollectionName: 'Shared Collection',
    });
    const siblingCollection = createCollection({
      id: 35,
      mediaServerId: 'shared-collection',
      manualCollection: true,
      manualCollectionName: 'Shared Collection',
    });
    const newlyAddedLocalRow = createCollectionMedia(collection, {
      id: 341,
      mediaServerId: 'item-1',
      includedByRule: false,
      manualMembershipSource: CollectionMediaManualMembershipSource.LOCAL,
    });

    collectionRepo.findOne.mockResolvedValue(collection);
    collectionRepo.count.mockResolvedValue(1);
    collectionRepo.find.mockResolvedValue([collection, siblingCollection]);
    collectionMediaRepo.find
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([newlyAddedLocalRow])
      .mockResolvedValueOnce([newlyAddedLocalRow]);
    collectionMediaRepo.save.mockImplementation(async (value) => value as any);
    mediaServer.getCollectionChildren.mockResolvedValue([]);
    jest
      .spyOn(service as any, 'checkAutomaticMediaServerLink')
      .mockResolvedValue(collection);
    jest
      .spyOn(service as any, 'resolveCollectionMediaArtwork')
      .mockResolvedValue({});

    await service.addToCollection(
      collection.id,
      [{ mediaServerId: 'item-1' }],
      true,
    );

    expect(collectionMediaRepo.delete).not.toHaveBeenCalledWith({ id: 341 });
  });

  it('passes removed ids into shared manual reconciliation after collection removal', async () => {
    const collection = createCollection({
      id: 36,
      mediaServerId: 'shared-collection',
      manualCollection: true,
      manualCollectionName: 'Shared Collection',
    });
    const currentCollectionMedia = [
      createCollectionMedia(collection, {
        mediaServerId: 'item-1',
        includedByRule: false,
        manualMembershipSource: CollectionMediaManualMembershipSource.SHARED,
      }),
    ];

    collectionRepo.findOne.mockResolvedValue(collection);
    collectionRepo.count.mockResolvedValue(1);
    collectionMediaRepo.find
      .mockResolvedValueOnce(currentCollectionMedia)
      .mockResolvedValueOnce([]);
    jest
      .spyOn(service as any, 'checkAutomaticMediaServerLink')
      .mockResolvedValue(collection);
    jest
      .spyOn(service as any, 'removeChildrenFromCollection')
      .mockResolvedValue(['item-1']);
    const reconcileSharedManualCollectionStateSpy = jest
      .spyOn(service, 'reconcileSharedManualCollectionState')
      .mockResolvedValue(undefined);

    await service.removeFromCollection(collection.id, [
      { mediaServerId: 'item-1' },
    ]);

    expect(reconcileSharedManualCollectionStateSpy).toHaveBeenCalledWith(
      collection,
      {
        removedMediaServerIds: new Set(['item-1']),
      },
    );
  });

  it('creates collections with children by adding media after collection creation', async () => {
    const collection = createCollection({
      id: 4,
      mediaServerId: null,
      manualCollection: false,
      libraryId: 'library-1',
      title: 'Collection With Children',
    });
    const media = [{ mediaServerId: 'item-1' }];

    jest.spyOn(service as any, 'addCollectionToDB').mockResolvedValue({
      id: collection.id,
      mediaServerId: 'remote-collection',
    });
    const addChildrenToCollectionSpy = jest
      .spyOn(service as any, 'addChildrenToCollection')
      .mockResolvedValue(undefined);

    await service.createCollectionWithChildren(collection, media);

    // Seeded with the first item so Emby can create it (#3075); the full set is
    // still added via the batched path below.
    expect(mediaServer.createCollection).toHaveBeenCalledWith(
      expect.objectContaining({ initialItemId: 'item-1' }),
    );
    expect(addChildrenToCollectionSpy).toHaveBeenCalledWith(
      {
        mediaServerId: 'remote-collection',
        dbId: collection.id,
        manualCollection: false,
      },
      media,
      false,
      false,
    );
  });

  it('creates the DB row only (no remote collection) when no media is provided', async () => {
    // No items to seed → the remote collection would be empty (pointless
    // everywhere, a hard 500 on Emby, #3075), so defer it to the first add.
    const collection = createCollection({
      id: 41,
      mediaServerId: null,
      manualCollection: false,
      libraryId: 'library-1',
      title: 'Empty Collection',
    });

    jest.spyOn(service as any, 'addCollectionToDB').mockResolvedValue({
      id: collection.id,
      mediaServerId: null,
    });
    const addChildrenToCollectionSpy = jest
      .spyOn(service as any, 'addChildrenToCollection')
      .mockResolvedValue(undefined);

    await service.createCollectionWithChildren(collection, []);

    expect(mediaServer.createCollection).not.toHaveBeenCalled();
    expect(addChildrenToCollectionSpy).not.toHaveBeenCalled();
  });

  it('hydrates collection media from collection children and deduplicates parent lookups', async () => {
    const collection = createCollection({
      id: 6,
      mediaServerId: 'remote-collection',
      type: 'episode',
    });
    const items = [
      createCollectionMedia(collection, { mediaServerId: 'episode-1' }),
      createCollectionMedia(collection, { mediaServerId: 'episode-2' }),
    ];
    const showMetadata = createMediaItem({
      id: 'show-1',
      type: 'show',
      title: 'Shared Show',
    });

    collectionRepo.findOne.mockResolvedValue(collection);
    mediaServer.getCollectionChildren.mockResolvedValue([
      createMediaItem({
        id: 'episode-1',
        type: 'episode',
        parentId: 'season-1',
        grandparentId: 'show-1',
        parentTitle: 'Season 1',
        grandparentTitle: undefined,
      }),
      createMediaItem({
        id: 'episode-2',
        type: 'episode',
        parentId: 'season-1',
        grandparentId: 'show-1',
        parentTitle: 'Season 1',
        grandparentTitle: undefined,
      }),
    ]);
    mediaServer.getMetadataBatch.mockImplementation(async (ids: string[]) =>
      ids.includes('show-1') ? [showMetadata] : [],
    );

    const result = await (service as any).hydrateCollectionMediaWithMetadata(
      items,
      mediaServer,
    );

    expect(mediaServer.getCollectionChildren).toHaveBeenCalledWith(
      'remote-collection',
    );
    // Two episodes of one show: the shared parent is asked for once, in one read.
    expect(mediaServer.getMetadataBatch).toHaveBeenCalledTimes(1);
    expect(mediaServer.getMetadataBatch).toHaveBeenCalledWith(['show-1']);
    expect(mediaServer.getMetadata).not.toHaveBeenCalled();
    expect(result).toHaveLength(2);
    expect(result[0].mediaData?.parentItem?.id).toBe('show-1');
    expect(result[0].mediaData?.grandparentTitle).toBe('Shared Show');
  });

  it('keeps a row whose parent the server did not answer for', async () => {
    const collection = createCollection({
      id: 32,
      mediaServerId: 'remote-collection',
      type: 'episode',
    });
    const entity = createCollectionMedia(collection, {
      mediaServerId: 'episode-1',
    });
    collectionRepo.findOne.mockResolvedValue(collection);
    mediaServer.getCollectionChildren.mockResolvedValue([
      createMediaItem({
        id: 'episode-1',
        type: 'episode',
        grandparentId: 'show-gone',
      }),
    ]);
    mediaServer.getMetadataBatch.mockResolvedValue([]);

    const result = await (service as any).hydrateCollectionMediaWithMetadata(
      [entity],
      mediaServer,
    );

    expect(result).toHaveLength(1);
    expect(result[0].mediaData?.parentItem).toBeUndefined();
    expect(logger.debug).toHaveBeenCalledWith(
      'No metadata for 1 of 1 collection media parents',
    );
  });

  it('hydrates only the requested page after sorting collection media', async () => {
    const collection = createCollection({
      id: 7,
      mediaServerId: 'remote-collection',
      type: 'episode',
    });
    const firstEntity = createCollectionMedia(collection, {
      mediaServerId: 'episode-1',
    });
    const secondEntity = createCollectionMedia(collection, {
      mediaServerId: 'episode-2',
    });
    const thirdEntity = createCollectionMedia(collection, {
      mediaServerId: 'episode-3',
    });
    const entities = [firstEntity, secondEntity, thirdEntity];
    const metadataByMediaServerId = new Map([
      ['episode-1', createMediaItem({ id: 'episode-1', title: 'Zulu' })],
      ['episode-2', createMediaItem({ id: 'episode-2', title: 'Alpha' })],
      ['episode-3', createMediaItem({ id: 'episode-3', title: 'Bravo' })],
    ]);
    const hydratedPage = [
      {
        ...secondEntity,
        mediaData: metadataByMediaServerId.get('episode-2')!,
      },
      {
        ...thirdEntity,
        mediaData: metadataByMediaServerId.get('episode-3')!,
      },
    ];
    const queryBuilder = {
      where: jest.fn().mockReturnThis(),
      getCount: jest.fn().mockResolvedValue(entities.length),
      clone: jest.fn(),
    };
    const cloneBuilder = {
      orderBy: jest.fn().mockReturnThis(),
      addOrderBy: jest.fn().mockReturnThis(),
      getRawAndEntities: jest.fn().mockResolvedValue({ entities }),
    };

    queryBuilder.clone.mockReturnValue(cloneBuilder);
    collectionMediaRepo.createQueryBuilder.mockReturnValue(queryBuilder as any);

    const metadataSpy = jest
      .spyOn(service as any, 'getCollectionMediaMetadata')
      .mockResolvedValue(metadataByMediaServerId);
    const hydrateSpy = jest
      .spyOn(service as any, 'hydrateCollectionMediaWithMetadata')
      .mockResolvedValue(hydratedPage);

    const result = await (
      service as any
    ).getCollectionMediaWithServerDataAndPaging(collection.id, {
      size: 2,
      sort: 'title',
      sortOrder: 'asc',
    });

    expect(metadataSpy).toHaveBeenCalledWith(entities, mediaServer);
    expect(hydrateSpy).toHaveBeenCalledWith(
      [secondEntity, thirdEntity],
      mediaServer,
      metadataByMediaServerId,
    );
    expect(result).toEqual({
      totalSize: entities.length,
      items: hydratedPage,
    });
  });

  it('sorts addedAt by the library date, not by when the item joined the collection', async () => {
    // Both read as "date added": collection_media.addDate feeds the SQL fast
    // path, MediaItem.addedAt is the media server's own timestamp.
    const collection = createCollection({
      id: 8,
      mediaServerId: 'remote-collection',
      type: 'movie',
    });
    const joinedFirst = createCollectionMedia(collection, {
      mediaServerId: 'joined-first',
      addDate: new Date('2024-01-01T10:00:00Z'),
    });
    const joinedLast = createCollectionMedia(collection, {
      mediaServerId: 'joined-last',
      addDate: new Date('2024-02-01T10:00:00Z'),
    });
    const entities = [joinedLast, joinedFirst];
    const metadataByMediaServerId = new Map([
      [
        'joined-first',
        createMediaItem({
          id: 'joined-first',
          addedAt: new Date('2020-06-01T00:00:00Z'),
        }),
      ],
      [
        'joined-last',
        createMediaItem({
          id: 'joined-last',
          addedAt: new Date('2010-06-01T00:00:00Z'),
        }),
      ],
    ]);
    const queryBuilder = {
      where: jest.fn().mockReturnThis(),
      getCount: jest.fn().mockResolvedValue(entities.length),
      clone: jest.fn(),
    };
    const cloneBuilder = {
      orderBy: jest.fn().mockReturnThis(),
      addOrderBy: jest.fn().mockReturnThis(),
      getRawAndEntities: jest.fn().mockResolvedValue({ entities }),
    };

    queryBuilder.clone.mockReturnValue(cloneBuilder);
    collectionMediaRepo.createQueryBuilder.mockReturnValue(queryBuilder as any);
    jest
      .spyOn(service as any, 'getCollectionMediaMetadata')
      .mockResolvedValue(metadataByMediaServerId);
    const hydrateSpy = jest
      .spyOn(service as any, 'hydrateCollectionMediaWithMetadata')
      .mockResolvedValue([]);

    await (service as any).getCollectionMediaWithServerDataAndPaging(
      collection.id,
      { sort: 'addedAt', sortOrder: 'desc' },
    );

    // Newest library addition first, although it joined the collection first.
    expect(hydrateSpy).toHaveBeenCalledWith(
      [joinedFirst, joinedLast],
      mediaServer,
      metadataByMediaServerId,
    );
  });

  it('paginates deleteSoonest at the SQL level by collection_media.addDate', async () => {
    // `deleteSoonest` is equivalent to ordering by `collection_media.addDate`
    // because `deleteAfterDays` is constant across a collection. SQL does the
    // pagination so we don't have to hydrate every row in the collection
    // before slicing - critical for collections with hundreds of items where
    // hydrating all rows would block the UI for minutes.
    const collection = createCollection({
      id: 9,
      mediaServerId: 'remote-collection',
      type: 'movie',
    });
    const leavesSoonest = createCollectionMedia(collection, {
      mediaServerId: 'leaves-soonest',
      addDate: new Date('2024-01-01T10:00:00Z'),
    });
    const leavesMiddle = createCollectionMedia(collection, {
      mediaServerId: 'leaves-middle',
      addDate: new Date('2024-01-15T10:00:00Z'),
    });
    const sqlPagedEntities = [leavesSoonest, leavesMiddle];
    const queryBuilder = {
      where: jest.fn().mockReturnThis(),
      getCount: jest.fn().mockResolvedValue(3),
      clone: jest.fn(),
    };
    const cloneBuilder = {
      orderBy: jest.fn().mockReturnThis(),
      addOrderBy: jest.fn().mockReturnThis(),
      skip: jest.fn().mockReturnThis(),
      take: jest.fn().mockReturnThis(),
      getRawAndEntities: jest
        .fn()
        .mockResolvedValue({ entities: sqlPagedEntities }),
    };
    queryBuilder.clone.mockReturnValue(cloneBuilder);
    collectionMediaRepo.createQueryBuilder.mockReturnValue(queryBuilder as any);

    const hydrateSpy = jest
      .spyOn(service as any, 'hydrateCollectionMediaWithMetadata')
      .mockImplementation(async (page) => page as any);

    await service.getCollectionMediaWithServerDataAndPaging(collection.id, {
      sort: 'deleteSoonest',
      sortOrder: 'asc',
      offset: 0,
      size: 2,
    });

    expect(cloneBuilder.orderBy).toHaveBeenCalledWith(
      'collection_media.addDate',
      'ASC',
    );
    expect(cloneBuilder.addOrderBy).toHaveBeenCalledWith(
      'collection_media.id',
      'ASC',
    );
    expect(cloneBuilder.skip).toHaveBeenCalledWith(0);
    expect(cloneBuilder.take).toHaveBeenCalledWith(2);
    expect(hydrateSpy).toHaveBeenCalledWith(sqlPagedEntities, mediaServer);
  });

  it('uses the sortable entity count for sorted collection media totals', async () => {
    const collection = createCollection({
      id: 8,
      mediaServerId: 'remote-collection',
      type: 'episode',
    });
    const firstEntity = createCollectionMedia(collection, {
      mediaServerId: 'episode-1',
    });
    const secondEntity = createCollectionMedia(collection, {
      mediaServerId: 'episode-2',
    });
    const missingEntity = createCollectionMedia(collection, {
      mediaServerId: 'episode-missing',
    });
    const entities = [firstEntity, secondEntity, missingEntity];
    const metadataByMediaServerId = new Map([
      ['episode-1', createMediaItem({ id: 'episode-1', title: 'Zulu' })],
      ['episode-2', createMediaItem({ id: 'episode-2', title: 'Alpha' })],
    ]);
    const hydratedPage = [
      {
        ...secondEntity,
        mediaData: metadataByMediaServerId.get('episode-2')!,
      },
      {
        ...firstEntity,
        mediaData: metadataByMediaServerId.get('episode-1')!,
      },
    ];
    const queryBuilder = {
      where: jest.fn().mockReturnThis(),
      getCount: jest.fn().mockResolvedValue(entities.length),
      clone: jest.fn(),
    };
    const cloneBuilder = {
      orderBy: jest.fn().mockReturnThis(),
      addOrderBy: jest.fn().mockReturnThis(),
      getRawAndEntities: jest.fn().mockResolvedValue({ entities }),
    };

    queryBuilder.clone.mockReturnValue(cloneBuilder);
    collectionMediaRepo.createQueryBuilder.mockReturnValue(queryBuilder as any);

    jest
      .spyOn(service as any, 'getCollectionMediaMetadata')
      .mockResolvedValue(metadataByMediaServerId);
    jest
      .spyOn(service as any, 'hydrateCollectionMediaWithMetadata')
      .mockResolvedValue(hydratedPage);

    const result = await (
      service as any
    ).getCollectionMediaWithServerDataAndPaging(collection.id, {
      size: 2,
      sort: 'title',
      sortOrder: 'asc',
    });

    expect(result).toEqual({
      totalSize: 2,
      items: hydratedPage,
    });
  });

  // Without the status lookup these had nothing to order by at all.
  it.each(['manual', 'excluded'] as const)(
    'orders a %s sort by state the media server does not report',
    async (sort) => {
      const collection = createCollection({
        id: 12,
        mediaServerId: 'remote-collection',
        type: 'movie',
      });
      const ruleEntity = createCollectionMedia(collection, {
        mediaServerId: 'movie-rule',
      });
      const manualEntity = createCollectionMedia(collection, {
        mediaServerId: 'movie-manual',
      });
      const entities = [ruleEntity, manualEntity];
      const metadataByMediaServerId = new Map([
        ['movie-rule', createMediaItem({ id: 'movie-rule', title: 'Alpha' })],
        [
          'movie-manual',
          createMediaItem({ id: 'movie-manual', title: 'Zulu' }),
        ],
      ]);
      const queryBuilder = {
        where: jest.fn().mockReturnThis(),
        getCount: jest.fn().mockResolvedValue(entities.length),
        clone: jest.fn(),
      };
      const cloneBuilder = {
        orderBy: jest.fn().mockReturnThis(),
        addOrderBy: jest.fn().mockReturnThis(),
        getRawAndEntities: jest.fn().mockResolvedValue({ entities }),
      };
      queryBuilder.clone.mockReturnValue(cloneBuilder);
      collectionMediaRepo.createQueryBuilder.mockReturnValue(
        queryBuilder as any,
      );
      jest
        .spyOn(service as any, 'getCollectionMediaMetadata')
        .mockResolvedValue(metadataByMediaServerId);
      const hydrateSpy = jest
        .spyOn(service as any, 'hydrateCollectionMediaWithMetadata')
        .mockImplementation(async (page) => page as any);
      mediaItemEnrichmentService.enrichItems.mockImplementation(async (items) =>
        items.map((item) =>
          item.id === 'movie-manual'
            ? { ...item, maintainerrIsManual: true, maintainerrExclusionId: 7 }
            : item,
        ),
      );

      await (service as any).getCollectionMediaWithServerDataAndPaging(
        collection.id,
        { size: 2, sort, sortOrder: 'desc' },
      );

      expect(mediaItemEnrichmentService.enrichItems).toHaveBeenCalled();
      // Zulu sorts last by title, so leading means the state decided the order.
      expect(hydrateSpy.mock.calls[0][0]).toEqual([manualEntity, ruleEntity]);
      // The state is for comparing only: which fields the response carries must
      // not depend on how it was sorted.
      expect(hydrateSpy.mock.calls[0][2]).toBe(metadataByMediaServerId);
      expect(metadataByMediaServerId.get('movie-manual')).not.toHaveProperty(
        'maintainerrIsManual',
      );
    },
  );

  describe('sorted by Tracearr', () => {
    const pages = [
      ['media', 'getCollectionMediaWithServerDataAndPaging'],
      ['exclusions', 'getCollectionExclusionsWithServerDataAndPaging'],
    ] as const;
    const played = {
      often: { tracearrPlays: 9, tracearrWatchTimeMs: 90 },
      long: { tracearrPlays: 1, tracearrWatchTimeMs: 6000 },
    };

    beforeEach(() => {
      // By title in neither order what the two totals give.
      const items = [
        ['unknown', 'B'],
        ['long', 'C'],
        ['often', 'A'],
      ].map(([id, title]) => createMediaItem({ id, type: 'movie', title }));
      const entities = items.map(({ id }, index) => ({
        id: index + 1,
        mediaServerId: id,
        type: 'movie',
      }));
      const queryBuilder: any = {
        getCount: jest.fn().mockResolvedValue(entities.length),
        getRawAndEntities: jest.fn().mockResolvedValue({ entities }),
      };
      for (const step of ['where', 'andWhere', 'orderBy', 'addOrderBy']) {
        queryBuilder[step] = jest.fn().mockReturnValue(queryBuilder);
      }
      queryBuilder.clone = jest.fn().mockReturnValue(queryBuilder);
      collectionMediaRepo.createQueryBuilder.mockReturnValue(queryBuilder);
      exclusionRepo.createQueryBuilder.mockReturnValue(queryBuilder);
      ruleGroupRepo.findOne.mockResolvedValue({
        id: 10,
        dataType: 'movie',
      } as RuleGroup);
      mediaServer.getMetadataBatch.mockResolvedValue(items);
    });

    it.each(
      pages.flatMap(([page, read]) => [
        [page, 'tracearrPlays', read, ['often', 'long', 'unknown']] as const,
        [
          page,
          'tracearrWatchTime',
          read,
          ['long', 'often', 'unknown'],
        ] as const,
      ]),
    )("sorts a collection's %s by %s", async (_, sort, read, expected) => {
      tracearrApi.withPlayTotals.mockImplementation(async (items) =>
        items.map((item) => ({ ...item, ...played[item.id] })),
      );

      const page = await service[read](22, { sort, sortOrder: 'desc' });

      expect(page.items.map((item) => item.mediaServerId)).toEqual(expected);
    });

    // An empty page would end the list without a word.
    it.each(pages)(
      "fails for a collection's %s without a history",
      async (_, read) => {
        tracearrApi.withPlayTotals.mockRejectedValue(new BadGatewayException());

        await expect(
          service[read](22, { sort: 'tracearrPlays', sortOrder: 'desc' }),
        ).rejects.toThrow(BadGatewayException);
      },
    );
  });

  it('uses hydrated exclusion count for sorted exclusion totals', async () => {
    const exclusions = [
      {
        id: 1,
        mediaServerId: 'show-1',
        ruleGroupId: 10,
        type: 'show',
        mediaData: createMediaItem({ id: 'show-1', title: 'Zulu' }),
      },
      {
        id: 2,
        mediaServerId: 'show-2',
        ruleGroupId: null,
        type: 'show',
        mediaData: createMediaItem({ id: 'show-2', title: 'Alpha' }),
      },
    ] as Exclusion[];
    const allEntities = [
      { id: 1, mediaServerId: 'show-1', ruleGroupId: 10, type: 'show' },
      { id: 2, mediaServerId: 'show-2', ruleGroupId: null, type: 'show' },
      {
        id: 3,
        mediaServerId: 'show-missing',
        ruleGroupId: 10,
        type: 'show',
      },
    ] as Exclusion[];
    const queryBuilder = {
      where: jest.fn().mockReturnThis(),
      andWhere: jest.fn().mockReturnThis(),
      orderBy: jest.fn().mockReturnThis(),
      getCount: jest.fn().mockResolvedValue(allEntities.length),
      clone: jest.fn(),
    };
    const cloneBuilder = {
      orderBy: jest.fn().mockReturnThis(),
      getRawAndEntities: jest.fn().mockResolvedValue({ entities: allEntities }),
    };

    ruleGroupRepo.findOne.mockResolvedValue({
      id: 10,
      dataType: 'show',
    } as RuleGroup);
    queryBuilder.clone.mockReturnValue(cloneBuilder);
    exclusionRepo.createQueryBuilder.mockReturnValue(queryBuilder as any);
    jest
      .spyOn(service as any, 'hydrateExclusionsWithMetadata')
      .mockResolvedValue(exclusions);

    const result = await service.getCollectionExclusionsWithServerDataAndPaging(
      22,
      {
        size: 2,
        sort: 'title',
        sortOrder: 'asc',
      },
    );

    expect(result?.totalSize).toBe(exclusions.length);
    expect(result?.items.map((item) => item.mediaServerId)).toEqual([
      'show-2',
      'show-1',
    ]);
  });

  // #4255: an exclusion whose movie is gone is listed, so it can be removed.
  it('lists an exclusion the server no longer answers for, after the sorted ones', async () => {
    const entities = [
      { id: 2, mediaServerId: 'gone', ruleGroupId: null, type: 'movie' },
      { id: 1, mediaServerId: 'movie-1', ruleGroupId: 10, type: 'movie' },
    ] as Exclusion[];
    const queryBuilder = {
      where: jest.fn().mockReturnThis(),
      andWhere: jest.fn().mockReturnThis(),
      orderBy: jest.fn().mockReturnThis(),
      getCount: jest.fn().mockResolvedValue(entities.length),
      clone: jest.fn().mockReturnValue({
        orderBy: jest.fn().mockReturnThis(),
        getRawAndEntities: jest.fn().mockResolvedValue({ entities }),
      }),
    };
    ruleGroupRepo.findOne.mockResolvedValue({
      id: 10,
      dataType: 'movie',
    } as RuleGroup);
    exclusionRepo.createQueryBuilder.mockReturnValue(
      queryBuilder as unknown as SelectQueryBuilder<Exclusion>,
    );
    mediaServer.getMetadataBatch.mockResolvedValue([
      createMediaItem({ id: 'movie-1', type: 'movie', title: 'Alpha' }),
    ]);

    const result = await service.getCollectionExclusionsWithServerDataAndPaging(
      22,
      { sort: 'title', sortOrder: 'asc' },
    );

    expect(result?.totalSize).toBe(2);
    expect(
      result?.items.map((item) => [item.mediaServerId, item.mediaData?.title]),
    ).toEqual([
      ['movie-1', 'Alpha'],
      ['gone', undefined],
    ]);
  });

  it('returns full collection media for the explicit overlay data endpoint', async () => {
    const firstCollection = createCollection({ id: 1, title: 'First' });
    const secondCollection = createCollection({ id: 2, title: 'Second' });
    const firstCollectionMedia = [
      createCollectionMedia(firstCollection, { mediaServerId: 'item-1' }),
      createCollectionMedia(firstCollection, { mediaServerId: 'item-2' }),
    ];
    const secondCollectionMedia = [
      createCollectionMedia(secondCollection, { mediaServerId: 'item-3' }),
    ];

    collectionRepo.find.mockResolvedValue([
      firstCollection as Collection,
      secondCollection as Collection,
    ]);
    collectionMediaRepo.find.mockResolvedValue([
      ...firstCollectionMedia,
      ...secondCollectionMedia,
    ]);

    const result = await service.getCollectionsForOverlayData(
      undefined,
      undefined,
    );

    expect(collectionMediaRepo.find).toHaveBeenCalledWith({
      where: { collectionId: expect.anything() },
      order: {
        collectionId: 'ASC',
        addDate: 'DESC',
        id: 'DESC',
      },
    });
    expect(result).toEqual([
      expect.objectContaining({
        id: firstCollection.id,
        media: firstCollectionMedia,
        mediaCount: firstCollectionMedia.length,
      }),
      expect.objectContaining({
        id: secondCollection.id,
        media: secondCollectionMedia,
        mediaCount: secondCollectionMedia.length,
      }),
    ]);
  });

  it('enriches collection previews with fallback artwork when stored poster data is missing', async () => {
    const previewQueryBuilder = {
      select: jest.fn().mockReturnThis(),
      addSelect: jest.fn().mockReturnThis(),
      from: jest.fn().mockReturnThis(),
      where: jest.fn().mockReturnThis(),
      orderBy: jest.fn().mockReturnThis(),
      addOrderBy: jest.fn().mockReturnThis(),
      getRawMany: jest.fn().mockResolvedValue([
        {
          id: '10',
          collectionId: '1',
          mediaServerId: 'item-1',
          tmdbId: null,
          tvdbId: null,
          addDate: new Date().toISOString(),
          image_path: null,
          includedByRule: 1,
          manualMembershipSource: null,
          rowNumber: 1,
        },
      ]),
    };

    dataSource.createQueryBuilder.mockReturnValue(previewQueryBuilder as any);
    mediaServer.getMetadata.mockResolvedValue(
      createMediaItem({
        id: 'item-1',
        type: 'movie',
        providerIds: { tmdb: ['123'] },
      }),
    );
    metadataService.resolveIdsFromHierarchyMediaItem.mockResolvedValue({
      tmdb: 123,
      type: 'movie',
    } as any);
    metadataService.getDetails.mockResolvedValue({
      externalIds: { tmdb: 123 },
      posterUrl: 'https://image.example/poster.jpg',
    } as any);

    const result = await (service as any).getCollectionPreviewMedia([1]);

    expect(mediaServer.getMetadata).toHaveBeenCalledWith('item-1');
    expect(
      metadataService.resolveIdsFromHierarchyMediaItem,
    ).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'item-1' }),
      undefined,
      'item-1',
    );
    expect(result.get(1)).toEqual([
      expect.objectContaining({
        mediaServerId: 'item-1',
        tmdbId: 123,
        image_path: 'https://image.example/poster.jpg',
      }),
    ]);
  });

  it('clears stale mediaServerId when getCollectionChildren throws and getCollection confirms deletion', async () => {
    const collection = createCollection({
      id: 10,
      mediaServerId: 'deleted-jellyfin-collection',
      type: 'movie',
    });
    const items = [
      createCollectionMedia(collection, { mediaServerId: 'movie-1' }),
    ];

    collectionRepo.findOne.mockResolvedValue(collection);
    collectionRepo.save.mockImplementation(async (c) => c as Collection);
    mediaServer.getCollectionChildren.mockRejectedValue(
      new Error('Request failed with status code 400'),
    );
    // getCollection confirms the collection is truly gone
    mediaServer.getCollection.mockResolvedValue(undefined);
    mediaServer.getMetadataBatch.mockResolvedValue([
      createMediaItem({ id: 'movie-1', title: 'Fallback Movie' }),
    ]);

    const result = await (service as any).hydrateCollectionMediaWithMetadata(
      items,
      mediaServer,
    );

    expect(mediaServer.getCollection).toHaveBeenCalledWith(
      'deleted-jellyfin-collection',
      true,
    );
    expect(collectionRepo.save).toHaveBeenCalledWith(
      expect.objectContaining({ mediaServerId: null }),
    );
    // The batched fallback read still answers for the row
    expect(mediaServer.getMetadataBatch).toHaveBeenCalledWith(['movie-1']);
    expect(result).toHaveLength(1);
    expect(result[0].mediaData?.title).toBe('Fallback Movie');
  });

  it('keeps mediaServerId when getCollectionChildren throws but getCollection confirms collection exists', async () => {
    const collection = createCollection({
      id: 11,
      mediaServerId: 'existing-jellyfin-collection',
      type: 'movie',
    });
    const items = [
      createCollectionMedia(collection, { mediaServerId: 'movie-1' }),
    ];

    collectionRepo.findOne.mockResolvedValue(collection);
    mediaServer.getCollectionChildren.mockRejectedValue(
      new Error('Request failed with status code 400'),
    );
    // getCollection confirms the collection still exists
    mediaServer.getCollection.mockResolvedValue({
      id: 'existing-jellyfin-collection',
      title: 'My Collection',
      childCount: 1,
      smart: false,
    });
    mediaServer.getMetadataBatch.mockResolvedValue([
      createMediaItem({ id: 'movie-1', title: 'Fallback Movie' }),
    ]);

    const result = await (service as any).hydrateCollectionMediaWithMetadata(
      items,
      mediaServer,
    );

    expect(mediaServer.getCollection).toHaveBeenCalledWith(
      'existing-jellyfin-collection',
      true,
    );
    // mediaServerId should NOT be cleared
    expect(collectionRepo.save).not.toHaveBeenCalled();
    expect(collection.mediaServerId).toBe('existing-jellyfin-collection');
    // Fallback per-item lookup still works
    expect(result).toHaveLength(1);
    expect(result[0].mediaData?.title).toBe('Fallback Movie');
  });

  it('keeps mediaServerId when collection verification fails transiently', async () => {
    const collection = createCollection({
      id: 12,
      mediaServerId: 'verification-failure-collection',
      type: 'movie',
    });
    const items = [
      createCollectionMedia(collection, { mediaServerId: 'movie-1' }),
    ];

    collectionRepo.findOne.mockResolvedValue(collection);
    mediaServer.getCollectionChildren.mockRejectedValue(
      new Error('Request failed with status code 400'),
    );
    mediaServer.getCollection.mockRejectedValue(new Error('status code 502'));
    mediaServer.getMetadataBatch.mockResolvedValue([
      createMediaItem({ id: 'movie-1', title: 'Fallback Movie' }),
    ]);

    const result = await (service as any).hydrateCollectionMediaWithMetadata(
      items,
      mediaServer,
    );

    expect(mediaServer.getCollection).toHaveBeenCalledWith(
      'verification-failure-collection',
      true,
    );
    expect(collectionRepo.save).not.toHaveBeenCalled();
    expect(collection.mediaServerId).toBe('verification-failure-collection');
    expect(mediaServer.getMetadataBatch).toHaveBeenCalledWith(['movie-1']);
    expect(result).toHaveLength(1);
    expect(result[0].mediaData?.title).toBe('Fallback Movie');
  });

  it('creates a new media server collection seeded with one item, then batch-adds the rest', async () => {
    // The create request carries a single item id (the first), not the whole set
    // (the full set in the query string → HTTP 414 at scale, #3001). One item is
    // required so Emby can create the collection at all (#3075); the full set is
    // then added via the batched path.
    const collection = createCollection({
      id: 21,
      mediaServerId: null,
      manualCollection: false,
      libraryId: 'library-1',
      type: 'show',
    });

    collectionRepo.findOne.mockResolvedValue(collection);
    collectionRepo.save.mockImplementation(async (entity) => entity as any);
    collectionMediaRepo.find.mockResolvedValue([]);
    collectionPosterService.loadStoredPoster.mockResolvedValue(null);
    jest
      .spyOn(service as any, 'checkAutomaticMediaServerLink')
      .mockResolvedValue(collection);
    const addChildrenToCollection = jest
      .spyOn(service as any, 'addChildrenToCollection')
      .mockResolvedValue(undefined);

    await service.addToCollection(collection.id, [
      { mediaServerId: 'episode-1' },
      { mediaServerId: 'episode-2' },
    ]);

    expect(mediaServer.createCollection).toHaveBeenCalledWith(
      expect.objectContaining({ initialItemId: 'episode-1' }),
    );
    // The full set is still added via the batched path (skipMediaServerAdd=false);
    // re-adding the seeded item there is an idempotent no-op.
    expect(addChildrenToCollection).toHaveBeenCalledWith(
      {
        mediaServerId: 'remote-collection',
        dbId: collection.id,
        manualCollection: false,
      },
      [{ mediaServerId: 'episode-1' }, { mediaServerId: 'episode-2' }],
      false,
      false,
      CollectionMediaManualMembershipSource.LOCAL,
    );
  });

  it('reorders Plex collection items by collection_media.addDate, not media-server addedAt', async () => {
    // Regression for #2867: applyCollectionSort previously sorted by
    // MediaItem.addedAt (when the file was added to the Plex library).
    // The user-visible "Leaving in X days" overlay is driven by
    // collection_media.addDate, so the Plex order must follow that.
    const collection = createCollection({
      id: 99,
      mediaServerId: 'remote-99',
      mediaServerSort: 'deleteSoonest.asc',
      type: 'movie',
    });

    const libraryAddDate = new Date('2024-06-01T00:00:00Z');
    const rows = [
      createCollectionMedia(collection, {
        mediaServerId: 'leaves-latest',
        addDate: new Date('2024-02-01T10:00:00Z'),
      }),
      createCollectionMedia(collection, {
        mediaServerId: 'leaves-soonest',
        addDate: new Date('2024-01-01T10:00:00Z'),
      }),
      createCollectionMedia(collection, {
        mediaServerId: 'leaves-middle',
        addDate: new Date('2024-01-15T10:00:00Z'),
      }),
    ];

    collectionMediaRepo.find.mockResolvedValue(rows);

    mediaServer.supportsFeature.mockImplementation(
      (feature) => feature === MediaServerFeature.COLLECTION_SORT,
    );
    mediaServer.getCollection.mockResolvedValue({
      id: 'remote-99',
      title: 'Test',
      smart: false,
      childCount: rows.length,
    } as any);

    // Hand back metadata where every item has the same library addedAt -
    // if the comparator falls through to MediaItem.addedAt (the bug) the
    // ordering becomes whatever Map iteration gives us; the assertion
    // below would fail.
    mediaServer.getMetadataBatch.mockImplementation(async (ids: string[]) =>
      ids.map((id) =>
        createMediaItem({
          id,
          title: id,
          type: 'movie',
          addedAt: libraryAddDate,
        }),
      ),
    );

    mediaServer.reorderCollectionItems = jest.fn().mockResolvedValue(undefined);

    await service.applyCollectionSort(collection as Collection);

    expect(mediaServer.reorderCollectionItems).toHaveBeenCalledWith(
      'remote-99',
      ['leaves-soonest', 'leaves-middle', 'leaves-latest'],
    );
  });

  it('orders a shared media server collection across every linked collection by each deadline (#3799)', async () => {
    const collection = createCollection({
      id: 99,
      mediaServerId: 'remote-99',
      mediaServerSort: 'deleteSoonest.asc',
      deleteAfterDays: 7,
      type: 'movie',
    });
    const sibling = createCollection({
      id: 100,
      mediaServerId: 'remote-99',
      deleteAfterDays: 30,
    });
    const noWindowSibling = createCollection({
      id: 101,
      mediaServerId: 'remote-99',
      deleteAfterDays: null,
    });
    const daysAgo = (days: number) => new Date(Date.now() - days * 86400000);
    const rows = [
      createCollectionMedia(noWindowSibling, {
        mediaServerId: 'never',
        addDate: daysAgo(100),
      }),
      createCollectionMedia(sibling, {
        mediaServerId: 'in-10',
        addDate: daysAgo(20),
      }),
      createCollectionMedia(collection, {
        mediaServerId: 'in-7',
        addDate: daysAgo(0),
      }),
      createCollectionMedia(collection, {
        mediaServerId: 'held-by-both',
        addDate: daysAgo(0),
      }),
      createCollectionMedia(sibling, {
        mediaServerId: 'in-5',
        addDate: daysAgo(25),
      }),
      createCollectionMedia(sibling, {
        mediaServerId: 'held-by-both',
        addDate: daysAgo(27),
      }),
      createCollectionMedia(collection, {
        mediaServerId: 'in-2',
        addDate: daysAgo(5),
      }),
    ];

    collectionRepo.find.mockResolvedValue([sibling, noWindowSibling]);
    collectionMediaRepo.find.mockImplementation(async ({ where }: any) =>
      rows.filter((row) => where.collectionId.value.includes(row.collectionId)),
    );
    mediaServer.supportsFeature.mockImplementation(
      (feature) => feature === MediaServerFeature.COLLECTION_SORT,
    );
    mediaServer.getMetadataBatch.mockImplementation(async (ids: string[]) =>
      ids.map((id) => createMediaItem({ id, title: id, type: 'movie' })),
    );
    mediaServer.reorderCollectionItems = jest.fn().mockResolvedValue(undefined);

    await service.applyCollectionSort(collection as Collection);

    expect(mediaServer.reorderCollectionItems).toHaveBeenCalledWith(
      'remote-99',
      ['in-2', 'held-by-both', 'in-5', 'in-7', 'in-10', 'never'],
    );
  });

  it('orders an item held by several windowless collections by its earliest addDate', async () => {
    const collection = createCollection({
      id: 99,
      mediaServerId: 'remote-99',
      mediaServerSort: 'deleteSoonest.asc',
      deleteAfterDays: null,
      type: 'movie',
    });
    const sibling = createCollection({
      id: 100,
      mediaServerId: 'remote-99',
      deleteAfterDays: null,
    });
    const rows = [
      createCollectionMedia(collection, {
        mediaServerId: 'held-by-both',
        addDate: new Date('2024-01-01T00:00:00Z'),
      }),
      createCollectionMedia(collection, {
        mediaServerId: 'added-in-between',
        addDate: new Date('2024-02-01T00:00:00Z'),
      }),
      // Listed last, so a last-row-wins map would take this later date.
      createCollectionMedia(sibling, {
        mediaServerId: 'held-by-both',
        addDate: new Date('2024-03-01T00:00:00Z'),
      }),
    ];

    collectionRepo.find.mockResolvedValue([sibling]);
    collectionMediaRepo.find.mockImplementation(async ({ where }: any) =>
      rows.filter((row) => where.collectionId.value.includes(row.collectionId)),
    );
    mediaServer.supportsFeature.mockImplementation(
      (feature) => feature === MediaServerFeature.COLLECTION_SORT,
    );
    mediaServer.getMetadataBatch.mockImplementation(async (ids: string[]) =>
      ids.map((id) => createMediaItem({ id, title: id, type: 'movie' })),
    );
    mediaServer.reorderCollectionItems = jest.fn().mockResolvedValue(undefined);

    await service.applyCollectionSort(collection as Collection);

    expect(mediaServer.reorderCollectionItems).toHaveBeenCalledWith(
      'remote-99',
      ['held-by-both', 'added-in-between'],
    );
  });

  describe('removeStaleCollectionMedia', () => {
    const buildMedia = (id: number, mediaServerId: string) =>
      Object.assign(new CollectionMedia(), { id, mediaServerId });

    it('removes only the rows the server confirms are gone', async () => {
      collectionMediaRepo.find.mockResolvedValue([
        buildMedia(1, 'present'),
        buildMedia(2, 'gone'),
      ]);
      mediaServer.itemExists.mockImplementation(async (id) => id !== 'gone');

      await service.removeStaleCollectionMedia();

      expect(collectionMediaRepo.delete).toHaveBeenCalledTimes(1);
      expect(collectionMediaRepo.delete).toHaveBeenCalledWith(2);
    });

    it('untags the rows it drops from a collection that tags its content', async () => {
      const gone = Object.assign(buildMedia(2, 'gone'), { collectionId: 5 });
      collectionMediaRepo.find.mockResolvedValue([
        Object.assign(buildMedia(1, 'present'), { collectionId: 5 }),
        gone,
      ]);
      mediaServer.itemExists.mockImplementation(async (id) => id !== 'gone');
      const tagging = createCollection({ id: 5, tagInArr: true });
      collectionRepo.find.mockResolvedValue([tagging]);

      await service.removeStaleCollectionMedia();

      expect(servarrTagService.syncMembershipTags).toHaveBeenCalledWith(
        tagging,
        [],
        [gone],
      );
    });

    it('keeps the row when the existence check is inconclusive (throws)', async () => {
      collectionMediaRepo.find.mockResolvedValue([buildMedia(1, 'maybe')]);
      // A transient failure must never be read as "gone".
      mediaServer.itemExists.mockRejectedValue(new Error('media server down'));

      await service.removeStaleCollectionMedia();

      expect(collectionMediaRepo.delete).not.toHaveBeenCalled();
    });
  });

  // Both used to answer 201 with an empty body, which is the same silent
  // success the manual add was reporting for a rejected item.
  describe('MediaCollectionActionWithContext failures', () => {
    const context = { type: 'show' as const, id: '7' };
    const media = { mediaServerId: '7' };

    it('reports a remove naming a collection that does not exist', async () => {
      collectionRepo.findOne.mockResolvedValue(null);

      await expect(
        service.MediaCollectionActionWithContext(999, context, media, 'remove'),
      ).rejects.toThrow('Collection 999 not found');
    });

    // addToCollectionInternal swallows its own failures so a rule run survives
    // one bad collection; the interactive path must not read that as done.
    it('reports an add whose internal work failed', async () => {
      collectionRepo.findOne.mockResolvedValue({ id: 1, type: 'show' } as any);
      mediaServer.getAllIdsForContextAction.mockResolvedValue(['7']);
      jest
        .spyOn(service as any, 'addToCollectionInternal')
        .mockResolvedValue({ collection: undefined, serverRejectedIds: [] });

      await expect(
        service.MediaCollectionActionWithContext(1, context, media, 'add'),
      ).rejects.toThrow('could not be updated');
    });

    it('reports a remove whose internal work failed', async () => {
      collectionRepo.findOne.mockResolvedValue({ id: 1, type: 'show' } as any);
      mediaServer.getAllIdsForContextAction.mockResolvedValue(['7']);
      jest.spyOn(service, 'removeFromCollection').mockResolvedValue(undefined);

      await expect(
        service.MediaCollectionActionWithContext(1, context, media, 'remove'),
      ).rejects.toThrow('could not be updated');
    });

    it('still allows a global remove, which names no collection', async () => {
      mediaServer.getAllIdsForContextAction.mockResolvedValue(['7']);
      const removeAll = jest
        .spyOn(service, 'removeFromAllCollections')
        .mockResolvedValue(undefined as never);

      await expect(
        service.MediaCollectionActionWithContext(
          undefined,
          context,
          media,
          'remove',
        ),
      ).resolves.toMatchObject({ resolvedCount: 1 });
      expect(removeAll).toHaveBeenCalled();
    });

    it('reports a context the media server could not resolve', async () => {
      collectionRepo.findOne.mockResolvedValue({
        id: 1,
        type: 'season',
      } as any);
      mediaServer.getAllIdsForContextAction.mockRejectedValue(
        new Error('plex unreachable'),
      );

      await expect(
        service.MediaCollectionActionWithContext(1, context, media, 'add'),
      ).rejects.toThrow('plex unreachable');
    });
  });

  describe('bulkMediaCollectionAction', () => {
    beforeEach(() => {
      collectionRepo.findOne.mockResolvedValue({ id: 7, type: 'movie' } as any);
      mediaServer.itemExists.mockResolvedValue(true);
      mediaServer.getAllIdsForContextAction.mockImplementation(
        async (_type, _context, mediaId) => [mediaId],
      );
    });

    // Parallel first adds each create their own media server collection.
    it('writes the whole selection in one batched call, never one per item', async () => {
      const addInternal = jest
        .spyOn(service as any, 'addToCollectionInternal')
        .mockResolvedValue({
          collection: createCollection(),
          serverRejectedIds: [],
        });

      await expect(
        service.bulkMediaCollectionAction(
          ['movie-1', 'movie-2', 'movie-1'],
          7,
          'add',
          'movie',
        ),
      ).resolves.toEqual({
        results: [
          { mediaId: 'movie-1', code: 1 },
          { mediaId: 'movie-2', code: 1 },
        ],
      });
      expect(addInternal).toHaveBeenCalledTimes(1);
      expect(addInternal).toHaveBeenCalledWith(
        7,
        [{ mediaServerId: 'movie-1' }, { mediaServerId: 'movie-2' }],
        true,
      );
    });

    it('reports only the items the media server refused', async () => {
      jest.spyOn(service as any, 'addToCollectionInternal').mockResolvedValue({
        collection: createCollection(),
        serverRejectedIds: ['movie-2'],
      });

      await expect(
        service.bulkMediaCollectionAction(
          ['movie-1', 'movie-2'],
          7,
          'add',
          'movie',
        ),
      ).resolves.toEqual({
        results: [
          { mediaId: 'movie-1', code: 1 },
          {
            mediaId: 'movie-2',
            code: 0,
            message: 'Failed - refused by the media server',
          },
        ],
      });
    });

    it('refuses to add an id the media server does not hold', async () => {
      const addInternal = jest.spyOn(service as any, 'addToCollectionInternal');
      mediaServer.itemExists.mockResolvedValue(false);

      await expect(
        service.bulkMediaCollectionAction(['ghost-1'], 7, 'add', 'movie'),
      ).resolves.toEqual({
        results: [
          {
            mediaId: 'ghost-1',
            code: 0,
            message: 'Failed - not found on the media server',
          },
        ],
      });
      expect(addInternal).not.toHaveBeenCalled();
    });

    describe('a collection bound to one library', () => {
      const addAllowed = () =>
        jest
          .spyOn(service as any, 'addToCollectionInternal')
          .mockResolvedValue({
            collection: createCollection(),
            serverRejectedIds: [],
          });

      beforeEach(() => {
        collectionRepo.findOne.mockResolvedValue({
          id: 7,
          type: 'movie',
          libraryId: 'library-1',
        } as any);
        mediaServer.supportsFeature.mockReturnValue(false);
      });

      it('refuses an item from another library', async () => {
        const addInternal = addAllowed();
        mediaServer.getMetadata.mockResolvedValue({
          library: { id: 'library-2' },
        } as any);

        await expect(
          service.bulkMediaCollectionAction(['movie-1'], 7, 'add', 'movie'),
        ).resolves.toEqual({
          results: [
            {
              mediaId: 'movie-1',
              code: 0,
              message: "Failed - not in this collection's library",
            },
          ],
        });
        expect(addInternal).not.toHaveBeenCalled();
      });

      // An unreadable library is not evidence against the item; existence is
      // already settled by itemExists, which throws when it cannot ask.
      it.each([
        ['its own library', { library: { id: 'library-1' } }],
        ['no readable library at all', undefined],
      ])('adds an item with %s', async (_label, metadata) => {
        const addInternal = addAllowed();
        mediaServer.getMetadata.mockResolvedValue(metadata as any);

        await expect(
          service.bulkMediaCollectionAction(['movie-1'], 7, 'add', 'movie'),
        ).resolves.toEqual({ results: [{ mediaId: 'movie-1', code: 1 }] });
        expect(addInternal).toHaveBeenCalled();
      });
    });

    it('adds an item from another library where collections span them', async () => {
      collectionRepo.findOne.mockResolvedValue({
        id: 7,
        type: 'movie',
        libraryId: 'library-1',
      } as any);
      mediaServer.supportsFeature.mockImplementation(
        (feature) => feature === MediaServerFeature.CROSS_LIBRARY_COLLECTIONS,
      );
      // From another library, so only the cross-library gate lets it in.
      mediaServer.getMetadata.mockResolvedValue({
        id: 'movie-1',
        library: { id: 'library-2' },
      } as any);
      jest.spyOn(service as any, 'addToCollectionInternal').mockResolvedValue({
        collection: createCollection(),
        serverRejectedIds: [],
      });

      await expect(
        service.bulkMediaCollectionAction(['movie-1'], 7, 'add', 'movie'),
      ).resolves.toEqual({ results: [{ mediaId: 'movie-1', code: 1 }] });
      expect(mediaServer.itemExists).toHaveBeenCalledWith('movie-1');
      expect(mediaServer.getMetadata).not.toHaveBeenCalled();
    });

    it('adds anyway when the existence lookup is inconclusive', async () => {
      const addInternal = jest
        .spyOn(service as any, 'addToCollectionInternal')
        .mockResolvedValue({
          collection: createCollection(),
          serverRejectedIds: [],
        });
      mediaServer.itemExists.mockRejectedValue(new Error('unreachable'));

      await expect(
        service.bulkMediaCollectionAction(['movie-1'], 7, 'add', 'movie'),
      ).resolves.toEqual({ results: [{ mediaId: 'movie-1', code: 1 }] });
      expect(addInternal).toHaveBeenCalled();
    });

    it('removes without an existence check, so a stale row can still be cleaned up', async () => {
      const removeFromCollection = jest
        .spyOn(service, 'removeFromCollection')
        .mockResolvedValue(createCollection());

      await service.bulkMediaCollectionAction(
        ['ghost-1'],
        7,
        'remove',
        'movie',
      );

      expect(mediaServer.itemExists).not.toHaveBeenCalled();
      expect(removeFromCollection).toHaveBeenCalledWith(7, [
        { mediaServerId: 'ghost-1' },
      ]);
    });

    it('removes from every collection when none is named', async () => {
      const removeAll = jest
        .spyOn(service, 'removeFromAllCollections')
        .mockResolvedValue({ status: 'OK', code: 1, message: 'Success' });

      await expect(
        service.bulkMediaCollectionAction(
          ['movie-1'],
          undefined,
          'remove',
          'movie',
        ),
      ).resolves.toEqual({ results: [{ mediaId: 'movie-1', code: 1 }] });
      expect(removeAll).toHaveBeenCalledWith([{ mediaServerId: 'movie-1' }]);
    });

    // removeFromCollection answers nothing when it fails instead of throwing,
    // so a discarded result let a failed removal report as done.
    it('reports a collection that could not be updated during a remove-all', async () => {
      const collections = [
        createCollection({ id: 7 }),
        createCollection({ id: 8 }),
      ] as Collection[];
      collectionRepo.find.mockResolvedValue(collections);
      jest
        .spyOn(service, 'removeFromCollection')
        .mockResolvedValueOnce(collections[0])
        .mockResolvedValueOnce(undefined);

      await expect(
        service.removeFromAllCollections([{ mediaServerId: 'movie-1' }]),
      ).resolves.toEqual({ status: 'NOK', code: 0, message: 'Failed' });
    });

    it('reports an item the target collection cannot take', async () => {
      mediaServer.getAllIdsForContextAction.mockResolvedValue([]);

      await expect(
        service.bulkMediaCollectionAction(['show-1'], 7, 'add', 'show'),
      ).resolves.toEqual({
        results: [
          {
            mediaId: 'show-1',
            code: 0,
            message: 'Failed - nothing this collection can take',
          },
        ],
      });
    });

    it('rejects a collection that does not exist rather than acting globally', async () => {
      collectionRepo.findOne.mockResolvedValue(null);

      await expect(
        service.bulkMediaCollectionAction(['movie-1'], 999, 'remove', 'movie'),
      ).rejects.toThrow('Collection 999 not found');
    });
  });

  // A library id used to discard the type filter, so the add modal listed the
  // same collection once per type it asked for.
  describe('getCollections filtering', () => {
    it.each([
      [
        'both filters',
        '2',
        'season' as const,
        { libraryId: '2', type: 'season' },
      ],
    ])('applies %s', async (label, libraryId, typeId, expected) => {
      collectionRepo.find.mockResolvedValue([]);

      await service.getCollections(libraryId, typeId);

      expect(collectionRepo.find).toHaveBeenCalledWith({ where: expected });
    });
  });

  describe('findMediaServerCollection', () => {
    const boxset = (props: Partial<MediaCollection>): MediaCollection =>
      ({ id: 'box-1', title: 'Shared', smart: false, ...props }) as never;

    beforeEach(() => {
      mediaServer.getCollections = jest.fn().mockResolvedValue([]);
      mediaServer.getLibraries = jest.fn().mockResolvedValue([
        { id: 'movies', title: 'Movies', type: 'movie' },
        { id: 'shows', title: 'Shows', type: 'show' },
      ]);
    });

    it('returns a match from the requested library without searching others', async () => {
      mediaServer.getCollections.mockResolvedValue([
        boxset({ title: 'Shared' }),
      ]);

      const found = await service.findMediaServerCollection('Shared', 'shows');

      expect(found?.id).toBe('box-1');
      expect(mediaServer.getCollections).toHaveBeenCalledTimes(1);
      // useCache=false: this is an existence decision, and a stale miss makes
      // the caller create a duplicate (#3344).
      expect(mediaServer.getCollections).toHaveBeenCalledWith('shows', false);
      expect(mediaServer.getLibraries).not.toHaveBeenCalled();
    });

    it('ignores smart collections when matching by name', async () => {
      mediaServer.getCollections.mockResolvedValue([
        boxset({ title: 'Shared', smart: true }),
      ]);

      const found = await service.findMediaServerCollection('Shared', 'shows');

      expect(found).toBeUndefined();
    });

    // Adopting a show collection for a season rule group made every later add
    // a 400 on Plex, which fixes a collection's media type at creation.
    it('leaves a same-named collection of another media type alone', async () => {
      mediaServer.getCollections.mockResolvedValue([
        boxset({ title: 'Shared', type: 'show' }),
      ]);

      await expect(
        service.findMediaServerCollection('Shared', 'shows', false, 'season'),
      ).resolves.toBeUndefined();
    });

    // A false miss creates a second collection beside the real one (#3344),
    // so an unknown type on either side still matches.
    it('adopts a same-named collection whose media type the server omits', async () => {
      mediaServer.getCollections.mockResolvedValue([
        boxset({ title: 'Shared', type: undefined }),
      ]);

      await expect(
        service.findMediaServerCollection('Shared', 'shows', false, 'season'),
      ).resolves.toMatchObject({ id: 'box-1' });
    });

    it('falls back to other libraries for a cross-library server when opted in', async () => {
      // The shared boxset is only reported under the movie library (it holds
      // movies but no shows yet), mirroring the reported Emby/Jellyfin issue.
      mediaServer.supportsFeature.mockImplementation(
        (feature) => feature === MediaServerFeature.CROSS_LIBRARY_COLLECTIONS,
      );
      mediaServer.getCollections.mockImplementation(
        async (libraryId: string) =>
          libraryId === 'movies' ? [boxset({ title: 'Shared' })] : [],
      );

      const found = await service.findMediaServerCollection(
        'Shared',
        'shows',
        true,
      );

      expect(found?.id).toBe('box-1');
      // Own library searched first, then the other one - never re-searching it.
      expect(mediaServer.getCollections).toHaveBeenCalledWith('shows', false);
      expect(mediaServer.getCollections).toHaveBeenCalledWith('movies', false);
      expect(mediaServer.getCollections).toHaveBeenCalledTimes(2);
    });

    it('does not search other libraries when not opted in', async () => {
      mediaServer.supportsFeature.mockImplementation(
        (feature) => feature === MediaServerFeature.CROSS_LIBRARY_COLLECTIONS,
      );
      mediaServer.getCollections.mockImplementation(
        async (libraryId: string) =>
          libraryId === 'movies' ? [boxset({ title: 'Shared' })] : [],
      );

      const found = await service.findMediaServerCollection('Shared', 'shows');

      expect(found).toBeUndefined();
      expect(mediaServer.getLibraries).not.toHaveBeenCalled();
    });

    it('does not search other libraries when the server lacks cross-library collections (Plex)', async () => {
      mediaServer.supportsFeature.mockReturnValue(false);
      mediaServer.getCollections.mockImplementation(
        async (libraryId: string) =>
          libraryId === 'movies' ? [boxset({ title: 'Shared' })] : [],
      );

      const found = await service.findMediaServerCollection(
        'Shared',
        'shows',
        true,
      );

      expect(found).toBeUndefined();
      expect(mediaServer.getLibraries).not.toHaveBeenCalled();
    });
  });

  describe('removeOldCollectionLogs', () => {
    it('queries by the collection FK only, never the unloaded ruleGroup relation (#3147)', async () => {
      // getAllCollections() loads collections without relations, so ruleGroup is
      // an own `undefined` property under useDefineForClassFields. Passing the
      // whole entity into a where would serialize that undefined and throw.
      const collection = createCollection({ id: 42, keepLogsForMonths: 6 });
      expect('ruleGroup' in collection).toBe(true);
      collectionLogRepo.find.mockResolvedValue([]);

      await service.removeOldCollectionLogs(collection);

      expect(collectionLogRepo.find).toHaveBeenCalledTimes(1);
      const where = collectionLogRepo.find.mock.calls[0][0]?.where as Record<
        string,
        unknown
      >;
      expect(where.collection).toEqual({ id: 42 });
      expect(where).not.toHaveProperty('ruleGroup');
      expect(where.timestamp).toBeInstanceOf(FindOperator);
      // no undefined leaks into the criteria
      expect(Object.values(where.collection as object)).not.toContain(
        undefined,
      );
    });

    it('keeps logs forever when keepLogsForMonths is 0', async () => {
      const collection = createCollection({ id: 7, keepLogsForMonths: 0 });

      await service.removeOldCollectionLogs(collection);

      expect(collectionLogRepo.find).not.toHaveBeenCalled();
      expect(collectionLogRepo.remove).not.toHaveBeenCalled();
    });
  });

  describe('updateCollectionTotalSize', () => {
    beforeEach(() => {
      (
        service.updateCollectionTotalSize as jest.MockedFunction<
          typeof service.updateCollectionTotalSize
        >
      ).mockRestore();
    });

    it('runs one sweep per collection at a time and folds calls made meanwhile into one follow-up', async () => {
      const finishSweep: Array<() => void> = [];
      const sweep = jest
        .spyOn(service as never, 'sweepCollectionSize')
        .mockImplementation(
          (() =>
            new Promise<void>((resolve) => finishSweep.push(resolve))) as never,
        );

      let settled = false;
      const first = service.updateCollectionTotalSize(1).then(() => {
        settled = true;
      });
      void service.updateCollectionTotalSize(1);
      void service.updateCollectionTotalSize(2);

      expect(sweep).toHaveBeenCalledTimes(2);
      expect(sweep).toHaveBeenLastCalledWith(2);

      finishSweep[0]();
      finishSweep[1]();
      await new Promise((resolve) => setImmediate(resolve));
      expect(sweep).toHaveBeenCalledTimes(3);
      expect(settled).toBe(false);

      finishSweep[2]();
      await first;

      const fourth = service.updateCollectionTotalSize(1);
      expect(sweep).toHaveBeenCalledTimes(4);
      finishSweep[3]();
      await fourth;
    });

    const sizedItem = (id: string, sizeBytes: number) =>
      createMediaItem({
        id,
        type: 'movie',
        mediaSources: [{ id: `source-${id}`, duration: 0, sizeBytes }],
      });

    it('keeps the cached size of a row the server did not answer for', async () => {
      const collection = createCollection({ id: 4, type: 'movie' });
      collectionRepo.findOne.mockResolvedValue(collection);
      collectionMediaRepo.find.mockResolvedValue([
        createCollectionMedia(collection, { id: 1, mediaServerId: 'live' }),
        createCollectionMedia(collection, {
          id: 2,
          mediaServerId: 'gone',
          sizeBytes: 999,
        }),
      ]);
      mediaServer.getMetadataBatch.mockResolvedValue([sizedItem('live', 100)]);

      await service.updateCollectionTotalSize(4);

      expect(collectionMediaRepo.update).not.toHaveBeenCalledWith(
        2,
        expect.anything(),
      );
      expect(collectionRepo.update).toHaveBeenCalledWith(4, {
        totalSizeBytes: 100,
      });
    });

    it('keeps the last known total when the read answers for nothing', async () => {
      // Emby 500s an entire batch over one unparseable id, and the shared
      // helper answers []. Writing null there would erase a known total.
      const collection = createCollection({ id: 6, type: 'movie' });
      collectionRepo.findOne.mockResolvedValue(collection);
      collectionMediaRepo.find.mockResolvedValue([
        createCollectionMedia(collection, { id: 1, mediaServerId: 'a' }),
        createCollectionMedia(collection, { id: 2, mediaServerId: 'bad' }),
      ]);
      mediaServer.getMetadataBatch.mockResolvedValue([]);

      await service.updateCollectionTotalSize(6);

      expect(collectionRepo.update).not.toHaveBeenCalled();
    });

    it('still totals the readable rows when a show cannot be traversed', async () => {
      const collection = createCollection({ id: 5, type: 'show' });
      collectionRepo.findOne.mockResolvedValue(collection);
      collectionMediaRepo.find.mockResolvedValue([
        createCollectionMedia(collection, { id: 1, mediaServerId: 'show-1' }),
        createCollectionMedia(collection, { id: 2, mediaServerId: 'movie-1' }),
      ]);
      mediaServer.getMetadataBatch.mockResolvedValue([
        createMediaItem({ id: 'show-1', type: 'show', mediaSources: [] }),
        sizedItem('movie-1', 400),
      ]);
      mediaServer.getChildrenMetadata.mockRejectedValue(
        new Error('children unavailable'),
      );

      await service.updateCollectionTotalSize(5);

      expect(collectionRepo.update).toHaveBeenCalledWith(5, {
        totalSizeBytes: 400,
      });
    });
  });
  // #11: a collection can be kept inside Maintainerr, with no collection created
  // or synced on the media server. Everything local (membership, rules, actions,
  // overlays, *arr tags) still runs, so only the media-server calls drop out.
  describe('keepInMaintainerrOnly', () => {
    it('persists membership without creating or touching a media server collection', async () => {
      const collection = createCollection({
        id: 30,
        mediaServerId: null,
        keepInMaintainerrOnly: true,
      });
      collectionRepo.findOne.mockResolvedValue(collection);
      collectionMediaRepo.find.mockResolvedValue([]);
      const adopt = jest.spyOn(service, 'findMediaServerCollection');
      jest
        .spyOn(service as any, 'insertCollectionMediaMembership')
        .mockResolvedValue(undefined);

      await service.addToCollection(collection.id, [
        { mediaServerId: 'item-1' },
      ]);

      // The title search behind the relink would adopt a same-titled collection
      // on the server and undo the opt-in, so it must never run.
      expect(adopt).not.toHaveBeenCalled();
      expect(mediaServer.createCollection).not.toHaveBeenCalled();
      expect(mediaServer.addBatchToCollection).not.toHaveBeenCalled();
      expect(eventEmitter.emit).toHaveBeenCalledWith(
        MaintainerrEvent.CollectionMedia_Added,
        expect.objectContaining({
          mediaItems: [expect.objectContaining({ mediaServerId: 'item-1' })],
        }),
      );
    });

    it('does not adopt a same-titled collection while removing members', async () => {
      const collection = createCollection({
        id: 31,
        mediaServerId: null,
        keepInMaintainerrOnly: true,
      });
      collectionRepo.findOne.mockResolvedValue(collection);
      collectionMediaRepo.find.mockResolvedValue([
        createCollectionMedia(collection, { mediaServerId: 'item-1' }),
      ]);
      const adopt = jest.spyOn(service, 'findMediaServerCollection');

      await service.removeFromCollection(collection.id, [
        { mediaServerId: 'item-1' },
      ]);

      expect(adopt).not.toHaveBeenCalled();
      expect(mediaServer.removeBatchFromCollection).not.toHaveBeenCalled();
    });

    // The removals never reached the server, so unlinking would strand them for
    // the sibling to adopt. stopMediaServerSync owns this teardown.
    it('does not unlink a drained local-only collection that shares a link', async () => {
      const collection = createCollection({
        id: 46,
        mediaServerId: 'shared-collection',
        keepInMaintainerrOnly: true,
      });
      collectionRepo.findOne.mockResolvedValue(collection);
      // isolate the drained branch from the reconcile that runs before it
      jest
        .spyOn(service, 'checkAutomaticMediaServerLink')
        .mockImplementation(async (c) => c);
      collectionMediaRepo.find
        .mockResolvedValueOnce([
          createCollectionMedia(collection, { mediaServerId: 'item-1' }),
        ])
        .mockResolvedValue([]); // drained after the removal
      collectionRepo.count.mockResolvedValue(1); // a sibling shares the link

      await service.removeFromCollection(collection.id, [
        { mediaServerId: 'item-1' },
      ]);

      // teardown stays the sole owner of the unlink
      expect(collectionRepo.save).not.toHaveBeenCalledWith(
        expect.objectContaining({ id: 46, mediaServerId: null }),
      );
    });

    // The teardown has not landed while the link is retained, so our items must
    // still come off the collection - otherwise the leave unlinks over them.
    it('still removes members from the media server while the teardown is failing', async () => {
      const collection = createCollection({
        id: 38,
        mediaServerId: 'stale-link',
        keepInMaintainerrOnly: true,
      });
      collectionRepo.findOne.mockResolvedValue(collection);
      collectionMediaRepo.find.mockResolvedValue([
        createCollectionMedia(collection, { mediaServerId: 'item-1' }),
      ]);
      jest
        .spyOn(service, 'checkAutomaticMediaServerLink')
        .mockImplementation(async (c) => c);
      mediaServer.removeBatchFromCollection.mockResolvedValue({
        refused: [],
        unknown: [],
      });

      await service.removeFromCollection(collection.id, [
        { mediaServerId: 'item-1' },
      ]);

      expect(mediaServer.removeBatchFromCollection).toHaveBeenCalledWith(
        'stale-link',
        ['item-1'],
      );
    });

    // A linked collection keeps a marker so a later run can tell the orphan the
    // server never dropped from a manual addition (guard 1). With no collection
    // on the server nothing can retain an orphan or reconcile the marker.
    it.each([
      {
        link: 'a linked automatic collection',
        mediaServerId: 'remote-collection',
        marked: ['item-1'],
      },
      { link: 'no media server collection', mediaServerId: null, marked: [] },
    ])(
      'marks a rule removal from $link with $marked',
      async ({ mediaServerId, marked }) => {
        const collection = createCollection({
          id: 51,
          mediaServerId,
          keepInMaintainerrOnly: mediaServerId === null,
        });
        mediaServer.removeBatchFromCollection.mockResolvedValue({
          refused: [],
          unknown: [],
        });
        collectionRepo.findOne.mockResolvedValue(collection);
        collectionMediaRepo.find.mockResolvedValue([
          createCollectionMedia(collection, { mediaServerId: 'item-1' }),
        ]);
        const deleteQb = {
          delete: jest.fn().mockReturnThis(),
          from: jest.fn().mockReturnThis(),
          where: jest.fn().mockReturnThis(),
          execute: jest.fn().mockResolvedValue({ affected: 1 }),
        };
        dataSource.createQueryBuilder.mockReturnValue(deleteQb as any);
        jest
          .spyOn(service, 'checkAutomaticMediaServerLink')
          .mockImplementation(async (c) => c);
        jest
          .spyOn(service, 'CollectionLogRecordForChild')
          .mockResolvedValue(undefined);
        const mark = jest.spyOn(service, 'markRuleRemoved');

        await service.removeFromCollection(collection.id, [
          {
            mediaServerId: 'item-1',
            reason: { type: 'media_removed_by_rule', data: undefined },
          },
        ]);

        expect(deleteQb.execute).toHaveBeenCalled();
        expect(mark).toHaveBeenCalledWith(collection.id, marked);
      },
    );

    // A removal the server never answered may still be pending there. Dropping
    // the row anyway leaves the item on the server with no row, and the next run
    // adopts it as a manual member (guard 5).
    it('keeps the row when the media server never answered the removal', async () => {
      const collection = createCollection({
        id: 52,
        mediaServerId: 'remote-collection',
      });
      mediaServer.removeBatchFromCollection.mockResolvedValue({
        refused: [],
        unknown: ['item-1'],
      });
      collectionRepo.findOne.mockResolvedValue(collection);
      collectionMediaRepo.find.mockResolvedValue([
        createCollectionMedia(collection, { mediaServerId: 'item-1' }),
      ]);
      const deleteQb = {
        delete: jest.fn().mockReturnThis(),
        from: jest.fn().mockReturnThis(),
        where: jest.fn().mockReturnThis(),
        execute: jest.fn().mockResolvedValue({ affected: 1 }),
      };
      dataSource.createQueryBuilder.mockReturnValue(deleteQb as any);
      jest
        .spyOn(service, 'checkAutomaticMediaServerLink')
        .mockImplementation(async (c) => c);

      await service.removeFromCollection(collection.id, [
        { mediaServerId: 'item-1' },
      ]);

      expect(deleteQb.execute).not.toHaveBeenCalled();
    });

    // The add never reached the media server, so there is nothing to undo -
    // removing the item would destroy server state over a local write failure.
    it('does not roll back against the media server when the add was skipped', async () => {
      const collection = createCollection({
        id: 36,
        mediaServerId: null,
        keepInMaintainerrOnly: true,
      });
      collectionRepo.findOne.mockResolvedValue(collection);
      collectionMediaRepo.find.mockResolvedValue([]);
      jest
        .spyOn(service as any, 'insertCollectionMediaMembership')
        .mockRejectedValue(new Error('metadata lookup failed'));

      await service.addToCollection(collection.id, [
        { mediaServerId: 'item-1' },
      ]);

      expect(mediaServer.removeFromCollection).not.toHaveBeenCalled();
    });

    // The link is about to be torn down; pushing metadata or Plex visibility to
    // it is a remote write the collection opted out of.
    it('updateCollection does not push metadata or visibility when opting out', async () => {
      const dbCollection = createCollection({
        id: 44,
        mediaServerId: 'remote-collection',
        keepInMaintainerrOnly: false,
      });
      collectionRepo.findOne.mockResolvedValue(dbCollection);
      collectionRepo.save.mockImplementation(async (c) => c as Collection);
      jest.spyOn(service, 'addLogRecord').mockResolvedValue(undefined);
      mediaServer.getCollection.mockResolvedValue({
        id: 'remote-collection',
        childCount: 1,
      } as any);

      await service.updateCollection({
        ...dbCollection,
        keepInMaintainerrOnly: true,
      } as any);

      expect(mediaServer.updateCollection).not.toHaveBeenCalled();
    });

    // A crucial setting change repurposes the collection, so its media server
    // collection is released first. A sibling rule group pointing at the same
    // one must keep it (#2766); otherwise the old library is cleaned up.
    it('releases the old library when nothing else shares the collection', async () => {
      const collection = createCollection({
        id: 60,
        libraryId: 'old-library',
        mediaServerId: 'server-collection',
        manualCollection: true,
      });
      collectionRepo.count.mockResolvedValue(0);

      const released =
        await service.releaseMediaServerCollectionForReset(collection);

      expect(released).toBe(true);
      expect(mediaServer.cleanupCollectionForLibrary).toHaveBeenCalledWith(
        'server-collection',
        'old-library',
        true,
      );
    });

    it('leaves a shared collection standing on a crucial setting change', async () => {
      const collection = createCollection({
        id: 61,
        libraryId: 'old-library',
        mediaServerId: 'shared-collection',
      });
      collectionRepo.count.mockResolvedValue(1);
      collectionRepo.find.mockResolvedValue([
        createCollection({ id: 89, mediaServerId: 'shared-collection' }),
      ]);
      ruleRemovalRepo.createQueryBuilder.mockReturnValue(
        makeRuleRemovalQb([]) as any,
      );
      collectionMediaRepo.find.mockImplementation(async (options: any) =>
        options?.where?.collectionId === 61
          ? [createCollectionMedia(collection, { mediaServerId: 'item-1' })]
          : [],
      );
      mediaServer.removeBatchFromCollection.mockResolvedValue({
        refused: [],
        unknown: [],
      });

      const released =
        await service.releaseMediaServerCollectionForReset(collection);

      expect(released).toBe(true);
      expect(mediaServer.cleanupCollectionForLibrary).not.toHaveBeenCalled();
      expect(mediaServer.removeBatchFromCollection).toHaveBeenCalledWith(
        'shared-collection',
        ['item-1'],
      );

      // What the server keeps the sibling would adopt, so the save is refused.
      mediaServer.removeBatchFromCollection.mockResolvedValue({
        refused: ['item-1'],
        unknown: [],
      });
      const release = () =>
        service.releaseMediaServerCollectionForReset(collection);
      const isThere = mediaServer.getCollection;
      isThere.mockResolvedValue({ id: 'shared-collection' } as MediaCollection);
      await expect(release()).rejects.toMatchObject({ status: 502 });
      isThere.mockRejectedValue(new Error('unreachable'));
      await expect(release()).rejects.toMatchObject({ status: 502 });

      // A collection deleted there keeps nothing.
      isThere.mockResolvedValue(undefined);
      await expect(release()).resolves.toBe(true);
    });

    // The other group would adopt what stays, and could delete it (#2766).
    it.each([
      ['an automatic group', false],
      ['another custom group', true],
    ])(
      "takes a leaving custom group's rule items out when %s uses the collection",
      async (_, siblingIsCustom) => {
        const [leaving, sibling] = [true, siblingIsCustom].map(
          (manualCollection) =>
            createCollection({
              mediaServerId: 'shared-collection',
              manualCollection,
            }),
        );
        const { AUTOMATIC, LOCAL } = CollectionMediaManualMembershipSource;
        const row = (
          collection: Collection,
          mediaServerId: string,
          includedByRule: boolean,
          manualMembershipSource: CollectionMediaManualMembershipSource | null,
        ) =>
          createCollectionMedia(collection, {
            mediaServerId,
            includedByRule,
            manualMembershipSource,
            isManual: manualMembershipSource !== null,
          });
        const rows = [
          row(leaving, 'ours', true, null),
          row(leaving, 'by-hand', false, LOCAL),
          row(leaving, 'rule-and-by-hand', true, LOCAL),
          row(leaving, 'only-listed', false, AUTOMATIC),
          row(leaving, 'theirs-too', true, null),
          row(sibling, 'theirs-too', true, null),
        ];
        collectionRepo.findOne.mockResolvedValue(leaving);
        const countOthers = async ({ where }: any) =>
          [siblingIsCustom, undefined].includes(where.manualCollection) ? 1 : 0;
        collectionRepo.find.mockResolvedValue([sibling]);
        collectionMediaRepo.find.mockImplementation(async ({ where }: any) =>
          rows.filter(({ collectionId }) =>
            where.collectionId === leaving.id
              ? collectionId === leaving.id
              : collectionId === sibling.id,
          ),
        );
        // Left from the automatic collection the group had before.
        ruleRemovalRepo.createQueryBuilder.mockReturnValue(
          makeRuleRemovalQb([{ mediaServerId: 'old-marker' }]) as any,
        );
        jest.spyOn(service, 'addLogRecord').mockResolvedValue();
        const remove = mediaServer.removeBatchFromCollection;
        const goes = [
          async () => (await service.deleteCollection(leaving.id)).code === 1,
          async () =>
            (await service.deactivateCollection(leaving.id)).code === 1,
        ];
        const reset = () =>
          service.releaseMediaServerCollectionForReset(leaving);
        const resets = siblingIsCustom ? [] : [reset];
        const expectRefusals = async () => {
          for (const leave of goes) {
            await expect(leave()).resolves.toBe(false);
          }
          for (const leave of resets) {
            await expect(leave()).rejects.toMatchObject({ status: 502 });
          }
        };

        // Not knowing who else uses it, nothing is taken out.
        collectionRepo.count.mockRejectedValue(new Error('SQLITE_BUSY'));
        await expectRefusals();
        expect(remove).not.toHaveBeenCalled();

        // Refused by the server, nothing is forgotten here either.
        collectionRepo.count.mockImplementation(countOthers);
        mediaServer.getCollection.mockResolvedValue({} as MediaCollection);
        remove.mockResolvedValue({ refused: ['ours'], unknown: [] });
        await expectRefusals();
        expect(collectionRepo.delete).not.toHaveBeenCalled();
        expect(collectionMediaRepo.delete).not.toHaveBeenCalled();

        remove.mockResolvedValue({ refused: [], unknown: [] });
        for (const leave of [...goes, ...resets]) {
          remove.mockClear();
          await expect(leave()).resolves.toBe(true);
          expect(remove.mock.calls).toEqual([['shared-collection', ['ours']]]);
        }

        // Moved to another collection, it takes all its members, as before.
        if (siblingIsCustom) {
          await reset();
          expect(remove).toHaveBeenLastCalledWith(
            'shared-collection',
            expect.arrayContaining([
              'ours',
              'by-hand',
              'rule-and-by-hand',
              'only-listed',
            ]),
          );
        }

        // Deleted on the server, it holds nothing another group could adopt.
        remove.mockResolvedValue({ refused: ['ours'], unknown: [] });
        mediaServer.getCollection.mockResolvedValue(undefined);
        for (const leave of [...goes, ...resets]) {
          await expect(leave()).resolves.toBe(true);
        }
        expect(mediaServer.deleteCollection).not.toHaveBeenCalled();
      },
    );

    it('takes nothing out of a custom collection no other group uses, nor for an update', async () => {
      const collection = createCollection({
        mediaServerId: 'custom-collection',
        manualCollection: true,
        manualCollectionName: 'My collection',
      });
      collectionRepo.findOne.mockResolvedValue(collection);
      collectionRepo.save.mockImplementation(async (saved) => saved as any);
      collectionMediaRepo.find.mockResolvedValue([
        createCollectionMedia(collection, { includedByRule: true }),
      ]);
      ruleRemovalRepo.createQueryBuilder.mockReturnValue(
        makeRuleRemovalQb([]) as any,
      );
      mediaServer.getCollection.mockResolvedValue({
        id: 'custom-collection',
        title: 'My collection',
      } as MediaCollection);
      jest.spyOn(service, 'addLogRecord').mockResolvedValue();

      collectionRepo.count.mockResolvedValue(0);
      await service.deleteCollection(collection.id);
      collectionRepo.count.mockResolvedValue(1);
      await service.updateCollection({
        ...collection,
        manualCollectionName: 'Another collection',
      });

      expect(mediaServer.removeBatchFromCollection).not.toHaveBeenCalled();
    });

    it('stopMediaServerSync removes the media server collection and clears the link', async () => {
      const collection = createCollection({
        id: 32,
        mediaServerId: 'remote-collection',
      });

      await service.stopMediaServerSync(collection);

      expect(mediaServer.deleteCollection).toHaveBeenCalledWith(
        'remote-collection',
      );
      expect(collectionRepo.save).toHaveBeenCalledWith(
        expect.objectContaining({ id: 32, mediaServerId: null }),
      );
      // The teardown established the server is not holding anything, and the
      // reconciler returns early once the link is gone, so a marker left here
      // could only ever be applied to a collection a later re-link creates.
      expect(ruleRemovalRepo.delete).toHaveBeenCalledWith({
        collectionId: 32,
      });
    });

    it('stopMediaServerSync keeps the markers when the unlink itself fails', async () => {
      const collection = createCollection({
        id: 35,
        mediaServerId: 'remote-collection',
      });
      collectionRepo.save.mockRejectedValue(new Error('db down'));

      await expect(service.stopMediaServerSync(collection)).rejects.toThrow();

      // Dropping them first and then failing to unlink would leave a still
      // linked collection with no record of what a rule removed, and the next
      // run adopts exactly those items as manual members.
      expect(ruleRemovalRepo.delete).not.toHaveBeenCalled();
    });

    it('stopMediaServerSync keeps the link and the markers when the teardown fails', async () => {
      const collection = createCollection({
        id: 34,
        mediaServerId: 'remote-collection',
      });
      mediaServer.deleteCollection.mockRejectedValue(new Error('unreachable'));

      await service.stopMediaServerSync(collection);

      // The link is kept so the teardown retries; the markers are the record of
      // what still has to come out of that collection.
      expect(collectionRepo.save).not.toHaveBeenCalled();
      expect(ruleRemovalRepo.delete).not.toHaveBeenCalled();
    });

    // Same-titled rule groups share one media server collection; opting one out
    // must not take the sibling's collection with it, and must not leave its own
    // items behind for the sibling to adopt as manual members (#2766).
    // Every terminal path goes through the same teardown, so none of them can
    // delete a collection a sibling rule group still points at (#2766/#3344).
    it('deleting a collection leaves a shared media server collection standing', async () => {
      const collection = createCollection({
        id: 47,
        mediaServerId: 'shared-collection',
      });
      collectionRepo.findOne.mockResolvedValue(collection);
      collectionRepo.count.mockResolvedValue(1);
      collectionRepo.find.mockResolvedValue([
        createCollection({ id: 92, mediaServerId: 'shared-collection' }),
      ]);
      collectionMediaRepo.find.mockResolvedValue([]);
      ruleRemovalRepo.createQueryBuilder.mockReturnValue(
        makeRuleRemovalQb([]) as any,
      );
      jest
        .spyOn(service, 'checkAutomaticMediaServerLink')
        .mockImplementation(async (c) => c);

      await service.deleteCollection(collection.id);

      expect(mediaServer.deleteCollection).not.toHaveBeenCalled();
    });

    it('deactivating a collection leaves a shared media server collection standing', async () => {
      const collection = createCollection({
        id: 48,
        mediaServerId: 'shared-collection',
      });
      collectionRepo.findOne.mockResolvedValue(collection);
      collectionRepo.count.mockResolvedValue(1);
      collectionRepo.find.mockResolvedValue([
        createCollection({ id: 91, mediaServerId: 'shared-collection' }),
      ]);
      collectionMediaRepo.find.mockResolvedValue([]);
      ruleRemovalRepo.createQueryBuilder.mockReturnValue(
        makeRuleRemovalQb([]) as any,
      );

      await service.deactivateCollection(collection.id);

      expect(mediaServer.deleteCollection).not.toHaveBeenCalled();
    });

    // A failed shared leave leaves our items on the sibling's collection. The
    // rows and markers are the only record of them, and an inactive collection
    // never retries - so deactivation must refuse rather than erase them.
    it('refuses to deactivate when it cannot leave a shared collection', async () => {
      const collection = createCollection({
        id: 49,
        mediaServerId: 'shared-collection',
      });
      collectionRepo.findOne.mockResolvedValue(collection);
      collectionRepo.count.mockResolvedValue(1);
      collectionRepo.find.mockResolvedValue([
        createCollection({ id: 90, mediaServerId: 'shared-collection' }),
      ]);
      collectionMediaRepo.find.mockImplementation(
        async (options: any) =>
          options?.where?.collectionId === 49
            ? [createCollectionMedia(collection, { mediaServerId: 'item-1' })]
            : [], // the sibling does not hold it, so it has to come out
      );
      ruleRemovalRepo.createQueryBuilder.mockReturnValue(
        makeRuleRemovalQb([]) as any,
      );
      mediaServer.removeBatchFromCollection.mockResolvedValue({
        refused: ['item-1'],
        unknown: [],
      });
      collectionMediaRepo.delete.mockClear();
      ruleRemovalRepo.delete.mockClear();
      collectionRepo.save.mockClear();

      const result = await service.deactivateCollection(collection.id);

      expect(result.status).toBe('NOK');
      expect(collectionMediaRepo.delete).not.toHaveBeenCalled();
      expect(ruleRemovalRepo.delete).not.toHaveBeenCalled();
      expect(collectionRepo.save).not.toHaveBeenCalled();
    });

    // An unreachable server must still not block an ordinary deactivation.
    it('deactivates anyway when an unshared delete fails, keeping the link', async () => {
      const collection = createCollection({
        id: 50,
        mediaServerId: 'own-collection',
      });
      collectionRepo.findOne.mockResolvedValue(collection);
      collectionRepo.count.mockResolvedValue(0);
      collectionRepo.save.mockImplementation(async (c) => c as Collection);
      collectionRepo.save.mockClear();
      jest.spyOn(service, 'addLogRecord').mockResolvedValue(undefined);
      mediaServer.deleteCollection.mockRejectedValue(new Error('unreachable'));

      const result = await service.deactivateCollection(collection.id);

      expect(result.status).toBe('OK');
      expect(collectionRepo.save).toHaveBeenCalledWith(
        expect.objectContaining({
          id: 50,
          isActive: false,
          mediaServerId: 'own-collection',
        }),
      );
    });

    it('untags the members of a deactivated collection that tags its content', async () => {
      const collection = createCollection({
        id: 51,
        mediaServerId: 'own-collection',
        tagInArr: true,
      });
      const member = Object.assign(new CollectionMedia(), {
        id: 1,
        collectionId: 51,
        mediaServerId: 'm1',
      });
      collectionRepo.findOne.mockResolvedValue(collection);
      collectionRepo.count.mockResolvedValue(0);
      collectionRepo.save.mockImplementation(async (c) => c as Collection);
      collectionMediaRepo.find.mockResolvedValue([member]);
      jest.spyOn(service, 'addLogRecord').mockResolvedValue(undefined);

      await service.deactivateCollection(collection.id);

      expect(servarrTagService.syncMembershipTags).toHaveBeenCalledWith(
        collection,
        [],
        [member],
      );
    });

    it('stopMediaServerSync leaves a shared collection instead of deleting it', async () => {
      const collection = createCollection({
        id: 37,
        mediaServerId: 'shared-collection',
        keepInMaintainerrOnly: true,
      });
      const sibling = createCollection({
        id: 99,
        mediaServerId: 'shared-collection',
      });
      ruleRemovalRepo.createQueryBuilder.mockReturnValue(
        makeRuleRemovalQb([]) as any,
      );
      collectionRepo.count.mockResolvedValue(1);
      collectionRepo.find.mockResolvedValue([sibling]);
      collectionRepo.save.mockImplementation(async (c) => c as Collection);
      collectionMediaRepo.find.mockImplementation(async (options: any) => {
        const id = options?.where?.collectionId;
        // ours: item-1 (only us) and item-shared (the sibling holds it too)
        return id === 37
          ? [
              createCollectionMedia(collection, { mediaServerId: 'item-1' }),
              createCollectionMedia(collection, {
                mediaServerId: 'item-shared',
              }),
            ]
          : [createCollectionMedia(sibling, { mediaServerId: 'item-shared' })];
      });

      const result = await service.stopMediaServerSync(collection);

      expect(mediaServer.deleteCollection).not.toHaveBeenCalled();
      // only what the sibling does not hold comes out
      expect(mediaServer.removeBatchFromCollection).toHaveBeenCalledWith(
        'shared-collection',
        ['item-1'],
      );
      expect(result.mediaServerId).toBeNull();
    });

    // removeBatchFromCollection reports failures by returning ids, not by
    // throwing. An item left behind is a foreign child to the sibling (#2766).
    // A rule-removed item has no collection_media row; only its marker says the
    // server may still hold it. Leaving without it strands the item for the
    // sibling to adopt (#2766/#3298).
    it('stopMediaServerSync takes pending rule-removal markers out too', async () => {
      const collection = createCollection({
        id: 41,
        mediaServerId: 'shared-collection',
        keepInMaintainerrOnly: true,
      });
      ruleRemovalRepo.createQueryBuilder.mockReturnValue(
        makeRuleRemovalQb([{ mediaServerId: 'item-ghost' }]) as any,
      );
      collectionRepo.count.mockResolvedValue(1);
      collectionRepo.find.mockResolvedValue([
        createCollection({ id: 96, mediaServerId: 'shared-collection' }),
      ]);
      collectionRepo.save.mockImplementation(async (c) => c as Collection);
      collectionMediaRepo.find.mockImplementation(async (options: any) =>
        options?.where?.collectionId === 41
          ? [createCollectionMedia(collection, { mediaServerId: 'item-1' })]
          : [],
      );
      mediaServer.removeBatchFromCollection.mockResolvedValue({
        refused: [],
        unknown: [],
      });

      const result = await service.stopMediaServerSync(collection);

      expect(mediaServer.removeBatchFromCollection).toHaveBeenCalledWith(
        'shared-collection',
        ['item-1', 'item-ghost'],
      );
      expect(result.mediaServerId).toBeNull();
    });

    // Partial success is normal for the batch API. An id that did come out is
    // resolved; only the ones left behind keep their marker (#3344).
    it('stopMediaServerSync clears only the markers whose removal landed', async () => {
      const collection = createCollection({
        id: 45,
        mediaServerId: 'shared-collection',
        keepInMaintainerrOnly: true,
      });
      const qb = makeRuleRemovalQb([
        { mediaServerId: 'ghost-gone' },
        { mediaServerId: 'ghost-kept' },
      ]);
      ruleRemovalRepo.createQueryBuilder.mockReturnValue(qb as any);
      collectionRepo.count.mockResolvedValue(1);
      collectionRepo.find.mockResolvedValue([
        createCollection({ id: 93, mediaServerId: 'shared-collection' }),
      ]);
      collectionMediaRepo.find.mockResolvedValue([]);
      mediaServer.removeBatchFromCollection.mockResolvedValue({
        refused: ['ghost-kept'],
        unknown: [],
      });

      const result = await service.stopMediaServerSync(collection);

      expect(qb.andWhere).toHaveBeenCalledWith('mediaServerId IN (:...ids)', {
        ids: ['ghost-gone'],
      });
      expect(result.mediaServerId).toBe('shared-collection');
    });

    // Nothing came out, so nothing is resolved: the link and every marker stay
    // for the next run to retry.
    it('stopMediaServerSync keeps the link and its markers when nothing came out', async () => {
      const collection = createCollection({
        id: 40,
        mediaServerId: 'shared-collection',
        keepInMaintainerrOnly: true,
      });
      const qb = makeRuleRemovalQb([{ mediaServerId: 'item-ghost' }]);
      ruleRemovalRepo.createQueryBuilder.mockReturnValue(qb as any);
      collectionRepo.count.mockResolvedValue(1);
      collectionRepo.find.mockResolvedValue([
        createCollection({ id: 97, mediaServerId: 'shared-collection' }),
      ]);
      collectionMediaRepo.find.mockImplementation(async (options: any) =>
        options?.where?.collectionId === 40
          ? [createCollectionMedia(collection, { mediaServerId: 'item-1' })]
          : [],
      );
      mediaServer.removeBatchFromCollection.mockResolvedValue({
        refused: ['item-1', 'item-ghost'],
        unknown: [],
      });

      const result = await service.stopMediaServerSync(collection);

      expect(result.mediaServerId).toBe('shared-collection');
      expect(collectionRepo.save).not.toHaveBeenCalled();
      expect(qb.delete).not.toHaveBeenCalled();
    });

    it('stopMediaServerSync keeps the link when it cannot leave a shared collection', async () => {
      const collection = createCollection({
        id: 39,
        mediaServerId: 'shared-collection',
        keepInMaintainerrOnly: true,
      });
      ruleRemovalRepo.createQueryBuilder.mockReturnValue(
        makeRuleRemovalQb([]) as any,
      );
      collectionRepo.count.mockResolvedValue(1);
      collectionRepo.find.mockResolvedValue([
        createCollection({ id: 98, mediaServerId: 'shared-collection' }),
      ]);
      collectionMediaRepo.find.mockImplementation(async (options: any) =>
        options?.where?.collectionId === 39
          ? [createCollectionMedia(collection, { mediaServerId: 'item-1' })]
          : [],
      );
      mediaServer.removeBatchFromCollection.mockRejectedValue(
        new Error('unreachable'),
      );

      const result = await service.stopMediaServerSync(collection);

      expect(result.mediaServerId).toBe('shared-collection');
      expect(collectionRepo.save).not.toHaveBeenCalled();
    });

    it('stopMediaServerSync leaves a custom collection alone', async () => {
      const collection = createCollection({
        id: 34,
        mediaServerId: 'user-made-collection',
        manualCollection: true,
      });

      await service.stopMediaServerSync(collection);

      expect(mediaServer.deleteCollection).not.toHaveBeenCalled();
    });

    // A refused delete keeps the link (#3344). The reconcile is what runs again
    // on its own, so it has to retry - otherwise the collection stays on the
    // media server for good.
    it('retries a refused teardown on the next reconcile', async () => {
      const collection = createCollection({
        id: 35,
        mediaServerId: 'remote-collection',
        keepInMaintainerrOnly: true,
      });
      collectionRepo.save.mockImplementation(async (c) => c as Collection);
      const adopt = jest.spyOn(service, 'findMediaServerCollection');

      const reconciled =
        await service.checkAutomaticMediaServerLink(collection);

      expect(mediaServer.deleteCollection).toHaveBeenCalledWith(
        'remote-collection',
      );
      expect(reconciled.mediaServerId).toBeNull();
      expect(adopt).not.toHaveBeenCalled();
    });
  });
});
