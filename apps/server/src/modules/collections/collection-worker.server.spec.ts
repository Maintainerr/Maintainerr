import { getRepositoryToken } from '@nestjs/typeorm';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { Mocked, TestBed } from '@suites/unit';
import { Repository } from 'typeorm';
import { MaintainerrEvent } from '@maintainerr/contracts';
import {
  MediaServerFeature,
  MediaServerType,
  supportsFeature,
} from '@maintainerr/contracts';
import {
  createCollection,
  createCollectionMedia,
  createMediaItem,
} from '../../../test/utils/data';
import { MediaServerFactory } from '../api/media-server/media-server.factory';
import { SeerrApiService } from '../api/seerr-api/seerr-api.service';
import { MaintainerrLogger } from '../logging/logs.service';
import { SettingsDataService } from '../settings/settings-data.service';
import { ExecutionLockService } from '../tasks/execution-lock.service';
import { ArrLookupCache } from '../rules/helpers/arr-lookup-cache';
import { CollectionHandler } from './collection-handler';
import { CollectionWorkerService } from './collection-worker.service';
import { Exclusion } from '../rules/entities/exclusion.entities';
import { RuleGroup } from '../rules/entities/rule-group.entities';
import { Collection } from './entities/collection.entities';
import {
  CollectionMedia,
  CollectionMediaManualMembershipSource,
} from './entities/collection_media.entities';
import { ServarrAction } from './interfaces/collection.interface';

jest.mock('../../utils/delay');

describe('CollectionWorkerService', () => {
  let collectionWorkerService: CollectionWorkerService;
  let settings: Mocked<SettingsDataService>;
  let collectionRepository: Mocked<Repository<Collection>>;
  let collectionMediaRepository: Mocked<Repository<CollectionMedia>>;
  let exclusionRepository: Mocked<Repository<Exclusion>>;
  let ruleGroupRepository: Mocked<Repository<RuleGroup>>;
  let seerrApi: Mocked<SeerrApiService>;
  let collectionHandler: Mocked<CollectionHandler>;
  let executionLock: Mocked<ExecutionLockService>;
  let eventEmitter: Mocked<EventEmitter2>;
  let logger: Mocked<MaintainerrLogger>;
  let mediaServerFactory: Mocked<MediaServerFactory>;
  let getMetadataBatch: jest.Mock;
  let itemExists: jest.Mock;

  beforeEach(async () => {
    const { unit, unitRef } = await TestBed.solitary(
      CollectionWorkerService,
    ).compile();

    collectionWorkerService = unit;
    settings = unitRef.get(SettingsDataService);
    collectionRepository = unitRef.get(
      getRepositoryToken(Collection) as string,
    );
    collectionMediaRepository = unitRef.get(
      getRepositoryToken(CollectionMedia) as string,
    );
    exclusionRepository = unitRef.get(getRepositoryToken(Exclusion) as string);
    ruleGroupRepository = unitRef.get(getRepositoryToken(RuleGroup) as string);
    seerrApi = unitRef.get(SeerrApiService);
    collectionHandler = unitRef.get(CollectionHandler);
    executionLock = unitRef.get(ExecutionLockService);
    eventEmitter = unitRef.get(EventEmitter2);
    logger = unitRef.get(MaintainerrLogger);
    mediaServerFactory = unitRef.get(MediaServerFactory);

    executionLock.acquire.mockResolvedValue(jest.fn());
    eventEmitter.emit.mockImplementation();
    exclusionRepository.find.mockResolvedValue([]);
    ruleGroupRepository.find.mockResolvedValue([]);
    getMetadataBatch = jest.fn().mockResolvedValue([]);
    itemExists = jest.fn().mockResolvedValue(true);
    mediaServerFactory.verifyConnection.mockResolvedValue({
      supportsFeature: jest.fn().mockReturnValue(false),
      getActiveSessions: jest.fn().mockResolvedValue(new Set<string>()),
      getMetadataBatch,
      itemExists,
    } as any);
  });

  it('should abort if the media server is unreachable', async () => {
    mediaServerFactory.verifyConnection.mockRejectedValue(
      new Error('Media server still unreachable after re-initialization'),
    );

    await collectionWorkerService.execute();

    expect(executionLock.acquire).toHaveBeenCalled();
    expect(collectionRepository.find).not.toHaveBeenCalled();

    const failedEvents = eventEmitter.emit.mock.calls.filter(
      ([eventName]) => eventName === MaintainerrEvent.CollectionHandler_Failed,
    );
    const finishedEvents = eventEmitter.emit.mock.calls.filter(
      ([eventName]) =>
        eventName === MaintainerrEvent.CollectionHandler_Finished,
    );

    expect(failedEvents).toHaveLength(1);
    expect(finishedEvents).toHaveLength(1);
  });

  it('should not handle media for Do Nothing collections', async () => {
    const collection = createCollection({
      arrAction: ServarrAction.DO_NOTHING,
    });

    collectionRepository.find.mockResolvedValue([collection]);
    collectionMediaRepository.find.mockResolvedValue([]);

    await collectionWorkerService.execute();

    expect(executionLock.acquire).toHaveBeenCalled();
    expect(collectionRepository.find).toHaveBeenCalled();
    expect(collectionHandler.handleMedia).not.toHaveBeenCalled();
  });

  it('should not handle media for a collection with no deletion window set', async () => {
    // A null window is "never" to the contracts helper, the collection card and
    // the overlay processor. The due query read it as 0, which made every member
    // due at once and handed the whole collection to a DELETE action.
    const collection = createCollection({
      arrAction: ServarrAction.DELETE,
      deleteAfterDays: null,
    });
    const collectionMedia = createCollectionMedia(collection);

    collectionRepository.find.mockResolvedValue([collection]);
    collectionMediaRepository.find.mockResolvedValue([collectionMedia]);

    await collectionWorkerService.execute();

    expect(collectionHandler.handleMedia).not.toHaveBeenCalled();
  });

  it('should still handle a quality profile collection that has no window', async () => {
    // The rule form hides the timer for CHANGE_QUALITY_PROFILE and saves no
    // window, so skipping every null-window collection would strand every such
    // rule forever and no profile change would ever reach the *arr.
    const collection = createCollection({
      arrAction: ServarrAction.CHANGE_QUALITY_PROFILE,
      deleteAfterDays: null,
    });
    const collectionMedia = createCollectionMedia(collection);

    collectionRepository.find.mockResolvedValue([collection]);
    collectionMediaRepository.find.mockResolvedValue([collectionMedia]);
    collectionHandler.handleMedia.mockResolvedValue('handled');

    await collectionWorkerService.execute();

    expect(collectionHandler.handleMedia).toHaveBeenCalled();
  });

  it("should not let a converted rule's leftover window delay a profile change", async () => {
    // Converting a rule keeps the previous action's window, and the form shows
    // no timer for CHANGE_QUALITY_PROFILE, so honouring it would silently hold
    // the profile change back for that many days.
    const collection = createCollection({
      arrAction: ServarrAction.CHANGE_QUALITY_PROFILE,
      deleteAfterDays: 30,
    });
    const collectionMedia = createCollectionMedia(collection);

    collectionRepository.find.mockResolvedValue([collection]);
    collectionMediaRepository.find.mockResolvedValue([collectionMedia]);
    collectionHandler.handleMedia.mockResolvedValue('handled');

    await collectionWorkerService.execute();

    // A 30-day window would put the cutoff 30 days back; due-now is today.
    const [{ where }] = collectionMediaRepository.find.mock.calls.at(-1)!;
    const cutoff = (where as { addDate: { value: Date } }).addDate.value;
    expect(Date.now() - cutoff.getTime()).toBeLessThan(60_000);
    expect(collectionHandler.handleMedia).toHaveBeenCalled();
  });

  // The cutoff is the only thing holding a delete collection's members back: a
  // window that collapsed to zero would hand the whole collection to DELETE.
  it('only treats members as due once the delete window has passed', async () => {
    const collection = createCollection({
      arrAction: ServarrAction.DELETE,
      deleteAfterDays: 30,
    });

    collectionRepository.find.mockResolvedValue([collection]);
    collectionMediaRepository.find.mockResolvedValue([]);

    await collectionWorkerService.execute();

    const [{ where }] = collectionMediaRepository.find.mock.calls.at(-1)!;
    const cutoff = (where as { addDate: { value: Date } }).addDate.value;
    const thirtyDaysAgo = Date.now() - 30 * 86_400_000;
    expect(Math.abs(cutoff.getTime() - thirtyDaysAgo)).toBeLessThan(60_000);
  });

  describe('exclusions protect a due member from the delete action', () => {
    const arrangeDueMember = (
      exclusions: Partial<Exclusion>[],
      {
        mediaServerId = 'episode-1',
        ruleGroups = [] as Partial<RuleGroup>[],
      } = {},
    ) => {
      const collection = createCollection({
        arrAction: ServarrAction.DELETE,
        type: 'movie',
      });

      collectionRepository.find.mockResolvedValue([collection]);
      collectionMediaRepository.find.mockResolvedValue([
        createCollectionMedia(collection, { mediaServerId }),
      ]);
      exclusionRepository.find.mockResolvedValue(exclusions as Exclusion[]);
      ruleGroupRepository.find.mockResolvedValue(ruleGroups as RuleGroup[]);
      collectionHandler.handleMedia.mockResolvedValue('handled');

      return collection;
    };

    it('skips a globally excluded member', async () => {
      arrangeDueMember([{ mediaServerId: 'episode-1', ruleGroupId: null }]);

      await collectionWorkerService.execute();

      expect(collectionHandler.handleMedia).not.toHaveBeenCalled();
    });

    it('skips a member excluded from this collection', async () => {
      const collection = arrangeDueMember([
        { mediaServerId: 'episode-1', ruleGroupId: 4 },
      ]);
      ruleGroupRepository.find.mockResolvedValue([
        { id: 4, collectionId: collection.id } as RuleGroup,
      ]);

      await collectionWorkerService.execute();

      expect(collectionHandler.handleMedia).not.toHaveBeenCalled();
    });

    it('still handles a member excluded from a different collection', async () => {
      const collection = arrangeDueMember([
        { mediaServerId: 'episode-1', ruleGroupId: 4 },
      ]);
      ruleGroupRepository.find.mockResolvedValue([
        { id: 4, collectionId: collection.id + 1 } as RuleGroup,
      ]);

      await collectionWorkerService.execute();

      expect(collectionHandler.handleMedia).toHaveBeenCalled();
    });

    it.each<[string, Partial<Exclusion>]>([
      ['a show', { mediaServerId: 'show-1', ruleGroupId: null, type: 'show' }],
    ])('skips a member %s exclusion cascades to', async (_label, exclusion) => {
      arrangeDueMember([exclusion]);
      getMetadataBatch.mockResolvedValue([
        { id: 'episode-1', parentId: 'season-1', grandparentId: 'show-1' },
      ]);

      await collectionWorkerService.execute();

      expect(getMetadataBatch).toHaveBeenCalledWith(['episode-1']);
      expect(collectionHandler.handleMedia).not.toHaveBeenCalled();
    });

    // #4255: due under a new id before a rule run moved its exclusion, with no
    // ids cached on the member and a stale read still answering for the old
    // id. Only the old id, confirmed still on the server, shows it is another
    // item. Radarr finds a movie by its TMDB id, whatever another id says.
    it.each([
      { label: 'its old id gone', found: false, tvdb: [], handled: 0 },
      { label: 'its old id still there', found: true, tvdb: [], handled: 1 },
      {
        label: 'a TVDB id that differs',
        found: false,
        tvdb: ['6'],
        handled: 0,
      },
    ])(
      'handles a due movie an excluded movie may be, with $label: $handled',
      async ({ found, tvdb, handled }) => {
        const folder = '/media/movies/Sample Movie (2019)';
        const collection = arrangeDueMember([
          {
            mediaServerId: 'old',
            ruleGroupId: null,
            type: 'movie',
            tmdbId: 100,
            tvdbId: 5,
            path: `${folder}/a.mp4`,
          },
        ]);
        collectionMediaRepository.find.mockResolvedValue([
          createCollectionMedia(collection, {
            mediaServerId: 'new',
            tmdbId: null,
          }),
        ]);
        getMetadataBatch.mockResolvedValue([
          createMediaItem({
            id: 'new',
            type: 'movie',
            path: `${folder}/b.mp4`,
            providerIds: { tmdb: ['100'], tvdb },
          }),
          createMediaItem({ id: 'old', type: 'movie' }),
        ]);
        itemExists.mockImplementation(async (id: string) =>
          id === 'old' ? found : true,
        );

        await collectionWorkerService.execute();

        expect(collectionHandler.handleMedia).toHaveBeenCalledTimes(handled);
      },
    );

    // The handler judges the old item on every rule group's row on it, as a
    // rule run does: this collection's row knows no ids, another one does.
    it("holds a due movie only another rule group's row on the old item identifies", async () => {
      const folder = '/media/movies/Sample Movie (2019)';
      const old: Partial<Exclusion> = {
        mediaServerId: 'old',
        type: 'movie',
        path: `${folder}/a.mp4`,
      };
      const collection = arrangeDueMember(
        [
          { ...old, ruleGroupId: 4 },
          { ...old, ruleGroupId: 5, tmdbId: 100, tvdbId: 5 },
        ],
        { mediaServerId: 'new' },
      );
      ruleGroupRepository.find.mockResolvedValue([
        { id: 4, collectionId: collection.id } as RuleGroup,
        { id: 5, collectionId: collection.id + 1 } as RuleGroup,
      ]);
      getMetadataBatch.mockResolvedValue([
        createMediaItem({
          id: 'new',
          type: 'movie',
          path: `${folder}/b.mp4`,
          providerIds: { tmdb: ['100'] },
        }),
      ]);
      itemExists.mockImplementation(async (id: string) => id !== 'old');

      await collectionWorkerService.execute();

      expect(collectionHandler.handleMedia).not.toHaveBeenCalled();
    });

    // A Jellyfin or Emby collection can hold items of any library, so the
    // library an exclusion was listed in does not decide.
    it('holds a due movie an exclusion listed in another library may be', async () => {
      const folder = '/media/movies/Sample Movie (2019)';
      const collection = arrangeDueMember([
        {
          mediaServerId: 'old',
          ruleGroupId: null,
          type: 'movie',
          tmdbId: 100,
          path: `${folder}/a.mp4`,
          libraryId: 'library-a',
        },
      ]);
      collection.libraryId = 'library-b';
      collectionMediaRepository.find.mockResolvedValue([
        createCollectionMedia(collection, { mediaServerId: 'new' }),
      ]);
      getMetadataBatch.mockResolvedValue([
        createMediaItem({
          id: 'new',
          type: 'movie',
          path: `${folder}/b.mp4`,
          providerIds: { tmdb: ['100'] },
        }),
      ]);
      itemExists.mockImplementation(async (id: string) => id !== 'old');

      await collectionWorkerService.execute();

      expect(collectionHandler.handleMedia).not.toHaveBeenCalled();
    });

    // A gone member is no longer described, so it cannot be told from an
    // excluded movie its cached ids reach in *arr. A show's TMDB id is
    // another namespace than a movie's.
    it.each([
      ['movie', 0],
      ['show', 1],
    ] as const)(
      'holds a gone member of a %s collection whose ids an excluded movie carries: %s handled',
      async (type, handled) => {
        const collection = arrangeDueMember([
          {
            mediaServerId: 'excluded',
            ruleGroupId: null,
            type: 'movie',
            tmdbId: 100,
          },
        ]);
        collection.type = type;
        collectionMediaRepository.find.mockResolvedValue([
          createCollectionMedia(collection, {
            mediaServerId: 'gone',
            tmdbId: 100,
          }),
        ]);
        itemExists.mockResolvedValue(false);

        await collectionWorkerService.execute();

        expect(collectionHandler.handleMedia).toHaveBeenCalledTimes(handled);
      },
    );

    // A due member the server cannot answer for may be an excluded movie
    // under a new id, in a movie collection. A show is never an excluded
    // movie.
    it.each([
      ['movie', 0],
      ['show', 1],
    ] as const)(
      'holds an unread due member of a %s collection while a movie is excluded: %s handled',
      async (type, handled) => {
        const collection = arrangeDueMember(
          [
            {
              mediaServerId: 'excluded',
              ruleGroupId: null,
              type: 'movie',
              tmdbId: 100,
            },
          ],
          { mediaServerId: 'due' },
        );
        collection.type = type;
        itemExists.mockRejectedValue(new Error('timeout'));

        await collectionWorkerService.execute();

        expect(collectionHandler.handleMedia).toHaveBeenCalledTimes(handled);
      },
    );

    // A batch read omits what it could not resolve, so an unread hierarchy
    // cannot show the member sits outside the cascade.
    it.each([
      ['fails', () => getMetadataBatch.mockRejectedValue(new Error('boom'))],
      [
        'answers for other ids only',
        () => getMetadataBatch.mockResolvedValue([{ id: 'episode-2' }]),
      ],
    ])(
      'leaves a member to the next run when the batch %s',
      async (_l, fault) => {
        arrangeDueMember([
          { mediaServerId: 'show-9', ruleGroupId: null, type: 'show' },
        ]);
        fault();

        await collectionWorkerService.execute();

        expect(collectionHandler.handleMedia).not.toHaveBeenCalled();
      },
    );
  });

  it('captures the media title before handling and carries it on the handled event (#3249)', async () => {
    const collection = createCollection({
      arrAction: ServarrAction.DELETE,
      type: 'movie',
    });
    const collectionMedia = createCollectionMedia(collection, {
      mediaServerId: 'gone-after-delete',
    });

    // getMetadata resolves before handling, then reports the item gone once the
    // delete action has run - the pre-handling snapshot is what the handled
    // notification relies on.
    const snapshot = { title: 'A Sample Movie', type: 'movie' };
    const getMetadata = jest
      .fn()
      .mockResolvedValueOnce(snapshot)
      .mockResolvedValue(undefined);
    mediaServerFactory.verifyConnection.mockResolvedValue({
      supportsFeature: jest.fn().mockReturnValue(false),
      getActiveSessions: jest.fn().mockResolvedValue(new Set<string>()),
      getMetadata,
    } as any);

    collectionRepository.find.mockResolvedValue([collection]);
    collectionMediaRepository.find.mockResolvedValue([collectionMedia]);
    collectionHandler.handleMedia.mockResolvedValue('handled');

    await collectionWorkerService.execute();

    expect(getMetadata).toHaveBeenCalledWith('gone-after-delete');
    expect(eventEmitter.emit).toHaveBeenCalledWith(
      MaintainerrEvent.CollectionMedia_Handled,
      expect.objectContaining({
        collectionName: collection.title,
        mediaItems: [
          { mediaServerId: 'gone-after-delete', metadata: snapshot },
        ],
        identifier: { type: 'collection', value: collection.id },
      }),
    );
  });

  it('skips flagged rule-owned media but still handles flagged manual media', async () => {
    const collection = createCollection({
      arrAction: ServarrAction.DELETE,
      type: 'movie',
    });
    const flaggedRuleOwnedMedia = createCollectionMedia(collection, {
      mediaServerId: 'rule-owned',
      includedByRule: true,
      manualMembershipSource: null,
      ruleEvaluationFailed: true,
    });
    const flaggedManualMedia = createCollectionMedia(collection, {
      mediaServerId: 'manual',
      includedByRule: false,
      manualMembershipSource: CollectionMediaManualMembershipSource.LOCAL,
      ruleEvaluationFailed: true,
    });

    collectionRepository.find.mockResolvedValue([collection]);
    collectionMediaRepository.find.mockResolvedValue([
      flaggedRuleOwnedMedia,
      flaggedManualMedia,
    ]);
    collectionHandler.handleMedia.mockResolvedValue('handled');

    await collectionWorkerService.execute();

    expect(collectionHandler.handleMedia).toHaveBeenCalledTimes(1);
    expect(collectionHandler.handleMedia).toHaveBeenCalledWith(
      collection,
      flaggedManualMedia,
      expect.any(ArrLookupCache),
    );
    expect(collectionHandler.handleMedia).not.toHaveBeenCalledWith(
      collection,
      flaggedRuleOwnedMedia,
    );
  });

  // A file can go into the Plex trash after the last rule run. Until the next
  // run holds it, the worker must not handle a member only its rule keeps.
  it('holds a rule-owned member that a fresh read finds in the trash, but not a manual one', async () => {
    const collection = createCollection({
      arrAction: ServarrAction.DELETE,
      type: 'movie',
    });
    const members = [
      createCollectionMedia(collection, { mediaServerId: 'rule-owned' }),
      createCollectionMedia(collection, {
        mediaServerId: 'manual',
        includedByRule: false,
        manualMembershipSource: CollectionMediaManualMembershipSource.LOCAL,
      }),
      createCollectionMedia(collection, {
        mediaServerId: 'rule-and-manual',
        manualMembershipSource: CollectionMediaManualMembershipSource.LOCAL,
      }),
    ];
    // A cached copy can predate the trash: only a fresh read shows it.
    mediaServerFactory.verifyConnection.mockResolvedValue({
      supportsFeature: (feature: MediaServerFeature) =>
        supportsFeature(MediaServerType.PLEX, feature),
      getActiveSessions: jest.fn().mockResolvedValue(new Set<string>()),
      getMetadata: jest.fn(
        (id: string, readOptions?: { trashState?: boolean }) =>
          Promise.resolve({ type: 'movie', trashed: readOptions?.trashState }),
      ),
    } as any);
    collectionRepository.find.mockResolvedValue([collection]);
    collectionMediaRepository.find.mockResolvedValue(members);
    collectionHandler.handleMedia.mockResolvedValue('handled');

    await collectionWorkerService.execute();

    expect(
      collectionHandler.handleMedia.mock.calls.map(
        ([, media]) => media.mediaServerId,
      ),
    ).toEqual(['manual', 'rule-and-manual']);
  });

  it('reads a member only its rule keeps once, for its trash state and its title', async () => {
    const collection = createCollection({
      arrAction: ServarrAction.DELETE,
      type: 'movie',
    });
    const snapshot = {
      id: 'rule-owned',
      title: 'A Sample Movie',
      type: 'movie',
    };
    const getMetadata = jest.fn().mockResolvedValue(snapshot);
    mediaServerFactory.verifyConnection.mockResolvedValue({
      supportsFeature: (feature: MediaServerFeature) =>
        supportsFeature(MediaServerType.PLEX, feature),
      getActiveSessions: jest.fn().mockResolvedValue(new Set<string>()),
      getMetadata,
    } as any);
    collectionRepository.find.mockResolvedValue([collection]);
    collectionMediaRepository.find.mockResolvedValue([
      createCollectionMedia(collection, { mediaServerId: 'rule-owned' }),
    ]);
    collectionHandler.handleMedia.mockResolvedValue('handled');

    await collectionWorkerService.execute();

    expect(getMetadata.mock.calls).toEqual([
      ['rule-owned', { trashState: true, reuseMetadata: true }],
    ]);
    expect(eventEmitter.emit).toHaveBeenCalledWith(
      MaintainerrEvent.CollectionMedia_Handled,
      expect.objectContaining({
        mediaItems: [{ mediaServerId: 'rule-owned', metadata: snapshot }],
      }),
    );
  });

  // As the snapshot read before it did: a cached copy names a gone item.
  it('names a member the server confirms is gone from a cached copy', async () => {
    const collection = createCollection({
      arrAction: ServarrAction.DELETE,
      type: 'movie',
    });
    const cached = { id: 'gone', title: 'A Sample Movie', type: 'movie' };
    mediaServerFactory.verifyConnection.mockResolvedValue({
      supportsFeature: (feature: MediaServerFeature) =>
        supportsFeature(MediaServerType.PLEX, feature),
      getActiveSessions: jest.fn().mockResolvedValue(new Set<string>()),
      getMetadata: jest.fn(
        (id: string, readOptions?: { trashState?: boolean }) =>
          Promise.resolve(readOptions?.trashState ? undefined : cached),
      ),
      itemExists: jest.fn().mockResolvedValue(false),
    } as any);
    collectionRepository.find.mockResolvedValue([collection]);
    collectionMediaRepository.find.mockResolvedValue([
      createCollectionMedia(collection, { mediaServerId: 'gone' }),
    ]);
    collectionHandler.handleMedia.mockResolvedValue('handled');

    await collectionWorkerService.execute();

    expect(eventEmitter.emit).toHaveBeenCalledWith(
      MaintainerrEvent.CollectionMedia_Handled,
      expect.objectContaining({
        mediaItems: [{ mediaServerId: 'gone', metadata: cached }],
      }),
    );
  });

  it('holds a rule-owned member whose trash state cannot be read, unless the server confirms it is gone', async () => {
    const collection = createCollection({
      arrAction: ServarrAction.DELETE,
      type: 'movie',
    });
    const members = ['gone', 'present', 'unreadable', 'episodes-unread'].map(
      (mediaServerId) => createCollectionMedia(collection, { mediaServerId }),
    );
    // Plex answers nothing both for an item that is gone and for a failed read.
    const exists: Record<string, () => Promise<boolean>> = {
      gone: () => Promise.resolve(false),
      present: () => Promise.resolve(true),
      unreadable: () => Promise.reject(new Error('Plex answered 503')),
    };
    mediaServerFactory.verifyConnection.mockResolvedValue({
      supportsFeature: (feature: MediaServerFeature) =>
        supportsFeature(MediaServerType.PLEX, feature),
      getActiveSessions: jest.fn().mockResolvedValue(new Set<string>()),
      getMetadata: jest.fn((id: string) =>
        Promise.resolve(
          id === 'episodes-unread'
            ? { type: 'movie', trashed: true, trashedUnconfirmed: true }
            : undefined,
        ),
      ),
      itemExists: jest.fn((id: string) => exists[id]()),
    } as any);
    collectionRepository.find.mockResolvedValue([collection]);
    collectionMediaRepository.find.mockResolvedValue(members);
    collectionHandler.handleMedia.mockResolvedValue('removed-missing');

    await collectionWorkerService.execute();

    expect(
      collectionHandler.handleMedia.mock.calls.map(
        ([, media]) => media.mediaServerId,
      ),
    ).toEqual(['gone']);
  });

  it('defers currently-playing media to the next run when the server reports active sessions', async () => {
    const collection = createCollection({
      arrAction: ServarrAction.DELETE,
      type: 'movie',
    });
    const playingMedia = createCollectionMedia(collection, {
      mediaServerId: 'playing',
    });
    const idleMedia = createCollectionMedia(collection, {
      mediaServerId: 'idle',
    });

    mediaServerFactory.verifyConnection.mockResolvedValue({
      supportsFeature: jest.fn().mockReturnValue(true),
      getActiveSessions: jest.fn().mockResolvedValue(new Set(['playing'])),
    } as any);

    collectionRepository.find.mockResolvedValue([collection]);
    collectionMediaRepository.find.mockResolvedValue([playingMedia, idleMedia]);
    collectionHandler.handleMedia.mockResolvedValue('handled');

    await collectionWorkerService.execute();

    expect(collectionHandler.handleMedia).toHaveBeenCalledTimes(1);
    expect(collectionHandler.handleMedia).toHaveBeenCalledWith(
      collection,
      idleMedia,
      expect.any(ArrLookupCache),
    );
    expect(collectionHandler.handleMedia).not.toHaveBeenCalledWith(
      collection,
      playingMedia,
    );
    expect(logger.log).toHaveBeenCalledWith(
      `Deferring 1 currently-playing media item(s) in collection '${collection.title}' to the next run`,
    );
  });

  it('should not report failed media as handled', async () => {
    settings.seerrConfigured.mockReturnValue(true);

    const collection = createCollection({
      arrAction: ServarrAction.DELETE,
      type: 'show',
    });
    const collectionMedia = createCollectionMedia(collection);

    collectionRepository.find.mockResolvedValue([collection]);
    collectionMediaRepository.find.mockResolvedValue([collectionMedia]);
    collectionHandler.handleMedia.mockResolvedValue('failed');

    await collectionWorkerService.execute();

    expect(seerrApi.api.post).not.toHaveBeenCalled();
    expect(eventEmitter.emit).toHaveBeenCalledWith(
      MaintainerrEvent.CollectionHandler_Failed,
      expect.objectContaining({
        collectionName: collection.title,
        mediaItems: [{ mediaServerId: collectionMedia.mediaServerId }],
        identifier: { type: 'collection', value: collection.id },
      }),
    );
    expect(eventEmitter.emit).not.toHaveBeenCalledWith(
      MaintainerrEvent.CollectionMedia_Handled,
      expect.anything(),
    );
  });

  it('does not notify or trigger availability sync when media was pruned as missing', async () => {
    settings.seerrConfigured.mockReturnValue(true);

    const collection = createCollection({
      arrAction: ServarrAction.DELETE,
      type: 'show',
    });
    const collectionMedia = createCollectionMedia(collection);

    collectionRepository.find.mockResolvedValue([collection]);
    collectionMediaRepository.find.mockResolvedValue([collectionMedia]);
    collectionHandler.handleMedia.mockResolvedValue('removed-missing');

    await collectionWorkerService.execute();

    // The item was already gone - nothing on disk changed, so no sync and
    // neither the handled nor the failed notification fires.
    expect(seerrApi.api.post).not.toHaveBeenCalled();
    expect(eventEmitter.emit).not.toHaveBeenCalledWith(
      MaintainerrEvent.CollectionHandler_Failed,
      expect.anything(),
    );
    expect(eventEmitter.emit).not.toHaveBeenCalledWith(
      MaintainerrEvent.CollectionMedia_Handled,
      expect.anything(),
    );
  });

  it('should emit failure and continue when media handling throws', async () => {
    settings.seerrConfigured.mockReturnValue(true);

    const collection = createCollection({
      arrAction: ServarrAction.DELETE,
      type: 'show',
    });
    const firstCollectionMedia = createCollectionMedia(collection, {
      mediaServerId: '1',
    });
    const secondCollectionMedia = createCollectionMedia(collection, {
      mediaServerId: '2',
    });

    collectionRepository.find.mockResolvedValue([collection]);
    collectionMediaRepository.find.mockResolvedValue([
      firstCollectionMedia,
      secondCollectionMedia,
    ]);
    collectionHandler.handleMedia
      .mockRejectedValueOnce(new Error('boom'))
      .mockResolvedValueOnce('handled');

    await collectionWorkerService.execute();

    expect(collectionHandler.handleMedia).toHaveBeenCalledTimes(2);
    expect(seerrApi.api.post).toHaveBeenCalled();
    expect(eventEmitter.emit).toHaveBeenCalledWith(
      MaintainerrEvent.CollectionHandler_Failed,
      expect.objectContaining({
        collectionName: collection.title,
        mediaItems: [{ mediaServerId: firstCollectionMedia.mediaServerId }],
        identifier: { type: 'collection', value: collection.id },
      }),
    );
  });
});
