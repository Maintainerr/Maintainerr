import {
  Application,
  MaintainerrEvent,
  MediaServerFeature,
  MediaServerType,
  ServarrAction,
  supportsFeature as serverSupportsFeature,
} from '@maintainerr/contracts';
import { EventEmitter2 } from '@nestjs/event-emitter';
import {
  createMediaItem,
  createMockLogger,
  createMockServarrTagService,
} from '../../../../test/utils/data';
import { MediaServerFactory } from '../../api/media-server/media-server.factory';
import { TracearrApiService } from '../../api/tracearr-api/tracearr-api.service';
import { CollectionsService } from '../../collections/collections.service';
import {
  CollectionMedia,
  CollectionMediaManualMembershipSource,
} from '../../collections/entities/collection_media.entities';
import { RecentlyHandledMediaService } from '../../collections/recently-handled-media.service';
import { SettingsDataService } from '../../settings/settings-data.service';
import { RuleGroupDto } from '../dtos/ruleGroup.dto';
import { Exclusion } from '../entities/exclusion.entities';
import { RuleGroup } from '../entities/rule-group.entities';
import type { ArrLookupCache } from '../helpers/arr-lookup-cache';
import { RuleComparatorServiceFactory } from '../helpers/rule.comparator.service';
import { RulesService } from '../rules.service';
import { RuleExecutorProgressService } from './rule-executor-progress.service';
import { RuleExecutorService } from './rule-executor.service';

describe('RuleExecutorService', () => {
  const createService = (mediaServerType: MediaServerType) => {
    const rulesService = {
      getRuleGroup: jest.fn(),
      getRuleGroupById: jest.fn(),
      getUnavailableApplications: jest.fn().mockResolvedValue([]),
      resetCacheIfGroupUsesRuleThatRequiresIt: jest.fn(),
      getExclusions: jest.fn().mockResolvedValue([]),
    } as unknown as jest.Mocked<RulesService>;

    const mediaServer = {
      getCollectionChildren: jest.fn().mockResolvedValue([]),
      getLibraryContentCount: jest.fn().mockResolvedValue(0),
      getLibraryContents: jest.fn().mockResolvedValue({
        items: [],
        totalSize: 0,
      }),
      supportsFeature: jest.fn((feature: MediaServerFeature) =>
        serverSupportsFeature(mediaServerType, feature),
      ),
      // Both Plex and Jellyfin support the bulk prefetch, so the default mock
      // has to answer it; individual tests override to assert on the calls.
      prefetchWatchHistory: jest.fn().mockResolvedValue(undefined),
    };

    const mediaServerFactory = {
      getService: jest.fn().mockResolvedValue(mediaServer),
      verifyConnection: jest.fn().mockResolvedValue(mediaServer),
    } as unknown as jest.Mocked<MediaServerFactory>;

    const collectionService = {
      getCollection: jest.fn().mockResolvedValue({
        id: 1,
        title: 'Test Collection',
        mediaServerId: 'coll-1',
        manualCollection: false,
      }),
      isMediaServerCollectionShared: jest.fn().mockResolvedValue(false),
      getSiblingRuleOwnedMediaServerIds: jest
        .fn()
        .mockResolvedValue(new Set<string>()),
      getSiblingMemberMediaServerIds: jest
        .fn()
        .mockResolvedValue(new Set<string>()),
      reconcileRuleRemovedOrphans: jest
        .fn()
        .mockResolvedValue(new Set<string>()),
      reconcileSharedManualCollectionState: jest
        .fn()
        .mockResolvedValue(undefined),
      relinkManualCollection: jest.fn().mockImplementation(async (c) => c),
      getCollectionMedia: jest.fn().mockResolvedValue([
        {
          mediaServerId: 'm1',
          isManual: false,
          includedByRule: true,
          manualMembershipSource: null,
        },
      ]),
      getCollectionMediaServerIds: jest
        .fn()
        .mockResolvedValue(new Set<string>()),
      setCollectionMediaRuleEvaluationFailed: jest
        .fn()
        .mockResolvedValue(undefined),
      addToCollection: jest.fn().mockImplementation(async (id, items) => {
        return {
          id: 1,
          mediaServerId: 'coll-1',
          title: 'Test Collection',
          addedCount: items?.length ?? 0,
        };
      }),
      addToCollectionWithResolvedLink: jest
        .fn()
        .mockImplementation(async (collection, items) => {
          return {
            id: 1,
            mediaServerId: 'coll-1',
            title: 'Test Collection',
            addedCount: items?.length ?? 0,
          };
        }),
      syncMediaServerChildrenToCollection: jest
        .fn()
        .mockImplementation(async (collection, items) => {
          return {
            id: 1,
            mediaServerId: 'coll-1',
            title: 'Test Collection',
            addedCount: items?.length ?? 0,
          };
        }),
      removeFromCollection: jest.fn().mockResolvedValue(undefined),
      removeFromCollectionWithResolvedLink: jest
        .fn()
        .mockImplementation(async (collection) => collection),
      saveCollection: jest.fn().mockResolvedValue(undefined),
      checkAutomaticMediaServerLink: jest
        .fn()
        .mockImplementation(async (c) => c),
    } as unknown as jest.Mocked<CollectionsService>;

    const settings = {
      media_server_type: mediaServerType,
      testSetup: jest.fn().mockResolvedValue(true),
    } as unknown as jest.Mocked<SettingsDataService>;

    const comparatorFactory = {
      create: jest.fn().mockReturnValue({
        executeRulesWithData: jest.fn().mockResolvedValue({
          stats: [],
          data: [],
          transientFailureMediaIds: new Set<string>(),
        }),
      }),
    } as unknown as jest.Mocked<RuleComparatorServiceFactory>;

    const eventEmitter = {
      emit: jest.fn(),
    } as unknown as jest.Mocked<EventEmitter2>;

    const progressManager = {
      initialize: jest.fn(),
      incrementProcessed: jest.fn(),
      reset: jest.fn(),
    } as unknown as jest.Mocked<RuleExecutorProgressService>;

    const logger = createMockLogger();

    const recentlyHandledMedia = new RecentlyHandledMediaService();
    const tracearrApi = {
      prefetchHistory: jest.fn().mockResolvedValue(undefined),
    } as unknown as jest.Mocked<TracearrApiService>;

    const servarrTagService = createMockServarrTagService();
    const service = new RuleExecutorService(
      rulesService,
      mediaServerFactory,
      collectionService,
      settings,
      comparatorFactory,
      eventEmitter,
      progressManager,
      logger,
      recentlyHandledMedia,
      servarrTagService,
      tracearrApi,
    );

    return {
      service,
      rulesService,
      mediaServerFactory,
      mediaServer,
      collectionService,
      settings,
      eventEmitter,
      progressManager,
      logger,
      recentlyHandledMedia,
      servarrTagService,
      tracearrApi,
      comparatorFactory,
    };
  };

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('does not remove collection items when Jellyfin returns empty children (sync delay workaround)', async () => {
    const { service, collectionService } = createService(
      MediaServerType.JELLYFIN,
    );

    await (
      service as unknown as {
        syncManualMediaServerToCollectionDB: (
          ruleGroup: {
            id: number;
            collectionId: number;
          },
          collectionSyncChanges: {
            addedMediaServerIds: Set<string>;
            removedMediaServerIds: Set<string>;
          },
        ) => Promise<void>;
      }
    ).syncManualMediaServerToCollectionDB(
      { id: 10, collectionId: 1 },
      {
        addedMediaServerIds: new Set(),
        removedMediaServerIds: new Set(),
      },
    );

    expect(collectionService.removeFromCollection).not.toHaveBeenCalled();
  });

  it('reconciles rule-removed markers even when the collection enumerates empty (Plex: trustworthy)', async () => {
    const { service, mediaServer, collectionService } = createService(
      MediaServerType.PLEX,
    );
    mediaServer.getCollectionChildren.mockResolvedValue([]); // empty snapshot
    collectionService.getCollectionMedia.mockResolvedValue([]);

    await (
      service as unknown as {
        syncManualMediaServerToCollectionDB: (
          ruleGroup: { id: number; collectionId: number },
          collectionSyncChanges: {
            addedMediaServerIds: Set<string>;
            removedMediaServerIds: Set<string>;
          },
        ) => Promise<void>;
      }
    ).syncManualMediaServerToCollectionDB(
      { id: 10, collectionId: 1 },
      { addedMediaServerIds: new Set(), removedMediaServerIds: new Set() },
    );

    // A propagated removal's marker must still be reconcilable on an empty
    // child list; for Plex an empty read is a trustworthy "gone" signal.
    expect(collectionService.reconcileRuleRemovedOrphans).toHaveBeenCalledTimes(
      1,
    );
    const [, childrenArg, , trustworthy] =
      collectionService.reconcileRuleRemovedOrphans.mock.calls[0];
    expect(childrenArg).toEqual([]);
    expect(trustworthy).toBe(true);
  });

  // The decision follows the capability, not the configured server. Branching on
  // the type in the shared layer is what the architecture guardrails forbid, and
  // it would silently hand a fourth media server Plex's answer.
  it('trusts an empty child list only when the server declares the capability', async () => {
    const { service, mediaServer, collectionService } = createService(
      MediaServerType.PLEX,
    );
    mediaServer.getCollectionChildren.mockResolvedValue([]);
    collectionService.getCollectionMedia.mockResolvedValue([]);
    mediaServer.supportsFeature.mockImplementation(
      (feature: MediaServerFeature) =>
        feature !== MediaServerFeature.TRUSTWORTHY_EMPTY_COLLECTION,
    );

    await (
      service as unknown as {
        syncManualMediaServerToCollectionDB: (
          ruleGroup: { id: number; collectionId: number },
          collectionSyncChanges: {
            addedMediaServerIds: Set<string>;
            removedMediaServerIds: Set<string>;
          },
        ) => Promise<void>;
      }
    ).syncManualMediaServerToCollectionDB(
      { id: 10, collectionId: 1 },
      { addedMediaServerIds: new Set(), removedMediaServerIds: new Set() },
    );

    expect(collectionService.reconcileRuleRemovedOrphans.mock.calls[0][3]).toBe(
      false,
    );
  });

  it('does not emit a failed rule notification when a rule group finishes successfully', async () => {
    const { service, rulesService, eventEmitter } = createService(
      MediaServerType.JELLYFIN,
    );

    const ruleGroup = {
      id: 10,
      name: 'Filmer',
      isActive: true,
      libraryId: 'library-1',
      useRules: true,
      rules: [],
      collectionId: 1,
      collection: { title: 'Test Collection' },
    };

    rulesService.getRuleGroup.mockResolvedValue(ruleGroup as any);
    rulesService.getRuleGroupById.mockResolvedValue(ruleGroup as any);

    await expect(
      service.executeForRuleGroups(10, new AbortController().signal),
    ).resolves.toEqual({ status: 'success' });

    expect(eventEmitter.emit).not.toHaveBeenCalledWith(
      MaintainerrEvent.RuleHandler_Failed,
      expect.anything(),
    );
    expect(eventEmitter.emit).toHaveBeenCalledWith(
      MaintainerrEvent.RuleHandler_Finished,
      expect.objectContaining({
        message: "Finished execution of rule 'Filmer'",
      }),
    );
  });

  it.each([
    ['success', new AbortController().signal],
    ['aborted', AbortSignal.abort()],
  ])(
    'reports the membership change of a run that ended as %s',
    async (status, abortSignal) => {
      const { service, rulesService, collectionService, eventEmitter } =
        createService(MediaServerType.PLEX);
      const ruleGroup = {
        id: 10,
        name: 'Unwatched',
        isActive: true,
        libraryId: 'library-1',
        useRules: true,
        rules: [],
        collectionId: 1,
        collection: {
          id: 1,
          title: 'Test Collection',
          arrAction: ServarrAction.DO_NOTHING,
        },
        notifications: [{ id: 4 }],
      };
      rulesService.getRuleGroup.mockResolvedValue(ruleGroup as any);
      rulesService.getRuleGroupById.mockResolvedValue(ruleGroup as any);
      collectionService.getCollectionMediaServerIds
        .mockResolvedValueOnce(new Set(['kept', 'dropped']))
        .mockResolvedValueOnce(new Set(['kept', 'new-1', 'new-2']));

      await service.executeForRuleGroups(10, abortSignal);

      expect(eventEmitter.emit).toHaveBeenCalledWith(
        MaintainerrEvent.RuleGroup_Executed,
        {
          name: 'Unwatched',
          status,
          notificationIds: [4],
          collectionName: 'Test Collection',
          action: ServarrAction.DO_NOTHING,
          members: { added: 2, removed: 1, total: 3 },
        },
      );
    },
  );

  it('prefetches Tracearr history once for a rule group that uses Tracearr', async () => {
    const { service, rulesService, tracearrApi } = createService(
      MediaServerType.JELLYFIN,
    );
    const ruleGroup = {
      id: 12,
      name: 'Tracearr history group',
      isActive: true,
      libraryId: 'library-1',
      useRules: true,
      rules: [
        {
          ruleJson: JSON.stringify({
            firstVal: [Application.TRACEARR, 3],
            action: 0,
            operator: null,
            section: 0,
          }),
          section: 0,
        },
      ],
      collectionId: 1,
      collection: { title: 'Test Collection' },
    };
    rulesService.getRuleGroup.mockResolvedValue(ruleGroup as any);
    rulesService.getRuleGroupById.mockResolvedValue(ruleGroup as any);

    await expect(
      service.executeForRuleGroups(12, new AbortController().signal),
    ).resolves.toEqual({ status: 'success' });

    expect(tracearrApi.prefetchHistory).toHaveBeenCalledTimes(1);
  });

  // A show read across two playlist snapshots counts against both.
  it('keeps one playlist snapshot for the whole run, across pages', async () => {
    const { service, rulesService, comparatorFactory, mediaServer } =
      createService(MediaServerType.PLEX);
    // One item more than a page, so the run evaluates two pages.
    mediaServer.getLibraryContents.mockResolvedValue({
      items: [],
      totalSize: 51,
    });
    const ruleGroup = {
      id: 13,
      name: 'Playlist group',
      isActive: true,
      libraryId: 'library-1',
      useRules: true,
      rules: [],
      collectionId: 1,
      collection: { title: 'Test Collection' },
    };
    rulesService.getRuleGroup.mockResolvedValue(ruleGroup as any);
    rulesService.getRuleGroupById.mockResolvedValue(ruleGroup as any);
    let reads = 0;
    const read = () => Promise.resolve(++reads);
    const seen: number[] = [];
    (
      comparatorFactory.create().executeRulesWithData as jest.Mock
    ).mockImplementation(
      async (_group, _data, _progress, _signal, runReads: ArrLookupCache) => {
        seen.push(await runReads.memoize('plex:playlists', read));
        return {
          stats: [],
          data: [],
          transientFailureMediaIds: new Set<string>(),
        };
      },
    );

    await service.executeForRuleGroups(13, new AbortController().signal);

    expect(seen).toEqual([1, 1]);
  });

  it('emits a single failed rule notification when collection handling fails', async () => {
    const { service, rulesService, collectionService, eventEmitter } =
      createService(MediaServerType.JELLYFIN);

    const ruleGroup = {
      id: 11,
      name: 'Serier SEASON',
      isActive: true,
      libraryId: 'library-1',
      useRules: true,
      rules: [],
      collectionId: 1,
      collection: { title: 'Missing Collection' },
    };

    rulesService.getRuleGroup.mockResolvedValue(ruleGroup as any);
    rulesService.getRuleGroupById.mockResolvedValue(ruleGroup as any);
    collectionService.getCollection.mockResolvedValue(undefined as any);

    await expect(
      service.executeForRuleGroups(11, new AbortController().signal),
    ).resolves.toEqual({
      status: 'failed',
      failedPayload: expect.objectContaining({
        collectionName: 'Missing Collection',
        identifier: { type: 'rulegroup', value: 11 },
      }),
    });

    const failedEvents = eventEmitter.emit.mock.calls.filter(
      ([eventName]) => eventName === MaintainerrEvent.RuleHandler_Failed,
    );

    expect(failedEvents).toHaveLength(1);
    expect(failedEvents[0][1]).toEqual(
      expect.objectContaining({
        collectionName: 'Missing Collection',
        identifier: { type: 'rulegroup', value: 11 },
      }),
    );
    expect(eventEmitter.emit).toHaveBeenCalledWith(
      MaintainerrEvent.RuleHandler_Finished,
      expect.objectContaining({
        message: "Finished execution of rule 'Serier SEASON' with errors.",
      }),
    );
  });

  it('skips media server sync when an automatic collection link is stale', async () => {
    const { service, mediaServer, collectionService, logger } = createService(
      MediaServerType.JELLYFIN,
    );

    collectionService.checkAutomaticMediaServerLink.mockResolvedValue({
      id: 1,
      title: 'Test Collection',
      mediaServerId: null,
      manualCollection: false,
    } as any);

    await (
      service as unknown as {
        syncManualMediaServerToCollectionDB: (
          ruleGroup: {
            id: number;
            collectionId: number;
          },
          collectionSyncChanges: {
            addedMediaServerIds: Set<string>;
            removedMediaServerIds: Set<string>;
          },
        ) => Promise<void>;
      }
    ).syncManualMediaServerToCollectionDB(
      { id: 10, collectionId: 1 },
      {
        addedMediaServerIds: new Set(),
        removedMediaServerIds: new Set(),
      },
    );

    expect(collectionService.checkAutomaticMediaServerLink).toHaveBeenCalled();
    expect(mediaServer.getCollectionChildren).not.toHaveBeenCalled();
    expect(
      collectionService.syncMediaServerChildrenToCollection,
    ).not.toHaveBeenCalled();
    expect(collectionService.removeFromCollection).not.toHaveBeenCalled();
    expect(logger.debug).toHaveBeenCalledWith(
      "Skipping media server sync for 'Test Collection' - no media server collection exists.",
    );
  });

  it('skips manual import using the pre-run link snapshot even when the collection now reports as linked', async () => {
    const { service, mediaServer, collectionService, logger } = createService(
      MediaServerType.JELLYFIN,
    );

    // Mirrors production: by sync time the collection already has a
    // mediaServerId because handleCollection linked it to a pre-existing,
    // same-named BoxSet earlier in this run. The pre-run snapshot (false) must
    // still win so the BoxSet's existing contents are NOT absorbed as manual.
    collectionService.getCollection.mockResolvedValue({
      id: 1,
      title: 'Test Collection',
      mediaServerId: 'coll-1',
      manualCollection: false,
    } as any);
    collectionService.checkAutomaticMediaServerLink.mockResolvedValue({
      id: 1,
      title: 'Test Collection',
      mediaServerId: 'coll-1',
      manualCollection: false,
    } as any);
    collectionService.getCollectionMedia.mockResolvedValue([]);
    mediaServer.getCollectionChildren.mockResolvedValue([{ id: 'm-existing' }]);

    await (
      service as unknown as {
        syncManualMediaServerToCollectionDB: (
          ruleGroup: { id: number; collectionId: number },
          collectionSyncChanges: {
            addedMediaServerIds: Set<string>;
            removedMediaServerIds: Set<string>;
          },
          collectionLinkedBeforeRun: boolean,
        ) => Promise<void>;
      }
    ).syncManualMediaServerToCollectionDB(
      { id: 10, collectionId: 1 },
      {
        addedMediaServerIds: new Set(),
        removedMediaServerIds: new Set(),
      },
      false,
    );

    expect(
      collectionService.syncMediaServerChildrenToCollection,
    ).not.toHaveBeenCalled();
    expect(logger.debug).toHaveBeenCalledWith(
      "Skipping manual child import for newly linked automatic collection 'Test Collection' to avoid marking existing collection contents as manual.",
    );
  });

  it('skips importing items that are rule-owned by sibling automatic collections', async () => {
    const { service, mediaServer, collectionService } = createService(
      MediaServerType.PLEX,
    );

    collectionService.getCollection.mockResolvedValue({
      id: 1,
      title: 'Shared Title',
      mediaServerId: 'coll-1',
      manualCollection: false,
    } as any);
    collectionService.checkAutomaticMediaServerLink.mockResolvedValue({
      id: 1,
      title: 'Shared Title',
      mediaServerId: 'coll-1',
      manualCollection: false,
    } as any);
    collectionService.getCollectionMedia.mockResolvedValue([]);
    collectionService.getSiblingRuleOwnedMediaServerIds.mockResolvedValue(
      new Set(['m-sibling-rule-owned']),
    );
    mediaServer.getCollectionChildren.mockResolvedValue([
      { id: 'm-sibling-rule-owned' },
      { id: 'm-truly-manual' },
    ]);

    await (
      service as unknown as {
        syncManualMediaServerToCollectionDB: (
          ruleGroup: {
            id: number;
            collectionId: number;
          },
          collectionSyncChanges: {
            addedMediaServerIds: Set<string>;
            removedMediaServerIds: Set<string>;
          },
        ) => Promise<void>;
      }
    ).syncManualMediaServerToCollectionDB(
      { id: 10, collectionId: 1 },
      {
        addedMediaServerIds: new Set(),
        removedMediaServerIds: new Set(),
      },
    );

    expect(
      collectionService.syncMediaServerChildrenToCollection,
    ).toHaveBeenCalledTimes(1);
    expect(
      collectionService.syncMediaServerChildrenToCollection,
    ).toHaveBeenCalledWith(
      expect.anything(),
      [expect.objectContaining({ mediaServerId: 'm-truly-manual' })],
      'local',
    );
  });

  it('skips manual child import when sibling ownership lookup fails', async () => {
    const { service, mediaServer, collectionService, logger } = createService(
      MediaServerType.PLEX,
    );

    collectionService.getCollection.mockResolvedValue({
      id: 1,
      title: 'Shared Title',
      mediaServerId: 'coll-1',
      manualCollection: false,
    } as any);
    collectionService.checkAutomaticMediaServerLink.mockResolvedValue({
      id: 1,
      title: 'Shared Title',
      mediaServerId: 'coll-1',
      manualCollection: false,
    } as any);
    collectionService.getCollectionMedia.mockResolvedValue([]);
    collectionService.getSiblingRuleOwnedMediaServerIds.mockRejectedValue(
      new Error('db down'),
    );
    mediaServer.getCollectionChildren.mockResolvedValue([
      { id: 'm-sibling-rule-owned' },
      { id: 'm-truly-manual' },
    ]);

    await (
      service as unknown as {
        syncManualMediaServerToCollectionDB: (
          ruleGroup: { id: number; collectionId: number },
          collectionSyncChanges: {
            addedMediaServerIds: Set<string>;
            removedMediaServerIds: Set<string>;
          },
        ) => Promise<void>;
      }
    ).syncManualMediaServerToCollectionDB(
      { id: 10, collectionId: 1 },
      {
        addedMediaServerIds: new Set(),
        removedMediaServerIds: new Set(),
      },
    );

    expect(
      collectionService.syncMediaServerChildrenToCollection,
    ).not.toHaveBeenCalled();
    expect(logger.warn).toHaveBeenCalledWith(
      expect.stringContaining('Could not determine sibling rule ownership'),
    );
  });

  it('skips importing items a sibling collection holds as manual members', async () => {
    const { service, mediaServer, collectionService } = createService(
      MediaServerType.PLEX,
    );

    collectionService.getCollection.mockResolvedValue({
      id: 1,
      title: 'Shared Title',
      mediaServerId: 'coll-1',
      manualCollection: false,
    } as any);
    collectionService.checkAutomaticMediaServerLink.mockResolvedValue({
      id: 1,
      title: 'Shared Title',
      mediaServerId: 'coll-1',
      manualCollection: false,
    } as any);
    collectionService.getCollectionMedia.mockResolvedValue([]);
    collectionService.getSiblingMemberMediaServerIds.mockResolvedValue(
      new Set(['m-sibling-manual']),
    );
    mediaServer.getCollectionChildren.mockResolvedValue([
      { id: 'm-sibling-manual' },
      { id: 'm-truly-manual' },
    ]);

    await (
      service as unknown as {
        syncManualMediaServerToCollectionDB: (
          ruleGroup: { id: number; collectionId: number },
          collectionSyncChanges: {
            addedMediaServerIds: Set<string>;
            removedMediaServerIds: Set<string>;
          },
        ) => Promise<void>;
      }
    ).syncManualMediaServerToCollectionDB(
      { id: 10, collectionId: 1 },
      {
        addedMediaServerIds: new Set(),
        removedMediaServerIds: new Set(),
      },
    );

    expect(
      collectionService.syncMediaServerChildrenToCollection,
    ).toHaveBeenCalledWith(
      expect.anything(),
      [expect.objectContaining({ mediaServerId: 'm-truly-manual' })],
      'local',
    );
  });

  it('skips manual child import when sibling membership lookup fails', async () => {
    const { service, mediaServer, collectionService, logger } = createService(
      MediaServerType.PLEX,
    );

    collectionService.getCollection.mockResolvedValue({
      id: 1,
      title: 'Shared Title',
      mediaServerId: 'coll-1',
      manualCollection: false,
    } as any);
    collectionService.checkAutomaticMediaServerLink.mockResolvedValue({
      id: 1,
      title: 'Shared Title',
      mediaServerId: 'coll-1',
      manualCollection: false,
    } as any);
    collectionService.getCollectionMedia.mockResolvedValue([]);
    collectionService.getSiblingMemberMediaServerIds.mockRejectedValue(
      new Error('db down'),
    );
    mediaServer.getCollectionChildren.mockResolvedValue([
      { id: 'm-truly-manual' },
    ]);

    await (
      service as unknown as {
        syncManualMediaServerToCollectionDB: (
          ruleGroup: { id: number; collectionId: number },
          collectionSyncChanges: {
            addedMediaServerIds: Set<string>;
            removedMediaServerIds: Set<string>;
          },
        ) => Promise<void>;
      }
    ).syncManualMediaServerToCollectionDB(
      { id: 10, collectionId: 1 },
      {
        addedMediaServerIds: new Set(),
        removedMediaServerIds: new Set(),
      },
    );

    expect(
      collectionService.syncMediaServerChildrenToCollection,
    ).not.toHaveBeenCalled();
    expect(logger.warn).toHaveBeenCalledWith(
      expect.stringContaining('Could not determine sibling membership'),
    );
  });

  it('reconciles shared manual collections through the collection service', async () => {
    const { service, mediaServer, collectionService, logger } = createService(
      MediaServerType.JELLYFIN,
    );

    collectionService.getCollection.mockResolvedValue({
      id: 1,
      title: 'Foreign Movies',
      mediaServerId: 'coll-1',
      manualCollection: true,
      manualCollectionName: 'Leaving Media',
    } as any);
    collectionService.relinkManualCollection.mockResolvedValue({
      id: 1,
      title: 'Foreign Movies',
      mediaServerId: 'coll-1',
      manualCollection: true,
      manualCollectionName: 'Leaving Media',
    } as any);
    collectionService.isMediaServerCollectionShared.mockResolvedValue(true);
    collectionService.getCollectionMedia.mockResolvedValue([]);
    mediaServer.getCollectionChildren.mockResolvedValue([{ id: 'm-shared' }]);

    await (
      service as unknown as {
        syncManualMediaServerToCollectionDB: (
          ruleGroup: {
            id: number;
            collectionId: number;
          },
          collectionSyncChanges: {
            addedMediaServerIds: Set<string>;
            removedMediaServerIds: Set<string>;
          },
        ) => Promise<void>;
      }
    ).syncManualMediaServerToCollectionDB(
      { id: 10, collectionId: 1 },
      {
        addedMediaServerIds: new Set(),
        removedMediaServerIds: new Set(),
      },
    );

    expect(
      collectionService.isMediaServerCollectionShared,
    ).toHaveBeenCalledWith(
      expect.objectContaining({
        id: 1,
        mediaServerId: 'coll-1',
        manualCollection: true,
      }),
    );
    expect(
      collectionService.reconcileSharedManualCollectionState,
    ).toHaveBeenCalledWith(
      expect.objectContaining({
        id: 1,
        mediaServerId: 'coll-1',
        manualCollection: true,
      }),
      {
        addedMediaServerIds: new Set(),
        removedMediaServerIds: new Set(),
        serverChildren: [{ id: 'm-shared' }],
      },
    );
    expect(
      collectionService.syncMediaServerChildrenToCollection,
    ).not.toHaveBeenCalled();
    expect(collectionService.addToCollection).not.toHaveBeenCalled();
    expect(mediaServer.getCollectionChildren).toHaveBeenCalledWith('coll-1');
    expect(logger.log).toHaveBeenCalledWith(
      "Synced collection 'Leaving Media' with media server",
    );
  });

  // A refused teardown leaves the link in place. The collection is still opted
  // out, so the sync must not run against it.
  it('does not sync a collection kept in Maintainerr only whose teardown failed', async () => {
    const { service, collectionService, mediaServer } = createService(
      MediaServerType.JELLYFIN,
    );

    collectionService.checkAutomaticMediaServerLink.mockResolvedValue({
      id: 1,
      title: 'Local Only',
      mediaServerId: 'stale-link',
      manualCollection: false,
      keepInMaintainerrOnly: true,
    } as any);

    await (
      service as unknown as {
        syncManualMediaServerToCollectionDB: (
          ruleGroup: { id: number; collectionId: number },
          collectionSyncChanges: {
            addedMediaServerIds: Set<string>;
            removedMediaServerIds: Set<string>;
          },
        ) => Promise<void>;
      }
    ).syncManualMediaServerToCollectionDB(
      { id: 10, collectionId: 1 },
      { addedMediaServerIds: new Set(), removedMediaServerIds: new Set() },
    );

    // The reconcile still ran - that is what retries the teardown.
    expect(collectionService.checkAutomaticMediaServerLink).toHaveBeenCalled();
    expect(mediaServer.getCollectionChildren).not.toHaveBeenCalled();
    expect(
      collectionService.syncMediaServerChildrenToCollection,
    ).not.toHaveBeenCalled();
    expect(collectionService.removeFromCollection).not.toHaveBeenCalled();
  });

  it('removes collection items on Plex when children are empty', async () => {
    const { service, collectionService } = createService(MediaServerType.PLEX);

    await (
      service as unknown as {
        syncManualMediaServerToCollectionDB: (
          ruleGroup: {
            id: number;
            collectionId: number;
          },
          collectionSyncChanges: {
            addedMediaServerIds: Set<string>;
            removedMediaServerIds: Set<string>;
          },
        ) => Promise<void>;
      }
    ).syncManualMediaServerToCollectionDB(
      { id: 10, collectionId: 1 },
      {
        addedMediaServerIds: new Set(),
        removedMediaServerIds: new Set(),
      },
    );

    expect(collectionService.removeFromCollection).toHaveBeenCalledWith(
      1,
      expect.arrayContaining([
        expect.objectContaining({
          mediaServerId: 'm1',
          reason: { type: 'media_removed_manually' },
        }),
      ]),
      'manual',
    );
  });

  it('skips excluded media when syncing manually added children', async () => {
    const { service, mediaServer, rulesService, collectionService } =
      createService(MediaServerType.JELLYFIN);

    mediaServer.getCollectionChildren.mockResolvedValue([
      { id: 'm-excluded' },
      { id: 'm-allowed-1' },
      { id: 'm-allowed-2' },
    ]);
    collectionService.getCollectionMedia.mockResolvedValue([]);
    rulesService.getExclusions.mockResolvedValue([
      { mediaServerId: 'm-excluded', parent: null },
    ] as any);

    await (
      service as unknown as {
        syncManualMediaServerToCollectionDB: (
          ruleGroup: {
            id: number;
            collectionId: number;
          },
          collectionSyncChanges: {
            addedMediaServerIds: Set<string>;
            removedMediaServerIds: Set<string>;
          },
        ) => Promise<void>;
      }
    ).syncManualMediaServerToCollectionDB(
      { id: 10, collectionId: 1 },
      {
        addedMediaServerIds: new Set(),
        removedMediaServerIds: new Set(),
      },
    );

    expect(
      collectionService.syncMediaServerChildrenToCollection,
    ).toHaveBeenCalledTimes(1);
    expect(
      collectionService.syncMediaServerChildrenToCollection,
    ).toHaveBeenCalledWith(
      expect.objectContaining({ id: 1, mediaServerId: 'coll-1' }),
      [
        {
          mediaServerId: 'm-allowed-1',
          reason: { type: 'media_added_manually' },
        },
        {
          mediaServerId: 'm-allowed-2',
          reason: { type: 'media_added_manually' },
        },
      ],
      'local',
    );
    expect(collectionService.addToCollection).not.toHaveBeenCalled();
  });

  it('only syncs media server children that are missing from the DB', async () => {
    const { service, mediaServer, rulesService, collectionService } =
      createService(MediaServerType.JELLYFIN);

    mediaServer.getCollectionChildren.mockResolvedValue([
      { id: 'm-existing' },
      { id: 'm-missing' },
    ]);
    collectionService.getCollectionMedia.mockResolvedValue([
      { mediaServerId: 'm-existing' },
    ] as any);
    rulesService.getExclusions.mockResolvedValue([] as any);

    await (
      service as unknown as {
        syncManualMediaServerToCollectionDB: (
          ruleGroup: {
            id: number;
            collectionId: number;
          },
          collectionSyncChanges: {
            addedMediaServerIds: Set<string>;
            removedMediaServerIds: Set<string>;
          },
        ) => Promise<void>;
      }
    ).syncManualMediaServerToCollectionDB(
      { id: 10, collectionId: 1 },
      {
        addedMediaServerIds: new Set(),
        removedMediaServerIds: new Set(),
      },
    );

    expect(
      collectionService.syncMediaServerChildrenToCollection,
    ).toHaveBeenCalledTimes(1);
    expect(
      collectionService.syncMediaServerChildrenToCollection,
    ).toHaveBeenCalledWith(
      expect.objectContaining({ id: 1, mediaServerId: 'coll-1' }),
      [
        {
          mediaServerId: 'm-missing',
          reason: { type: 'media_added_manually' },
        },
      ],
      'local',
    );
  });

  it('does not re-add a rule-removed item as manual when media server returns stale children', async () => {
    const { service, mediaServer, collectionService } = createService(
      MediaServerType.PLEX,
    );

    // Media server still returns the item as a child (stale / sync delay)
    mediaServer.getCollectionChildren.mockResolvedValue([{ id: 'm-stale' }]);
    // DB no longer has the item (rule already removed it)
    collectionService.getCollectionMedia.mockResolvedValue([]);

    await (
      service as unknown as {
        syncManualMediaServerToCollectionDB: (
          ruleGroup: {
            id: number;
            collectionId: number;
          },
          collectionSyncChanges: {
            addedMediaServerIds: Set<string>;
            removedMediaServerIds: Set<string>;
          },
        ) => Promise<void>;
      }
    ).syncManualMediaServerToCollectionDB(
      { id: 10, collectionId: 1 },
      {
        addedMediaServerIds: new Set(),
        removedMediaServerIds: new Set(['m-stale']),
      }, // item was removed by rule execution
    );

    // Should NOT be re-added as manual
    expect(
      collectionService.syncMediaServerChildrenToCollection,
    ).not.toHaveBeenCalled();
  });

  it('does not re-adopt a confirmed rule-removal orphan as a manual member (cross-run marker)', async () => {
    const { service, mediaServer, collectionService } = createService(
      MediaServerType.JELLYFIN,
    );

    // The media server still lists the item and the DB no longer has it, but a
    // persisted marker (surfaced by reconcileRuleRemovedOrphans) proves this
    // instance's rule removed it - so it must not be adopted as manual.
    mediaServer.getCollectionChildren.mockResolvedValue([{ id: 'm-orphan' }]);
    collectionService.getCollectionMedia.mockResolvedValue([]);
    collectionService.reconcileRuleRemovedOrphans.mockResolvedValue(
      new Set(['m-orphan']),
    );

    await (
      service as unknown as {
        syncManualMediaServerToCollectionDB: (
          ruleGroup: { id: number; collectionId: number },
          collectionSyncChanges: {
            addedMediaServerIds: Set<string>;
            removedMediaServerIds: Set<string>;
          },
        ) => Promise<void>;
      }
    ).syncManualMediaServerToCollectionDB(
      { id: 10, collectionId: 1 },
      { addedMediaServerIds: new Set(), removedMediaServerIds: new Set() },
    );

    expect(collectionService.reconcileRuleRemovedOrphans).toHaveBeenCalledTimes(
      1,
    );
    expect(
      collectionService.syncMediaServerChildrenToCollection,
    ).not.toHaveBeenCalled();
  });

  it('leaves existing members untouched when child enumeration fails on Plex', async () => {
    const { service, mediaServer, collectionService } = createService(
      MediaServerType.PLEX,
    );

    // A pure-manual member. Plex has no empty-children removal guard, so a
    // failed read collapsing to [] would flag it as "removed manually".
    collectionService.getCollectionMedia.mockResolvedValue([
      {
        mediaServerId: 'm-manual',
        includedByRule: false,
        manualMembershipSource: 'local',
      },
    ] as any);
    mediaServer.getCollectionChildren.mockRejectedValue(new Error('boom'));

    await (
      service as unknown as {
        syncManualMediaServerToCollectionDB: (
          ruleGroup: {
            id: number;
            collectionId: number;
          },
          collectionSyncChanges: {
            addedMediaServerIds: Set<string>;
            removedMediaServerIds: Set<string>;
          },
        ) => Promise<void>;
      }
    ).syncManualMediaServerToCollectionDB(
      { id: 10, collectionId: 1 },
      {
        addedMediaServerIds: new Set(),
        removedMediaServerIds: new Set(),
      },
    );

    expect(collectionService.removeFromCollection).not.toHaveBeenCalled();
    expect(
      collectionService.syncMediaServerChildrenToCollection,
    ).not.toHaveBeenCalled();
  });

  it('adopts only children matching the rule media type as manual members', async () => {
    const { service, mediaServer, collectionService, logger } = createService(
      MediaServerType.JELLYFIN,
    );

    collectionService.getCollectionMedia.mockResolvedValue([]);
    mediaServer.getCollectionChildren.mockResolvedValue([
      {
        id: 'm-season',
        type: 'season',
        title: 'Season 2',
        parentTitle: 'Sample Series',
      },
      {
        id: 'm-episode',
        type: 'episode',
        title: 'Sample Episode',
        grandparentTitle: 'Sample Series',
      },
      { id: 'm-series', type: 'show', title: 'Sample Series' },
    ]);

    await (
      service as unknown as {
        syncManualMediaServerToCollectionDB: (
          ruleGroup: {
            id: number;
            collectionId: number;
            dataType: string;
          },
          collectionSyncChanges: {
            addedMediaServerIds: Set<string>;
            removedMediaServerIds: Set<string>;
          },
        ) => Promise<void>;
      }
    ).syncManualMediaServerToCollectionDB(
      { id: 10, collectionId: 1, dataType: 'season' },
      {
        addedMediaServerIds: new Set(),
        removedMediaServerIds: new Set(),
      },
    );

    expect(
      collectionService.syncMediaServerChildrenToCollection,
    ).toHaveBeenCalledTimes(1);
    expect(
      collectionService.syncMediaServerChildrenToCollection,
    ).toHaveBeenCalledWith(
      expect.anything(),
      [expect.objectContaining({ mediaServerId: 'm-season' })],
      'local',
    );
    expect(logger.log).toHaveBeenCalledWith(
      expect.stringContaining(
        "Importing 1 item(s) present in the media server collection for 'Test Collection'",
      ),
    );
    expect(logger.log).toHaveBeenCalledWith(
      expect.stringContaining("'Sample Series - Season 2' (m-season)"),
    );
  });

  it.each([
    {
      name: 'neither adopts nor drops a child while it is in the media server trash',
      useRules: true,
      imported: ['m-on-disk'],
    },
    {
      name: 'still imports a trashed child for a group that does not use rules',
      useRules: false,
      imported: ['m-trashed', 'm-on-disk'],
    },
  ])('$name', async ({ useRules, imported }) => {
    const { service, mediaServer, collectionService } = createService(
      MediaServerType.PLEX,
    );

    collectionService.getCollectionMedia.mockResolvedValue([
      {
        mediaServerId: 'm-held',
        includedByRule: true,
        manualMembershipSource: null,
      },
    ] as never);
    mediaServer.getCollectionChildren.mockResolvedValue([
      { id: 'm-held', type: 'episode', trashed: true },
      { id: 'm-trashed', type: 'episode', trashed: true },
      { id: 'm-on-disk', type: 'episode' },
    ]);

    await (
      service as unknown as {
        syncManualMediaServerToCollectionDB: (
          ruleGroup: {
            id: number;
            collectionId: number;
            dataType: string;
            useRules: boolean;
          },
          collectionSyncChanges: {
            addedMediaServerIds: Set<string>;
            removedMediaServerIds: Set<string>;
          },
        ) => Promise<void>;
      }
    ).syncManualMediaServerToCollectionDB(
      { id: 10, collectionId: 1, dataType: 'episode', useRules },
      {
        addedMediaServerIds: new Set(),
        removedMediaServerIds: new Set(),
      },
    );

    expect(
      collectionService.syncMediaServerChildrenToCollection,
    ).toHaveBeenCalledWith(
      expect.anything(),
      imported.map((mediaServerId) =>
        expect.objectContaining({ mediaServerId }),
      ),
      'local',
    );
    expect(collectionService.removeFromCollection).not.toHaveBeenCalled();
  });

  it('does not re-run addToCollection with no additions after resyncing a stale link', async () => {
    const { service, collectionService } = createService(
      MediaServerType.JELLYFIN,
    );

    const staleCollection = {
      id: 1,
      title: 'Test Collection',
      mediaServerId: 'stale-coll',
      manualCollection: false,
      deleteAfterDays: 0,
    };

    collectionService.getCollection.mockResolvedValue(staleCollection as any);
    collectionService.getCollectionMedia.mockResolvedValue([
      { mediaServerId: 'm1' },
    ] as any);
    collectionService.checkAutomaticMediaServerLink.mockResolvedValueOnce({
      ...staleCollection,
      mediaServerId: null,
    } as any);
    collectionService.addToCollection.mockResolvedValueOnce({
      ...staleCollection,
      mediaServerId: 'new-coll',
    } as any);
    collectionService.saveCollection.mockImplementation(async (collection) => {
      return collection as any;
    });
    collectionService.removeFromCollection.mockResolvedValue({
      ...staleCollection,
      mediaServerId: 'new-coll',
    } as any);

    (service as any).startTime = new Date();
    (service as any).resultData = [];
    (service as any).statisticsData = [];

    await (service as any).handleCollection({ id: 10, collectionId: 1 });

    expect(collectionService.addToCollection).toHaveBeenCalledTimes(1);
    expect(
      collectionService.addToCollectionWithResolvedLink,
    ).not.toHaveBeenCalled();
    // No member list and no membership flag: addToCollection re-reads the
    // collection's members itself, and the resync must not re-mark them.
    expect(collectionService.addToCollection).toHaveBeenCalledWith(1, []);
    expect(
      collectionService.removeFromCollectionWithResolvedLink,
    ).toHaveBeenCalledWith(
      expect.objectContaining({
        id: 1,
        mediaServerId: 'new-coll',
      }),
      [
        {
          mediaServerId: 'm1',
          reason: {
            type: 'media_removed_by_rule',
            data: undefined,
          },
        },
      ],
      'rule',
    );
  });

  // `manualCollection` says the rule group points at a collection the user made,
  // not that any one membership was added by hand. Passing it as the membership
  // flag stamped every rule-owned row as manual, which rules can never remove
  // while the worker still ages it into deleteAfterDays.
  it("does not mark a manual collection's members as manual when resyncing a stale link", async () => {
    const { service, collectionService } = createService(
      MediaServerType.JELLYFIN,
    );

    const staleCollection = {
      id: 1,
      title: 'Test Collection',
      mediaServerId: 'stale-coll',
      manualCollection: true,
      manualCollectionName: 'User Made Collection',
      deleteAfterDays: 0,
    };

    collectionService.getCollection.mockResolvedValue(staleCollection as any);
    collectionService.getCollectionMedia.mockResolvedValue([
      { mediaServerId: 'm1', includedByRule: true },
    ] as any);
    collectionService.checkAutomaticMediaServerLink.mockResolvedValueOnce({
      ...staleCollection,
      mediaServerId: null,
    } as any);
    collectionService.addToCollection.mockResolvedValueOnce({
      ...staleCollection,
      mediaServerId: 'new-coll',
    } as any);
    collectionService.saveCollection.mockImplementation(
      async (collection) => collection as any,
    );

    (service as any).startTime = new Date();
    (service as any).resultData = [];
    (service as any).statisticsData = [];

    await (service as any).handleCollection({ id: 10, collectionId: 1 });

    expect(collectionService.addToCollection).toHaveBeenCalledWith(1, []);
    expect(collectionService.addToCollection).not.toHaveBeenCalledWith(
      expect.anything(),
      expect.anything(),
      true,
    );
  });

  // The resync exists to rebuild a media-server collection that went missing. A
  // collection kept in Maintainerr only has none by design, so running it every
  // time just re-marks every member and writes an "Added" log record per item.
  it('does not resync a collection kept in Maintainerr only', async () => {
    const { service, collectionService } = createService(MediaServerType.PLEX);

    const localOnly = {
      id: 1,
      title: 'Local Only',
      libraryId: '1',
      mediaServerId: null,
      manualCollection: false,
      keepInMaintainerrOnly: true,
      deleteAfterDays: 0,
    };

    collectionService.getCollection.mockResolvedValue(localOnly as any);
    collectionService.getCollectionMedia.mockResolvedValue([
      { mediaServerId: 'm1' },
    ] as any);
    collectionService.saveCollection.mockImplementation(
      async (collection) => collection as any,
    );
    collectionService.removeFromCollection.mockResolvedValue(localOnly as any);
    collectionService.removeFromCollectionWithResolvedLink.mockResolvedValue(
      localOnly as any,
    );

    (service as any).startTime = new Date();
    (service as any).resultData = [];
    (service as any).statisticsData = [];

    await (service as any).handleCollection({ id: 10, collectionId: 1 });

    expect(collectionService.addToCollection).not.toHaveBeenCalled();
  });

  it('reuses the reconciled collection link for additions later in the same run', async () => {
    const { service, collectionService } = createService(
      MediaServerType.JELLYFIN,
    );

    const staleCollection = {
      id: 1,
      title: 'Test Collection',
      mediaServerId: 'stale-coll',
      manualCollection: false,
      deleteAfterDays: 0,
    };

    collectionService.getCollection.mockResolvedValue(staleCollection as any);
    collectionService.getCollectionMedia.mockResolvedValue([
      { mediaServerId: 'm1' },
    ] as any);
    collectionService.checkAutomaticMediaServerLink.mockResolvedValueOnce({
      ...staleCollection,
      mediaServerId: null,
    } as any);
    collectionService.addToCollection
      .mockResolvedValueOnce({
        ...staleCollection,
        mediaServerId: 'new-coll',
      } as any)
      .mockResolvedValueOnce({
        ...staleCollection,
        mediaServerId: 'new-coll',
      } as any);
    collectionService.saveCollection.mockImplementation(async (collection) => {
      return collection as any;
    });
    collectionService.removeFromCollection.mockResolvedValue({
      ...staleCollection,
      mediaServerId: 'new-coll',
    } as any);

    (service as any).startTime = new Date();
    (service as any).resultData = [{ id: 'm2' }];
    (service as any).statisticsData = [];

    await (service as any).handleCollection({ id: 10, collectionId: 1 });

    expect(
      collectionService.addToCollectionWithResolvedLink,
    ).toHaveBeenCalledWith(
      expect.objectContaining({
        id: 1,
        mediaServerId: 'new-coll',
      }),
      [
        {
          mediaServerId: 'm2',
          reason: {
            type: 'media_added_by_rule',
            data: undefined,
          },
        },
      ],
    );
  });

  it('emits failed and skips execution when rule group has no library assigned', async () => {
    const { service, rulesService, eventEmitter, progressManager } =
      createService(MediaServerType.JELLYFIN);

    rulesService.getRuleGroup.mockResolvedValue({
      id: 77,
      name: 'No Library Group',
      isActive: true,
      libraryId: '',
    } as any);

    const abortController = new AbortController();

    await expect(
      service.executeForRuleGroups(77, abortController.signal),
    ).resolves.toEqual({
      status: 'failed',
      failedPayload: expect.objectContaining({
        collectionName: 'No Library Group',
        identifier: { type: 'rulegroup', value: 77 },
      }),
    });

    expect(eventEmitter.emit).toHaveBeenCalledWith(
      MaintainerrEvent.RuleHandler_Failed,
      expect.objectContaining({
        collectionName: 'No Library Group',
        identifier: { type: 'rulegroup', value: 77 },
      }),
    );
    expect(progressManager.reset).toHaveBeenCalled();
  });

  it('fails the rule group when the media server is unreachable', async () => {
    const { service, rulesService, mediaServerFactory, eventEmitter, logger } =
      createService(MediaServerType.PLEX);

    const ruleGroup = {
      id: 55,
      name: 'Reduce movie quality',
      isActive: true,
      libraryId: 'library-1',
      useRules: true,
      rules: [],
      collectionId: 1,
      collection: { title: 'Movies' },
    };

    rulesService.getRuleGroup.mockResolvedValue(ruleGroup as any);
    mediaServerFactory.verifyConnection.mockRejectedValue(
      new Error('Media server still unreachable after re-initialization'),
    );

    await expect(
      service.executeForRuleGroups(55, new AbortController().signal),
    ).resolves.toEqual({
      status: 'failed',
      failedPayload: expect.objectContaining({
        collectionName: 'Movies',
        identifier: { type: 'rulegroup', value: 55 },
      }),
      reason: 'media-server-unreachable',
    });

    expect(mediaServerFactory.verifyConnection).toHaveBeenCalledTimes(1);
    expect(logger.warn).toHaveBeenCalledWith(
      "Media server unreachable. Skipping execution of rule 'Reduce movie quality'.",
    );
    expect(eventEmitter.emit).toHaveBeenCalledWith(
      MaintainerrEvent.RuleHandler_Failed,
      expect.anything(),
    );
  });

  it('does not emit started and still cleans up when execution was already aborted before starting', async () => {
    const {
      service,
      rulesService,
      eventEmitter,
      progressManager,
      mediaServerFactory,
      logger,
    } = createService(MediaServerType.JELLYFIN);

    rulesService.getRuleGroup.mockResolvedValue({
      id: 77,
      name: 'Aborted Group',
      isActive: true,
      libraryId: 'library-1',
      rules: [],
      useRules: false,
    } as any);

    const abortController = new AbortController();
    abortController.abort();

    await expect(
      service.executeForRuleGroups(77, abortController.signal),
    ).resolves.toEqual({ status: 'aborted' });

    expect(eventEmitter.emit).not.toHaveBeenCalledWith(
      MaintainerrEvent.RuleHandler_Started,
      expect.anything(),
    );
    expect(mediaServerFactory.verifyConnection).not.toHaveBeenCalled();
    expect(logger.log).toHaveBeenCalledWith(
      "Execution of rule 'Aborted Group' was aborted.",
    );
    expect(progressManager.reset).toHaveBeenCalled();
    expect(eventEmitter.emit).toHaveBeenCalledWith(
      MaintainerrEvent.RuleHandler_Finished,
      expect.anything(),
    );
  });

  it('returns skipped when the rule group does not exist', async () => {
    const { service, rulesService, eventEmitter } = createService(
      MediaServerType.JELLYFIN,
    );

    rulesService.getRuleGroup.mockResolvedValue(undefined as any);

    await expect(
      service.executeForRuleGroups(404, new AbortController().signal),
    ).resolves.toEqual({ status: 'skipped', reason: 'not-found' });

    expect(eventEmitter.emit).not.toHaveBeenCalled();
  });

  it('returns skipped when the rule group is inactive', async () => {
    const { service, rulesService, eventEmitter } = createService(
      MediaServerType.JELLYFIN,
    );

    rulesService.getRuleGroup.mockResolvedValue({
      id: 12,
      name: 'Inactive Group',
      isActive: false,
    } as any);

    await expect(
      service.executeForRuleGroups(12, new AbortController().signal),
    ).resolves.toEqual({ status: 'skipped', reason: 'inactive' });

    expect(eventEmitter.emit).not.toHaveBeenCalled();
  });

  it('aborts between collection add and remove phases', async () => {
    const { service, collectionService } = createService(MediaServerType.PLEX);
    const abortController = new AbortController();

    (service as any).resultData = [{ id: 'm2' }];
    (service as any).statisticsData = [];

    const abortMock = async () => {
      abortController.abort();
      return {
        id: 1,
        mediaServerId: 'coll-1',
        title: 'Test Collection',
        deleteAfterDays: 0,
      } as any;
    };
    collectionService.addToCollection.mockImplementation(abortMock);
    collectionService.addToCollectionWithResolvedLink.mockImplementation(
      abortMock,
    );

    await expect(
      (
        service as unknown as {
          handleCollection: (
            ruleGroup: { id: number; collectionId: number },
            abortSignal: AbortSignal,
          ) => Promise<Set<string>>;
        }
      ).handleCollection({ id: 10, collectionId: 1 }, abortController.signal),
    ).rejects.toMatchObject({ name: 'AbortError' });

    expect(collectionService.removeFromCollection).not.toHaveBeenCalled();
    expect(
      collectionService.removeFromCollectionWithResolvedLink,
    ).not.toHaveBeenCalled();
  });

  it('suppresses re-add of items the collection handler just processed', async () => {
    const {
      service,
      collectionService,
      eventEmitter,
      recentlyHandledMedia,
      logger,
    } = createService(MediaServerType.PLEX);

    const collection = {
      id: 1,
      title: 'Watched + idle',
      mediaServerId: 'coll-1',
      manualCollection: false,
      deleteAfterDays: 10,
    };

    collectionService.getCollection.mockResolvedValue(collection as any);
    // Collection is empty (handler just removed the item moments ago)
    collectionService.getCollectionMedia.mockResolvedValue([] as any);

    // Rule still matches the same item: without suppression it would be
    // re-added, immediately producing a confusing `Media Added` event.
    (service as any).startTime = new Date();
    (service as any).resultData = [{ id: 'm-just-handled' }];
    (service as any).statisticsData = [];

    recentlyHandledMedia.markHandled(collection.id, 'm-just-handled');

    await (service as any).handleCollection({ id: 10, collectionId: 1 });

    expect(collectionService.addToCollection).not.toHaveBeenCalled();
    expect(
      collectionService.addToCollectionWithResolvedLink,
    ).not.toHaveBeenCalled();
    expect(eventEmitter.emit).not.toHaveBeenCalledWith(
      MaintainerrEvent.CollectionMedia_Added,
      expect.anything(),
    );
    expect(logger.log).toHaveBeenCalledWith(
      expect.stringContaining(
        "Suppressed re-add of 1 media item in 'Watched + idle'",
      ),
    );
  });

  it('tags what the run added and leaves untagging to the collection service', async () => {
    const { service, collectionService, servarrTagService } = createService(
      MediaServerType.PLEX,
    );

    const collection = {
      id: 1,
      title: 'Tagged',
      mediaServerId: 'coll-1',
      manualCollection: false,
      deleteAfterDays: 10,
    };
    collectionService.getCollection.mockResolvedValue(collection as any);
    // 'm-old' no longer matches and leaves; 'm-new' matches and is added.
    collectionService.getCollectionMedia
      .mockResolvedValueOnce([
        { mediaServerId: 'm-old', tmdbId: 1, includedByRule: true },
      ] as any)
      .mockResolvedValueOnce([
        { mediaServerId: 'm-new', tmdbId: 2, includedByRule: true },
      ] as any);

    (service as any).startTime = new Date();
    (service as any).resultData = [{ id: 'm-new' }];
    (service as any).statisticsData = [];

    await (service as any).handleCollection({ id: 10, collectionId: 1 });

    expect(
      collectionService.removeFromCollectionWithResolvedLink,
    ).toHaveBeenCalledWith(
      expect.objectContaining({ id: 1 }),
      [expect.objectContaining({ mediaServerId: 'm-old' })],
      'rule',
    );
    // The removal untags 'm-old' itself; passing it here again would write
    // the same tag removal twice.
    expect(servarrTagService.syncMembershipTags).toHaveBeenCalledWith(
      expect.objectContaining({ id: 1 }),
      [{ mediaServerId: 'm-new', tmdbId: 2, tvdbId: undefined }],
      [],
    );
  });

  it('consumes suppression marks after one rule pass so a later legitimate match is re-added', async () => {
    const { service, collectionService, recentlyHandledMedia } = createService(
      MediaServerType.PLEX,
    );

    const collection = {
      id: 1,
      title: 'Watched + idle',
      mediaServerId: 'coll-1',
      manualCollection: false,
      deleteAfterDays: 10,
    };

    collectionService.getCollection.mockResolvedValue(collection as any);
    collectionService.getCollectionMedia.mockResolvedValue([] as any);

    (service as any).startTime = new Date();
    (service as any).resultData = [{ id: 'm-just-handled' }];
    (service as any).statisticsData = [];

    recentlyHandledMedia.markHandled(collection.id, 'm-just-handled');

    // First pass: suppression in effect, no add.
    await (service as any).handleCollection({ id: 10, collectionId: 1 });
    expect(collectionService.addToCollection).not.toHaveBeenCalled();

    expect(
      recentlyHandledMedia.wasRecentlyHandled(collection.id, 'm-just-handled'),
    ).toBe(false);

    // Second pass with the same input: suppression has been consumed, so a
    // rule that still matches gets re-added normally instead of being
    // permanently silenced.
    await (service as any).handleCollection({ id: 10, collectionId: 1 });
    expect(collectionService.addToCollection).toHaveBeenCalledWith(1, [
      {
        mediaServerId: 'm-just-handled',
        reason: {
          type: 'media_added_by_rule',
          data: undefined,
        },
      },
    ]);
  });

  it('fails cleanly when collection sync returns undefined', async () => {
    const { service, collectionService } = createService(
      MediaServerType.JELLYFIN,
    );

    collectionService.addToCollectionWithResolvedLink.mockResolvedValueOnce(
      undefined,
    );

    (service as any).startTime = new Date();
    (service as any).resultData = [{ id: 'm2' }];
    (service as any).statisticsData = [];

    await expect(
      (
        service as unknown as {
          handleCollection: (ruleGroup: {
            id: number;
            collectionId: number;
          }) => Promise<Set<string>>;
        }
      ).handleCollection({ id: 10, collectionId: 1 }),
    ).rejects.toMatchObject({ name: 'RuleExecutionFailure' });

    expect(
      collectionService.removeFromCollectionWithResolvedLink,
    ).not.toHaveBeenCalled();
  });

  // Issue #2858: Excluding a single episode previously cascaded to every
  // sibling because Exclusion.parent (the entry-point of the exclusion
  // request) was misused as a structural cascade key.
  it('only filters the specifically excluded episode, leaving siblings of the same show eligible', async () => {
    const { service, collectionService, rulesService } = createService(
      MediaServerType.JELLYFIN,
    );

    collectionService.getCollectionMedia.mockResolvedValue([] as any);
    rulesService.getExclusions.mockResolvedValue([
      // parent=showId mirrors what setExclusion writes when the AddModal is
      // opened from a show overview - the regression hinges on this shape.
      { mediaServerId: 'ep-1', parent: 'show-1', type: 'episode' },
    ] as any);

    (service as any).startTime = new Date();
    (service as any).statisticsData = [];
    (service as any).resultData = [
      { id: 'ep-1', parentId: 'season-1', grandparentId: 'show-1' },
      { id: 'ep-2', parentId: 'season-1', grandparentId: 'show-1' },
      { id: 'ep-3', parentId: 'season-2', grandparentId: 'show-1' },
    ];

    await (service as any).handleCollection({ id: 10, collectionId: 1 });

    expect(collectionService.addToCollection).toHaveBeenCalledWith(
      1,
      expect.arrayContaining([
        expect.objectContaining({ mediaServerId: 'ep-2' }),
        expect.objectContaining({ mediaServerId: 'ep-3' }),
      ]),
    );
    const addedIds = collectionService.addToCollection.mock.calls[0][1].map(
      (m: { mediaServerId: string }) => m.mediaServerId,
    );
    expect(addedIds).not.toContain('ep-1');
  });

  it('does not skip sibling episodes when syncing manually added children after a single-episode exclusion (issue #2858)', async () => {
    const { service, mediaServer, rulesService, collectionService } =
      createService(MediaServerType.JELLYFIN);

    mediaServer.getCollectionChildren.mockResolvedValue([
      { id: 'ep-1', parentId: 'season-1', grandparentId: 'show-1' },
      { id: 'ep-2', parentId: 'season-1', grandparentId: 'show-1' },
    ]);
    collectionService.getCollectionMedia.mockResolvedValue([]);
    rulesService.getExclusions.mockResolvedValue([
      { mediaServerId: 'ep-1', parent: 'show-1', type: 'episode' },
    ] as any);

    await (
      service as unknown as {
        syncManualMediaServerToCollectionDB: (
          ruleGroup: { id: number; collectionId: number },
          collectionSyncChanges: {
            addedMediaServerIds: Set<string>;
            removedMediaServerIds: Set<string>;
          },
        ) => Promise<void>;
      }
    ).syncManualMediaServerToCollectionDB(
      { id: 10, collectionId: 1 },
      {
        addedMediaServerIds: new Set(),
        removedMediaServerIds: new Set(),
      },
    );

    expect(
      collectionService.syncMediaServerChildrenToCollection,
    ).toHaveBeenCalledWith(
      expect.objectContaining({ id: 1, mediaServerId: 'coll-1' }),
      [
        {
          mediaServerId: 'ep-2',
          reason: { type: 'media_added_manually' },
        },
      ],
      'local',
    );
  });

  // #4255: what the run lists under an excluded id or in an excluded movie's
  // folder goes to the relink, and an item it holds is neither added by the
  // rule nor imported from the server collection.
  it('keeps the items an exclusion holds out of the collection', async () => {
    const {
      service,
      rulesService,
      comparatorFactory,
      mediaServer,
      collectionService,
    } = createService(MediaServerType.JELLYFIN);
    const ruleGroup = {
      id: 13,
      name: 'Movies',
      isActive: true,
      libraryId: 'library-1',
      dataType: 'movie',
      useRules: true,
      rules: [],
      collectionId: 1,
      collection: { id: 1, title: 'Test Collection' },
    };
    const exclusions = [
      {
        id: 1,
        mediaServerId: 'old',
        tmdbId: 100,
        path: '/movies/Sample Movie (2020)/old.mkv',
      },
      // Made before the identity was recorded.
      { id: 2, mediaServerId: 'recorded-later', tmdbId: null, path: null },
    ] as Exclusion[];
    const recordedLater = createMediaItem({
      id: 'recorded-later',
      type: 'movie',
      path: '/movies/Later Movie (2022)/later.mkv',
    });
    const pathless = createMediaItem({
      id: 'pathless',
      type: 'movie',
      path: undefined,
    });
    const held = createMediaItem({
      id: 'new',
      type: 'movie',
      path: '/movies/Sample Movie (2020)/new.mkv',
    });
    const other = createMediaItem({
      id: 'other',
      type: 'movie',
      path: '/movies/Other Movie (2021)/other.mkv',
    });
    rulesService.getRuleGroup.mockResolvedValue(
      ruleGroup as unknown as RuleGroupDto,
    );
    rulesService.getRuleGroupById.mockResolvedValue(
      ruleGroup as unknown as RuleGroup,
    );
    rulesService.getExclusions.mockResolvedValue(exclusions);
    rulesService.relinkMovedExclusions = jest
      .fn()
      .mockResolvedValue(new Set(['new']));
    mediaServer.getLibraryContents.mockResolvedValue({
      items: [held, other, recordedLater, pathless],
      totalSize: 4,
    });
    (
      comparatorFactory.create().executeRulesWithData as jest.Mock
    ).mockResolvedValue({
      stats: [],
      data: [held, other],
      transientFailureMediaIds: new Set<string>(),
    });
    collectionService.getCollectionMedia.mockResolvedValue([]);
    mediaServer.getCollectionChildren.mockResolvedValue([held]);

    await service.executeForRuleGroups(13, new AbortController().signal);

    expect(rulesService.relinkMovedExclusions).toHaveBeenCalledWith(
      exclusions,
      [held, recordedLater],
    );
    expect(collectionService.addToCollection).toHaveBeenCalledWith(1, [
      expect.objectContaining({ mediaServerId: 'other' }),
    ]);
    expect(
      collectionService.syncMediaServerChildrenToCollection,
    ).not.toHaveBeenCalled();

    // The hold is this run's only: with the exclusion removed, the next run
    // adds the item.
    rulesService.getExclusions.mockResolvedValue([]);
    collectionService.addToCollection.mockClear();
    await service.executeForRuleGroups(13, new AbortController().signal);
    expect(collectionService.addToCollection).toHaveBeenCalledWith(1, [
      expect.objectContaining({ mediaServerId: 'new' }),
      expect.objectContaining({ mediaServerId: 'other' }),
    ]);
  });

  it('preserves items dropped from resultData due to transient getter failure', async () => {
    const { service, collectionService, logger } = createService(
      MediaServerType.PLEX,
    );

    const collection = {
      id: 1,
      title: 'Flap test',
      mediaServerId: 'coll-1',
      manualCollection: false,
      deleteAfterDays: 10,
    };

    collectionService.getCollection.mockResolvedValue(collection as any);
    collectionService.getCollectionMedia.mockResolvedValue([
      { mediaServerId: 'm-transient' },
    ] as any);

    (service as any).startTime = new Date();
    (service as any).resultData = [];
    (service as any).statisticsData = [];
    (service as any).transientFailureMediaIds = new Set<string>([
      'm-transient',
    ]);

    await (service as any).handleCollection({ id: 10, collectionId: 1 });

    expect(collectionService.removeFromCollection).not.toHaveBeenCalled();
    expect(
      collectionService.removeFromCollectionWithResolvedLink,
    ).not.toHaveBeenCalled();
    expect(
      collectionService.setCollectionMediaRuleEvaluationFailed,
    ).toHaveBeenCalledWith(1, ['m-transient'], true);
    expect(logger.debug).toHaveBeenCalledWith(
      expect.stringContaining(
        "Skipped rule-driven removal for 1 media item in 'Flap test'",
      ),
    );
  });

  // #4255: dropped, the member could be adopted by another rule group sharing
  // the collection, which may delete it.
  it('keeps a held rule member that its rule still matches, flagged', async () => {
    const { service, collectionService } = createService(
      MediaServerType.JELLYFIN,
    );
    collectionService.getCollectionMedia.mockResolvedValue([
      {
        mediaServerId: 'held',
        isManual: false,
        includedByRule: true,
        manualMembershipSource: null,
      },
    ] as CollectionMedia[]);
    service.startTime = new Date();
    service.resultData = [createMediaItem({ id: 'held', type: 'movie' })];
    service.statisticsData = [];
    service.heldMediaServerIds = new Set(['held']);

    await (
      service as unknown as {
        handleCollection: (group: {
          id: number;
          collectionId: number;
        }) => Promise<unknown>;
      }
    ).handleCollection({ id: 10, collectionId: 1 });

    expect(
      collectionService.removeFromCollectionWithResolvedLink,
    ).not.toHaveBeenCalled();
    expect(
      collectionService.setCollectionMediaRuleEvaluationFailed,
    ).toHaveBeenCalledWith(1, ['held'], true);
  });

  it('keeps the flag on a flagged member its rule no longer wants', async () => {
    const { service, collectionService } = createService(
      MediaServerType.JELLYFIN,
    );
    collectionService.getCollectionMedia.mockResolvedValue([
      {
        mediaServerId: 'unwanted',
        isManual: false,
        includedByRule: true,
        manualMembershipSource: null,
        ruleEvaluationFailed: true,
      },
    ] as CollectionMedia[]);
    service.startTime = new Date();
    service.resultData = [];
    service.statisticsData = [];

    await (
      service as unknown as {
        handleCollection: (group: {
          id: number;
          collectionId: number;
        }) => Promise<unknown>;
      }
    ).handleCollection({ id: 10, collectionId: 1 });

    expect(
      collectionService.removeFromCollectionWithResolvedLink,
    ).toHaveBeenCalled();
    expect(
      collectionService.setCollectionMediaRuleEvaluationFailed,
    ).toHaveBeenCalledWith(1, [], false);
  });

  it("claims or gives up an automatic group's items on their rows alone", async () => {
    const { service, collectionService } = createService(MediaServerType.PLEX);
    const manualMembershipSource =
      CollectionMediaManualMembershipSource.AUTOMATIC;
    const members = [
      { mediaServerId: 'match', includedByRule: false, manualMembershipSource },
      { mediaServerId: 'former', includedByRule: true, manualMembershipSource },
      { mediaServerId: 'held', includedByRule: false, manualMembershipSource },
      { mediaServerId: 'unread', includedByRule: true, manualMembershipSource },
      { mediaServerId: 'dropped', includedByRule: true },
    ] as CollectionMedia[];
    collectionService.getCollectionMedia.mockResolvedValue(members);
    const flags = jest.fn();
    // A refused write must not end the run.
    const update = jest.fn().mockRejectedValue(new Error('refused'));
    collectionService.setCollectionMediaRuleEvaluationFailed = flags;
    collectionService.updateCollectionMediaMembership = update;
    service.startTime = new Date();
    service.resultData = ['match', 'held'].map((id) => createMediaItem({ id }));
    service.heldMediaServerIds = new Set(['held']);
    service.transientFailureMediaIds = new Set(['unread']);

    await service['handleCollection']({ id: 10, collectionId: 1 } as RuleGroup);

    expect(update.mock.calls).toEqual([
      [members[0], { includedByRule: true }],
      [members[1], { includedByRule: false }],
    ]);
    expect(flags).toHaveBeenCalledWith(1, ['unread', 'dropped'], true);
    expect(
      collectionService.addToCollectionWithResolvedLink,
    ).not.toHaveBeenCalled();
  });

  // The media server can refuse the removal, and the member is then still due.
  it('flags the members its rule no longer wants, and only those', async () => {
    const { service, collectionService } = createService(MediaServerType.PLEX);
    collectionService.getCollectionMedia.mockResolvedValue([
      { mediaServerId: 'wanted', includedByRule: true },
      { mediaServerId: 'unwanted', includedByRule: true },
    ] as CollectionMedia[]);
    service.startTime = new Date();
    service.resultData = [createMediaItem({ id: 'wanted', type: 'movie' })];
    service.statisticsData = [];

    await (
      service as unknown as {
        handleCollection: (group: {
          id: number;
          collectionId: number;
        }) => Promise<unknown>;
      }
    ).handleCollection({ id: 10, collectionId: 1 });

    expect(
      collectionService.setCollectionMediaRuleEvaluationFailed,
    ).toHaveBeenCalledWith(1, ['unwanted'], true);
  });

  // #4255: read as none, the moved movie would be added like any other.
  it('fails a movie run whose exclusions cannot be read', async () => {
    const {
      service,
      rulesService,
      collectionService,
      mediaServer,
      comparatorFactory,
    } = createService(MediaServerType.JELLYFIN);
    const ruleGroup = {
      id: 13,
      name: 'Movies',
      isActive: true,
      libraryId: 'library-1',
      dataType: 'movie',
      useRules: true,
      rules: [],
      collectionId: 1,
      collection: { title: 'Test Collection' },
    };
    rulesService.getRuleGroup.mockResolvedValue(
      ruleGroup as unknown as RuleGroupDto,
    );
    rulesService.getRuleGroupById.mockResolvedValue(
      ruleGroup as unknown as RuleGroup,
    );
    // getExclusions answers undefined when its read fails; only this run's
    // first read does here.
    rulesService.getExclusions.mockResolvedValueOnce(undefined);
    rulesService.getExclusions.mockResolvedValue([
      {
        id: 1,
        mediaServerId: 'old',
        tmdbId: 100,
        path: '/movies/Sample Movie (2020)/old.mkv',
      } as Exclusion,
    ]);
    const moved = createMediaItem({
      id: 'new',
      type: 'movie',
      path: '/movies/Sample Movie (2020)/new.mkv',
    });
    mediaServer.getLibraryContents.mockResolvedValue({
      items: [moved],
      totalSize: 1,
    });
    (
      comparatorFactory.create().executeRulesWithData as jest.Mock
    ).mockResolvedValue({
      stats: [],
      data: [moved],
      transientFailureMediaIds: new Set<string>(),
    });

    const result = await service.executeForRuleGroups(
      13,
      new AbortController().signal,
    );

    expect(result.status).toBe('failed');
    expect(collectionService.addToCollection).not.toHaveBeenCalled();
  });

  it('clears transient rule evaluation flags when a preserved item matches again', async () => {
    const { service, collectionService } = createService(MediaServerType.PLEX);

    const collection = {
      id: 1,
      title: 'Recovered data',
      mediaServerId: 'coll-1',
      manualCollection: false,
      deleteAfterDays: 10,
    };

    collectionService.getCollection.mockResolvedValue(collection as any);
    collectionService.getCollectionMedia.mockResolvedValue([
      {
        mediaServerId: 'm-recovered',
        includedByRule: true,
        isManual: false,
        manualMembershipSource: null,
        ruleEvaluationFailed: true,
      },
    ] as any);

    (service as any).startTime = new Date();
    (service as any).resultData = [{ id: 'm-recovered' }];
    (service as any).statisticsData = [];
    (service as any).transientFailureMediaIds = new Set<string>();

    await (service as any).handleCollection({ id: 10, collectionId: 1 });

    expect(
      collectionService.setCollectionMediaRuleEvaluationFailed,
    ).toHaveBeenCalledWith(1, ['m-recovered'], false);
  });

  it('still removes items that dropped out for non-transient reasons', async () => {
    const { service, collectionService } = createService(MediaServerType.PLEX);

    const collection = {
      id: 1,
      title: 'Flap test',
      mediaServerId: 'coll-1',
      manualCollection: false,
      deleteAfterDays: 10,
    };

    collectionService.getCollection.mockResolvedValue(collection as any);
    collectionService.getCollectionMedia.mockResolvedValue([
      { mediaServerId: 'm-stopped-matching' },
    ] as any);

    (service as any).startTime = new Date();
    (service as any).resultData = [];
    (service as any).statisticsData = [];
    (service as any).transientFailureMediaIds = new Set<string>();

    await (service as any).handleCollection({ id: 10, collectionId: 1 });

    expect(
      collectionService.removeFromCollectionWithResolvedLink,
    ).toHaveBeenCalledWith(
      expect.objectContaining({ id: 1 }),
      [
        {
          mediaServerId: 'm-stopped-matching',
          reason: {
            type: 'media_removed_by_rule',
            data: undefined,
          },
        },
      ],
      'rule',
    );
  });

  it('accumulates transient failures across executor chunks before removal', async () => {
    const {
      service,
      rulesService,
      mediaServer,
      collectionService,
      eventEmitter,
    } = createService(MediaServerType.PLEX);

    const ruleGroup = {
      id: 10,
      name: 'Two-chunk run',
      isActive: true,
      libraryId: 'library-1',
      useRules: true,
      rules: [],
      collectionId: 1,
      collection: { title: 'Two-chunk run' },
    };

    rulesService.getRuleGroup.mockResolvedValue(ruleGroup as any);
    rulesService.getRuleGroupById.mockResolvedValue(ruleGroup as any);

    collectionService.getCollection.mockResolvedValue({
      id: 1,
      title: 'Two-chunk run',
      mediaServerId: 'coll-1',
      manualCollection: false,
      deleteAfterDays: 10,
    } as any);
    collectionService.getCollectionMedia.mockResolvedValue([
      { mediaServerId: 'A' },
      { mediaServerId: 'B' },
    ] as any);
    mediaServer.getCollectionChildren.mockResolvedValue([
      { id: 'A' },
      { id: 'B' },
    ] as any);
    mediaServer.getLibraryContents
      .mockResolvedValueOnce({
        items: Array.from({ length: 50 }, (_, i) => ({ id: `chunk1-${i}` })),
        totalSize: 60,
      } as any)
      .mockResolvedValueOnce({
        items: Array.from({ length: 10 }, (_, i) => ({ id: `chunk2-${i}` })),
        totalSize: 60,
      } as any);
    mediaServer.getLibraryContentCount.mockResolvedValue(60);

    const comparator = (service as any).comparatorFactory.create();
    comparator.executeRulesWithData
      .mockResolvedValueOnce({
        stats: [],
        data: [],
        transientFailureMediaIds: new Set<string>(['A']),
      })
      .mockResolvedValueOnce({
        stats: [],
        data: [],
        transientFailureMediaIds: new Set<string>(['B']),
      });

    await service.executeForRuleGroups(10, new AbortController().signal);

    expect(collectionService.removeFromCollection).not.toHaveBeenCalled();
    expect(
      collectionService.removeFromCollectionWithResolvedLink,
    ).not.toHaveBeenCalled();
    expect(eventEmitter.emit).not.toHaveBeenCalledWith(
      MaintainerrEvent.CollectionMedia_Removed,
      expect.anything(),
    );
  });

  describe('prefetchWatchHistory', () => {
    const ruleGroup = {
      id: 10,
      name: 'Test Rule',
      isActive: true,
      libraryId: 'library-1',
      useRules: true,
      rules: [],
      collectionId: 1,
      collection: { title: 'Test Collection' },
    };

    it('does not prefetch when the server lacks bulk watch history (e.g. Emby)', async () => {
      const { service, rulesService, mediaServer } = createService(
        MediaServerType.EMBY,
      );
      rulesService.getRuleGroup.mockResolvedValue(ruleGroup as any);
      rulesService.getRuleGroupById.mockResolvedValue(ruleGroup as any);
      (mediaServer as any).prefetchWatchHistory = jest.fn();

      await expect(
        service.executeForRuleGroups(10, new AbortController().signal),
      ).resolves.toEqual({ status: 'success' });
      expect((mediaServer as any).prefetchWatchHistory).not.toHaveBeenCalled();
    });
  });

  // Plex reads more per page for a show or season in the trash; stopping a
  // run has to reach those reads too.
  it("hands the run's stop signal to each library page read", async () => {
    const { service, rulesService, mediaServer } = createService(
      MediaServerType.PLEX,
    );
    const ruleGroup = {
      id: 10,
      name: 'Test Rule',
      isActive: true,
      libraryId: 'library-1',
      useRules: true,
      rules: [],
      collectionId: 1,
      collection: { title: 'Test Collection' },
    };
    rulesService.getRuleGroup.mockResolvedValue(ruleGroup as any);
    rulesService.getRuleGroupById.mockResolvedValue(ruleGroup as any);
    const run = new AbortController();

    await service.executeForRuleGroups(10, run.signal);

    expect(mediaServer.getLibraryContents).toHaveBeenCalledWith(
      'library-1',
      expect.objectContaining({ offset: 0 }),
      { abortSignal: run.signal, trashState: true },
    );
  });

  it('imports nothing when the run is stopped while the collection is read', async () => {
    const { service, rulesService, mediaServer, collectionService } =
      createService(MediaServerType.PLEX);
    const ruleGroup = {
      id: 10,
      name: 'Test Rule',
      isActive: true,
      libraryId: 'library-1',
      useRules: true,
      rules: [],
      collectionId: 1,
      collection: { title: 'Test Collection' },
    };
    rulesService.getRuleGroup.mockResolvedValue(ruleGroup as any);
    rulesService.getRuleGroupById.mockResolvedValue(ruleGroup as any);
    collectionService.getCollection.mockResolvedValue({
      id: 1,
      title: 'Test Collection',
      mediaServerId: 'coll-1',
      manualCollection: true,
      manualCollectionName: 'Test Collection',
    } as any);
    collectionService.getCollectionMedia.mockResolvedValue([]);
    const run = new AbortController();
    mediaServer.getCollectionChildren.mockImplementation(async () => {
      run.abort();
      return [{ id: 'show-1' }] as any;
    });

    await expect(service.executeForRuleGroups(10, run.signal)).resolves.toEqual(
      { status: 'aborted' },
    );
    expect(mediaServer.getCollectionChildren).toHaveBeenCalledWith('coll-1', {
      abortSignal: run.signal,
      trashState: true,
    });
    expect(
      collectionService.syncMediaServerChildrenToCollection,
    ).not.toHaveBeenCalled();
  });

  it('reports a collection read stopped with the run as stopped, not as a read failure', async () => {
    const { service, rulesService, mediaServer, collectionService, logger } =
      createService(MediaServerType.PLEX);
    const ruleGroup = {
      id: 10,
      name: 'Test Rule',
      isActive: true,
      libraryId: 'library-1',
      useRules: true,
      rules: [],
      collectionId: 1,
      collection: { title: 'Test Collection' },
    };
    rulesService.getRuleGroup.mockResolvedValue(ruleGroup as any);
    rulesService.getRuleGroupById.mockResolvedValue(ruleGroup as any);
    collectionService.getCollection.mockResolvedValue({
      id: 1,
      title: 'Test Collection',
      mediaServerId: 'coll-1',
      manualCollection: true,
      manualCollectionName: 'Test Collection',
    } as any);
    const run = new AbortController();
    mediaServer.getCollectionChildren.mockImplementation(async () => {
      run.abort();
      run.signal.throwIfAborted();
      return [];
    });

    await expect(service.executeForRuleGroups(10, run.signal)).resolves.toEqual(
      { status: 'aborted' },
    );
    expect(logger.warn).not.toHaveBeenCalledWith(
      expect.stringContaining('could not be enumerated'),
    );
  });

  // The reconcile takes children in for every group linked to the collection,
  // any of which may use rules, so it reads the trash state even for a group
  // that has none (#4207).
  it("reads the trash state for a shared collection's reconcile, even without rules", async () => {
    const { service, rulesService, mediaServer, collectionService } =
      createService(MediaServerType.PLEX);
    const ruleGroup = {
      id: 10,
      name: 'Test Rule',
      isActive: true,
      libraryId: 'library-1',
      dataType: 'show',
      useRules: false,
      rules: [],
      collectionId: 1,
      collection: { id: 1, title: 'Test Collection' },
    };
    rulesService.getRuleGroup.mockResolvedValue(ruleGroup as any);
    rulesService.getRuleGroupById.mockResolvedValue(ruleGroup as any);
    collectionService.getCollection.mockResolvedValue({
      id: 1,
      title: 'Test Collection',
      mediaServerId: 'coll-1',
      manualCollection: true,
      manualCollectionName: 'Test Collection',
    } as any);
    collectionService.isMediaServerCollectionShared.mockResolvedValue(true);
    collectionService.getCollectionMedia.mockResolvedValue([]);
    mediaServer.getCollectionChildren.mockResolvedValue([{ id: '101' }] as any);
    const run = new AbortController();

    await expect(service.executeForRuleGroups(10, run.signal)).resolves.toEqual(
      { status: 'success' },
    );

    expect(mediaServer.getCollectionChildren).toHaveBeenCalledWith('coll-1', {
      abortSignal: run.signal,
      trashState: true,
    });
    expect(
      collectionService.reconcileSharedManualCollectionState,
    ).toHaveBeenCalled();
  });
});
