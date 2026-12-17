import {
  CollectionHandlerFinishedEventDto,
  CollectionHandlerProgressedEventDto,
  CollectionHandlerStartedEventDto,
  MaintainerrEvent,
  MediaItem,
  MediaServerFeature,
} from '@maintainerr/contracts';
import { Injectable } from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { InjectRepository } from '@nestjs/typeorm';
import { LessThanOrEqual, Repository } from 'typeorm';
import { delay } from '../../utils/delay';
import { readItemPresence } from '../api/media-server/item-presence.util';
import type { IMediaServerService } from '../api/media-server/media-server.interface';
import { MediaServerFactory } from '../api/media-server/media-server.factory';
import { SeerrApiService } from '../api/seerr-api/seerr-api.service';
import {
  CollectionHandlerFailedDto,
  CollectionMediaHandledDto,
  NotificationMediaItem,
} from '../events/events.dto';
import { MaintainerrLogger } from '../logging/logs.service';
import { Exclusion } from '../rules/entities/exclusion.entities';
import { RuleGroup } from '../rules/entities/rule-group.entities';
import {
  buildExclusionCascadeSets,
  isMediaItemExcluded,
} from '../rules/helpers/exclusion-cascade.helper';
import {
  completeFromItemRows,
  excludedMovieRows,
  findHeldItems,
  sharesProviderId,
} from '../rules/helpers/exclusion-identity.helper';
import { SettingsDataService } from '../settings/settings-data.service';
import {
  ExecutionLockService,
  RULES_COLLECTIONS_EXECUTION_LOCK_KEY,
} from '../tasks/execution-lock.service';
import { TaskBase } from '../tasks/task.base';
import { TasksService } from '../tasks/tasks.service';
import { CollectionHandler, HandleMediaResult } from './collection-handler';
import {
  CollectionsService,
  getCollectionDangerDate,
} from './collections.service';
import { ArrLookupCache } from '../rules/helpers/arr-lookup-cache';
import { Collection } from './entities/collection.entities';
import {
  CollectionMedia,
  hasCollectionMediaManualMembership,
  hasCollectionMediaRuleMembership,
} from './entities/collection_media.entities';
import { ServarrAction } from './interfaces/collection.interface';

/**
 * The window the worker should act on, in days: `null` for "never", 0 for
 * "now".
 *
 * The rule form hides the timer for CHANGE_QUALITY_PROFILE and saves no window,
 * so a profile change is always due now. Any window still stored on such a
 * collection is vestigial - left behind by the action it was converted from -
 * and must neither strand the collection nor delay it.
 */
const effectiveDeletionWindow = (collection: Collection): number | null =>
  collection.arrAction === ServarrAction.CHANGE_QUALITY_PROFILE
    ? 0
    : (collection.deleteAfterDays ?? null);

@Injectable()
export class CollectionWorkerService extends TaskBase {
  protected name = 'Collection Handler';
  protected cronSchedule = ''; // overriden in onBootstrapHook

  constructor(
    @InjectRepository(Collection)
    private readonly collectionRepo: Repository<Collection>,
    @InjectRepository(CollectionMedia)
    private readonly collectionMediaRepo: Repository<CollectionMedia>,
    @InjectRepository(Exclusion)
    private readonly exclusionRepo: Repository<Exclusion>,
    @InjectRepository(RuleGroup)
    private readonly ruleGroupRepo: Repository<RuleGroup>,
    private readonly seerrApi: SeerrApiService,
    protected readonly taskService: TasksService,
    private readonly settings: SettingsDataService,
    private readonly eventEmitter: EventEmitter2,
    private readonly collectionHandler: CollectionHandler,
    private readonly collectionsService: CollectionsService,
    private readonly mediaServerFactory: MediaServerFactory,
    protected readonly logger: MaintainerrLogger,
    private readonly executionLock: ExecutionLockService,
  ) {
    logger.setContext(CollectionWorkerService.name);
    super(taskService, logger);
  }

  protected onBootstrapHook(): void {
    this.cronSchedule = this.settings.collection_handler_job_cron;
  }

  /**
   * Every global exclusion, plus the ones scoped to a collection's own group,
   * and the movie rows a rule run judges for it.
   */
  private async readExclusionsPerCollection(): Promise<{
    exclusionsFor: (collectionId: number) => Exclusion[];
    excludedMoviesFor: (collectionId: number) => Exclusion[];
  }> {
    const [exclusions, ruleGroups] = await Promise.all([
      this.exclusionRepo.find(),
      this.ruleGroupRepo.find(),
    ]);

    const ruleGroupIdByCollectionId = new Map(
      ruleGroups.map((ruleGroup) => [ruleGroup.collectionId, ruleGroup.id]),
    );

    const exclusionsFor = (collectionId: number) => {
      const ruleGroupId = ruleGroupIdByCollectionId.get(collectionId);
      return exclusions.filter(
        (exclusion) =>
          exclusion.ruleGroupId == null ||
          exclusion.ruleGroupId === ruleGroupId,
      );
    };
    return {
      exclusionsFor,
      // As a rule run judges them (#4255).
      excludedMoviesFor: (collectionId) =>
        completeFromItemRows(
          excludedMovieRows(exclusionsFor(collectionId), exclusions),
        ),
    };
  }

  /** The cascade a rule run applies, so a show or legacy row reaches its own
   * descendants (#2858). The hierarchy costs a request, so it is only read when
   * an exclusion can reach past its own id. */
  private async dropExcludedMedia(
    mediaServer: IMediaServerService,
    exclusions: Exclusion[],
    dueMedia: CollectionMedia[],
  ): Promise<CollectionMedia[]> {
    if (exclusions.length === 0 || dueMedia.length === 0) {
      return dueMedia;
    }

    const cascade = buildExclusionCascadeSets(exclusions);
    const cascades =
      cascade.excludedShowIds.size > 0 ||
      cascade.excludedSeasonIds.size > 0 ||
      cascade.legacyParentIds.size > 0;

    if (!cascades) {
      return dueMedia.filter(
        (media) => !isMediaItemExcluded(cascade, { id: media.mediaServerId }),
      );
    }

    const hierarchyById = new Map<string, MediaItem>();
    try {
      for (const item of await mediaServer.getMetadataBatch(
        dueMedia.map((media) => media.mediaServerId),
      )) {
        hierarchyById.set(item.id, item);
      }
    } catch (error) {
      this.logger.debug(error);
    }

    return dueMedia.filter((media) => {
      const item = hierarchyById.get(media.mediaServerId);

      // A batch read omits what it could not resolve, so no hierarchy means
      // unread, not unrelated. This is the only path that deletes.
      if (!item) return false;

      return !isMediaItemExcluded(cascade, item);
    });
  }

  /**
   * What a rule run holds (#4255): a due movie that an excluded movie, gone
   * under its old id, may be, judged on the item as the server describes it;
   * one the server cannot answer for is held. A gone member is no longer
   * described, so it cannot be told from the excluded movie, which its cached
   * ids reach in *arr: one whose ids an excluded movie carries is held until
   * maintenance prunes it. Only in a movie collection: a show is never an
   * excluded movie, and its TMDB id is another namespace than a movie's.
   */
  private async dropHeldMovies(
    mediaServer: IMediaServerService,
    exclusions: Exclusion[],
    dueMedia: CollectionMedia[],
    collection: Collection,
  ): Promise<CollectionMedia[]> {
    const movies = exclusions.filter(
      (exclusion) =>
        exclusion.type === 'movie' &&
        (exclusion.tmdbId != null || exclusion.tvdbId != null),
    );
    if (
      collection.type !== 'movie' ||
      dueMedia.length === 0 ||
      movies.length === 0
    ) {
      return dueMedia;
    }

    const { found, missing } = await readItemPresence(
      mediaServer,
      dueMedia.map((media) => media.mediaServerId),
      (error) => this.logger.debug(error),
    );
    const held = await findHeldItems(
      mediaServer,
      movies,
      [...found.values()],
      (error) => this.logger.debug(error),
    );

    return dueMedia.filter((media) =>
      missing.has(media.mediaServerId)
        ? !movies.some((exclusion) => sharesProviderId(exclusion, media))
        : found.has(media.mediaServerId) && !held.has(media.mediaServerId),
    );
  }

  /**
   * A member only its rule keeps, read past the cache, and why it is not
   * handled yet: a file can go into the trash after the last rule run, which
   * holds such a member only from the next run on (#4207). A read that answers
   * nothing holds it too, unless the server confirms the item is gone, which
   * leaves the member to the handler as before.
   */
  private async readTrashState(
    mediaServer: IMediaServerService,
    mediaServerId: string,
  ): Promise<{ item?: MediaItem; holdReason?: string }> {
    let item: MediaItem | undefined;
    try {
      item = await mediaServer.getMetadata(mediaServerId, {
        trashState: true,
        reuseMetadata: true,
      });
    } catch (error) {
      // Outside the read contract, which answers undefined: handled as before.
      this.logger.debug(error);
      return {};
    }
    if (item) {
      if (!item.trashed) {
        return { item };
      }
      return {
        item,
        holdReason: item.trashedUnconfirmed
          ? 'its trash state could not be read'
          : "it is in the media server's trash",
      };
    }
    let gone = false;
    try {
      gone = !(await mediaServer.itemExists(mediaServerId));
    } catch (error) {
      this.logger.debug(error);
    }
    if (!gone) {
      return { holdReason: 'its trash state could not be read' };
    }
    // Gone: a cached copy, if any, still names it in the notification.
    try {
      return { item: await mediaServer.getMetadata(mediaServerId) };
    } catch (error) {
      this.logger.debug(error);
      return {};
    }
  }

  protected async executeTask() {
    this.eventEmitter.emit(
      MaintainerrEvent.CollectionHandler_Started,
      new CollectionHandlerStartedEventDto(
        'Started handling of all collections',
      ),
    );

    // Acquire shared lock to avoid overlap with rule execution
    const release = await this.executionLock.acquire(
      RULES_COLLECTIONS_EXECUTION_LOCK_KEY,
    );
    let failed = false;

    try {
      // Verify the only hard dependency for collection handling: the media
      // server. Ancillary services (Radarr/Sonarr/Seerr/Tautulli) are
      // exercised at the call site by the handler, so a transient blip in
      // an unrelated backend must not abort the whole run. Plex auto
      // re-discovery is handled inside verifyConnection().
      let mediaServer: IMediaServerService;
      try {
        mediaServer = await this.mediaServerFactory.verifyConnection();
      } catch (error) {
        failed = true;
        this.logger.log(
          'Media server unreachable. Skipping collection handling.',
        );
        this.logger.debug(error);
        this.eventEmitter.emit(MaintainerrEvent.CollectionHandler_Failed);
        return;
      }

      // Currently-playing media is deferred to the next run so we don't act on
      // it - chiefly delete it - out from under an active viewer. Best-effort:
      // fetched once at the start of the run (media that starts playing mid-run
      // isn't protected until next time), and an empty set (nothing playing or
      // a failed lookup) simply means "handle as usual".
      const playingItemIds = await mediaServer.getActiveSessions();

      this.logger.log('Started handling of all collections');
      let handledCollectionMedia = 0;
      let removedMissingMedia = 0;
      let collectionHandlingFailed = false;
      let doNothingCollectionCount = 0;
      let noWindowCollectionCount = 0;
      let noDueMediaCollectionCount = 0;

      // loop over all active collections
      const collections = await this.collectionRepo.find({
        where: { isActive: true },
      });

      const collectionsToHandle = collections.filter((collection) => {
        if (collection.arrAction === ServarrAction.DO_NOTHING) {
          doNothingCollectionCount++;
          this.logger.log(
            `Skipping collection '${collection.title}' as its action is 'Do Nothing'`,
          );
          return false;
        }

        // No window means no deadline, which is what every other consumer of
        // deleteAfterDays already reads it as: the contracts helper answers no
        // delete date, the collection card shows "Never", and the overlay
        // processor draws no countdown. Only the due query read it as 0, which
        // made the danger date now and every member due at once.
        if (effectiveDeletionWindow(collection) == null) {
          noWindowCollectionCount++;
          this.logger.log(
            `Skipping collection '${collection.title}' as it has no 'take action after days' set`,
          );
          return false;
        }

        return true;
      });

      const collectionHandleMediaGroup: {
        collection: Collection;
        mediaToHandle: CollectionMedia[];
      }[] = [];

      // Nothing else protects an excluded member: membership is reconciled only
      // by a rule run, and never for a manually added one.
      const { exclusionsFor, excludedMoviesFor } =
        await this.readExclusionsPerCollection();

      for (const collection of collectionsToHandle) {
        const dangerDate = getCollectionDangerDate(
          effectiveDeletionWindow(collection),
        );

        const dueMedia = (
          await this.collectionMediaRepo.find({
            where: {
              collectionId: collection.id,
              addDate: LessThanOrEqual(dangerDate),
            },
          })
        ).filter(
          (media) =>
            !media.ruleEvaluationFailed ||
            hasCollectionMediaManualMembership(media),
        );

        const eligibleMedia = await this.dropHeldMovies(
          mediaServer,
          excludedMoviesFor(collection.id),
          await this.dropExcludedMedia(
            mediaServer,
            exclusionsFor(collection.id),
            dueMedia,
          ),
          collection,
        );

        // Defer any eligible media that is currently being streamed; it stays
        // eligible and is picked up on the next run.
        const mediaToHandle =
          playingItemIds.size > 0
            ? eligibleMedia.filter(
                (media) => !playingItemIds.has(media.mediaServerId),
              )
            : eligibleMedia;

        const deferredPlaying = eligibleMedia.length - mediaToHandle.length;
        if (deferredPlaying > 0) {
          this.logger.log(
            `Deferring ${deferredPlaying} currently-playing media item(s) in collection '${collection.title}' to the next run`,
          );
        }

        if (mediaToHandle.length === 0) {
          noDueMediaCollectionCount++;
          this.logger.debug(
            `Skipping collection '${collection.title}' because no media is due for handling`,
          );
          continue;
        }

        collectionHandleMediaGroup.push({
          collection,
          mediaToHandle,
        });
      }

      this.logger.log(
        `Collection handler summary: ${collections.length} total (isActive), ${doNothingCollectionCount} skipped (Do Nothing), ${noWindowCollectionCount} skipped (no window set), ${noDueMediaCollectionCount} skipped (no due media), ${collectionHandleMediaGroup.length} queued for handling`,
      );

      const totalMediaToHandle = collectionHandleMediaGroup.reduce(
        (acc, curr) => acc + curr.mediaToHandle.length,
        0,
      );

      const progressedEvent =
        totalMediaToHandle > 0
          ? new CollectionHandlerProgressedEventDto()
          : null;

      const emitProgressedEvent = () => {
        if (!progressedEvent) return;
        progressedEvent.time = new Date();
        this.eventEmitter.emit(
          MaintainerrEvent.CollectionHandler_Progressed,
          progressedEvent,
        );
      };

      if (progressedEvent) {
        progressedEvent.totalCollections = collectionHandleMediaGroup.length;
        progressedEvent.totalMediaToHandle = totalMediaToHandle;
        emitProgressedEvent();
      }

      const readsTrash = mediaServer.supportsFeature(MediaServerFeature.TRASH);

      for (const collectionGroup of collectionHandleMediaGroup) {
        const collection = collectionGroup.collection;
        const collectionMedia = collectionGroup.mediaToHandle;

        if (progressedEvent) {
          progressedEvent.processingCollection = {
            name: collection.title,
            processedMedias: 0,
            totalMedias: collectionMedia.length,
          };
          emitProgressedEvent();
        }

        this.logger.log(`Handling collection '${collection.title}'`);
        const handledMediaForNotification: NotificationMediaItem[] = [];
        const failedMediaForNotification: { mediaServerId: string }[] = [];
        // Memoizes only the full-library listings the id fallback reads; every
        // identity lookup and post-deletion read stays fresh.
        const libraryReads = new ArrLookupCache();
        let heldInTrash = 0;
        const countProcessed = () => {
          if (progressedEvent) {
            progressedEvent.processingCollection!.processedMedias++;
            progressedEvent.processedMedias++;
          }
          emitProgressedEvent();
        };

        for (const media of collectionMedia) {
          // Snapshot the metadata before handling: a delete-style action removes
          // the item from the media server, so the handled notification's own
          // title lookup would come back empty and fall back to a generic
          // "no longer exists" message (#3249). Best-effort - an unresolved
          // snapshot just defers to that lookup, preserving prior behaviour.
          // A member only its rule keeps is read for its trash state instead.
          let mediaData: MediaItem | undefined;
          let holdReason: string | undefined;
          if (
            readsTrash &&
            hasCollectionMediaRuleMembership(media) &&
            !hasCollectionMediaManualMembership(media)
          ) {
            ({ item: mediaData, holdReason } = await this.readTrashState(
              mediaServer,
              media.mediaServerId,
            ));
          } else {
            try {
              mediaData = await mediaServer.getMetadata(media.mediaServerId);
            } catch (error) {
              this.logger.debug(error);
            }
          }

          if (holdReason) {
            heldInTrash++;
            this.logger.debug(
              `Deferring media with id ${media.mediaServerId} in collection '${collection.title}': ${holdReason}`,
            );
            countProcessed();
            continue;
          }

          let result: HandleMediaResult = 'failed';
          let handlingError: unknown;

          try {
            result = await this.collectionHandler.handleMedia(
              collection,
              media,
              libraryReads,
            );
          } catch (error) {
            handlingError = error;
          }

          if (result === 'handled') {
            handledCollectionMedia++;
            handledMediaForNotification.push({
              mediaServerId: media.mediaServerId,
              metadata: mediaData,
            });
          } else if (result === 'removed-missing') {
            // The item was already gone from the media server and has been
            // pruned from the collection(s). It wasn't a failure and nothing
            // on disk was altered, so it stays out of both notification lists
            // and doesn't trigger availability sync - the handler already
            // logged the cleanup.
            removedMissingMedia++;
          } else {
            collectionHandlingFailed = true;
            failedMediaForNotification.push({
              mediaServerId: media.mediaServerId,
            });

            // Warn so a failed action stays visible without DEBUG; the
            // per-collection failure notification below is the user-facing
            // signal. A thrown error carries its message; a soft `'failed'` was
            // already logged at debug in the API layer.
            const reason =
              handlingError instanceof Error
                ? handlingError.message
                : 'the configured action could not be completed';
            this.logger.warn(
              `Failed to handle media with id ${media.mediaServerId} in collection '${collection.title}': ${reason}`,
            );
            if (handlingError) {
              this.logger.debug(handlingError);
            }
          }

          countProcessed();
        }

        if (heldInTrash > 0) {
          this.logger.log(
            `Deferring ${heldInTrash} media item(s) in collection '${collection.title}' to the next run: in the media server's trash, or their trash state could not be read`,
          );
        }

        // handle notification
        if (handledMediaForNotification.length > 0) {
          this.eventEmitter.emit(
            MaintainerrEvent.CollectionMedia_Handled,
            new CollectionMediaHandledDto(
              handledMediaForNotification,
              collection.title,
              { type: 'collection', value: collection.id },
            ),
          );
        }

        // Emit per failing collection so the notification can name which
        // collection failed.
        if (failedMediaForNotification.length > 0) {
          this.eventEmitter.emit(
            MaintainerrEvent.CollectionHandler_Failed,
            new CollectionHandlerFailedDto(
              failedMediaForNotification,
              collection.title,
              undefined,
              { type: 'collection', value: collection.id },
            ),
          );
        }

        if (progressedEvent) {
          progressedEvent.processedCollections++;
        }
        emitProgressedEvent();

        this.logger.log(`Handling collection '${collection.title}' finished`);
      }

      if (collectionHandlingFailed) {
        failed = true;
      }

      if (removedMissingMedia > 0) {
        this.logger.log(
          `Removed ${removedMissingMedia} item(s) from collections because they no longer exist on the media server`,
        );
      }

      if (handledCollectionMedia > 0) {
        if (this.settings.seerrConfigured()) {
          await delay(7000, async () => {
            try {
              // rethrow, or post() answers undefined and this catch never runs.
              await this.seerrApi.api.post(
                '/settings/jobs/availability-sync/run',
                undefined,
                undefined,
                { rethrow: true },
              );

              this.logger.log(
                `All collections handled. Triggered Seerr's availability-sync because media was altered`,
              );
            } catch (error) {
              this.logger.error(`Failed to trigger Seerr's availability-sync`);
              this.logger.debug(error);
            }
          });
        }
      } else {
        this.logger.log(`All collections handled. No data was altered`);
      }

      // Update cached total size for all collections
      this.logger.log('Updating collection size cache...');
      const allCollections = await this.collectionRepo.find();
      for (const collection of allCollections) {
        try {
          await this.collectionsService.updateCollectionTotalSize(
            collection.id,
          );
        } catch (error) {
          this.logger.debug(
            `Failed to update size for collection '${collection.title}'`,
          );
          this.logger.debug(error);
        }
      }
      this.logger.log('Collection size cache updated');
    } catch (error) {
      failed = true;
      this.logger.error('Collection handling failed');
      this.logger.debug(error);
      // Run-level failure with no single collection in context; the per
      // collection failures above emit their own, more specific events.
      this.eventEmitter.emit(MaintainerrEvent.CollectionHandler_Failed);
    } finally {
      release();

      this.eventEmitter.emit(
        MaintainerrEvent.CollectionHandler_Finished,
        new CollectionHandlerFinishedEventDto(
          failed
            ? 'Finished collection handling with errors'
            : 'Finished collection handling',
        ),
      );
    }
  }
}
