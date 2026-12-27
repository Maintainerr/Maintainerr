import {
  ApplicationNames,
  IComparisonStatistics,
  MaintainerrEvent,
  MediaItem,
  MediaItemType,
  MediaServerFeature,
  RuleHandlerFinishedEventDto,
  RuleHandlerStartedEventDto,
} from '@maintainerr/contracts';
import { Injectable } from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import cacheManager from '../../api/lib/cache';
import { MediaServerFactory } from '../../api/media-server/media-server.factory';
import { IMediaServerService } from '../../api/media-server/media-server.interface';
import { TracearrApiService } from '../../api/tracearr-api/tracearr-api.service';
import { CollectionsService } from '../../collections/collections.service';
import { Collection } from '../../collections/entities/collection.entities';
import {
  CollectionMediaManualMembershipSource,
  hasCollectionMediaManualMembership,
  hasCollectionMediaRuleMembership,
  isCollectionMediaAutomatic,
} from '../../collections/entities/collection_media.entities';
import { CollectionMediaChange } from '../../collections/interfaces/collection-media.interface';
import { RecentlyHandledMediaService } from '../../collections/recently-handled-media.service';
import {
  CollectionMediaAddedDto,
  CollectionMediaRemovedDto,
  RuleGroupExecutedDto,
  RuleHandlerFailedDto,
} from '../../events/events.dto';
import { ServarrTagService } from '../../actions/servarr-tag.service';
import { MaintainerrLogger } from '../../logging/logs.service';
import { SettingsDataService } from '../../settings/settings-data.service';
import { Application, RuleConstants } from '../constants/rules.constants';
import { RuleDto } from '../dtos/rule.dto';
import { RuleGroupDto } from '../dtos/ruleGroup.dto';
import { RuleGroup } from '../entities/rule-group.entities';
import {
  buildExclusionCascadeSets,
  isMediaItemExcluded,
} from '../helpers/exclusion-cascade.helper';
import {
  folderOf,
  hasMovieIdentity,
} from '../helpers/exclusion-identity.helper';
import { ArrLookupCache } from '../helpers/arr-lookup-cache';
import { RuleComparatorServiceFactory } from '../helpers/rule.comparator.service';
import { RulesService } from '../rules.service';
import { RuleExecutorProgressService } from './rule-executor-progress.service';

/**
 * Paginated media data for rule processing.
 * Uses server-agnostic MediaItem[] for compatibility with both Plex and Jellyfin.
 */
interface MediaDataPage {
  page: number;
  finished: boolean;
  data: MediaItem[];
}

interface MediaServerSyncContext {
  collection?: Collection;
  skipManualChildImport?: boolean;
  skipManualChildImportReason?: 'newly-linked-automatic-collection';
  sharedManualCollection?: boolean;
}

interface CollectionMembershipSyncChanges {
  addedMediaServerIds: Set<string>;
  removedMediaServerIds: Set<string>;
}

export type RuleExecutionFailureReason = 'media-server-unreachable';

export type RuleExecutionResult =
  | { status: 'success' }
  | {
      status: 'failed';
      failedPayload: RuleHandlerFailedDto;
      reason?: RuleExecutionFailureReason;
    }
  | { status: 'aborted' }
  | { status: 'skipped'; reason: 'not-found' | 'inactive' };

class RuleExecutionFailure extends Error {
  constructor(
    public readonly payload: RuleHandlerFailedDto,
    public readonly reason?: RuleExecutionFailureReason,
    message?: string,
  ) {
    super(message ?? 'Rule execution failed');
    this.name = RuleExecutionFailure.name;
  }
}

@Injectable()
export class RuleExecutorService {
  ruleConstants: RuleConstants;
  userId: string;
  mediaData: MediaDataPage;
  mediaDataType: MediaItemType | undefined;
  workerData: MediaItem[];
  resultData: MediaItem[];
  statisticsData: IComparisonStatistics[];
  transientFailureMediaIds: Set<string> = new Set<string>();
  heldMediaServerIds: Set<string> = new Set<string>();
  Data: MediaItem[];
  startTime: Date;

  constructor(
    private readonly rulesService: RulesService,
    private readonly mediaServerFactory: MediaServerFactory,
    private readonly collectionService: CollectionsService,
    private readonly settings: SettingsDataService,
    private readonly comparatorFactory: RuleComparatorServiceFactory,
    private readonly eventEmitter: EventEmitter2,
    private readonly progressManager: RuleExecutorProgressService,
    private readonly logger: MaintainerrLogger,
    private readonly recentlyHandledMedia: RecentlyHandledMediaService,
    private readonly servarrTagService: ServarrTagService,
    private readonly tracearrApi: TracearrApiService,
  ) {
    logger.setContext(RuleExecutorService.name);
    this.ruleConstants = new RuleConstants();
    this.mediaData = { page: 1, finished: false, data: [] };
  }

  private async getMediaServer(): Promise<IMediaServerService> {
    return this.mediaServerFactory.getService();
  }

  private usesTracearr(ruleGroup: RuleGroupDto): boolean {
    return ruleGroup.rules.some((rule) => {
      const parsedRule = (
        'ruleJson' in rule ? JSON.parse(rule.ruleJson) : rule
      ) as RuleDto;
      return (
        parsedRule.firstVal[0] === Application.TRACEARR ||
        parsedRule.lastVal?.[0] === Application.TRACEARR
      );
    });
  }

  /** Both sides of a rule count: a Seerr date compared against a Tautulli one needs both. */
  private async findUnavailableApplications(
    ruleGroup: RuleGroupDto,
  ): Promise<string[]> {
    const referenced = new Set<Application>();
    for (const rule of ruleGroup.rules) {
      const parsedRule = (
        'ruleJson' in rule ? JSON.parse(rule.ruleJson) : rule
      ) as RuleDto;
      referenced.add(parsedRule.firstVal[0]);
      if (parsedRule.lastVal) {
        referenced.add(parsedRule.lastVal[0]);
      }
    }

    const unavailable = await this.rulesService.getUnavailableApplications();
    return unavailable
      .filter((application) => referenced.has(application))
      .map(
        (application) => ApplicationNames[application] ?? `app ${application}`,
      );
  }

  private buildRuleHandlerFailedDto(
    rulegroup?: Partial<Pick<RuleGroup, 'id' | 'name' | 'collectionId'>> & {
      collection?: { title?: string } | null;
    },
    collectionName?: string,
  ): RuleHandlerFailedDto {
    return new RuleHandlerFailedDto(
      collectionName ??
        rulegroup?.collection?.title ??
        rulegroup?.name ??
        (rulegroup?.collectionId
          ? `Unknown (collectionId: ${rulegroup.collectionId})`
          : undefined),
      rulegroup?.id
        ? {
            type: 'rulegroup',
            value: rulegroup.id,
          }
        : undefined,
    );
  }

  public async executeForRuleGroups(
    ruleGroupId: number,
    abortSignal: AbortSignal,
  ): Promise<RuleExecutionResult> {
    const ruleGroup = await this.rulesService.getRuleGroup(ruleGroupId);

    if (!ruleGroup) {
      this.logger.warn(
        `Rule group ${ruleGroupId} not found. Skipping rule execution.`,
      );
      return { status: 'skipped', reason: 'not-found' };
    }

    if (!ruleGroup.isActive) {
      this.logger.log(
        `Rule group '${ruleGroup.name}' is not active. Skipping rule execution.`,
      );
      return { status: 'skipped', reason: 'inactive' };
    }

    let failedPayload: RuleHandlerFailedDto | undefined;
    let result: RuleExecutionResult = { status: 'success' };
    const membersBefore = await this.getMemberIds(ruleGroup);

    try {
      abortSignal.throwIfAborted();

      this.eventEmitter.emit(
        MaintainerrEvent.RuleHandler_Started,
        new RuleHandlerStartedEventDto(
          `Started execution of rule '${ruleGroup.name}'`,
        ),
      );

      this.logger.log(`Starting execution of rule '${ruleGroup.name}'`);

      // Validate that libraryId is set - required after migrating between media servers
      if (!ruleGroup.libraryId || ruleGroup.libraryId === '') {
        this.logger.error(
          `Rule group '${ruleGroup.name}' has no library assigned. ` +
            `Please edit the rule group and select a library before running.`,
        );
        throw new RuleExecutionFailure(
          this.buildRuleHandlerFailedDto(ruleGroup, ruleGroup.name),
        );
      }

      // Absent, not merely unreachable: every property reading it answers the
      // transient signal for every item, which holds the collection and retries
      // next run. That part is by design; being silent about it is not.
      const missing = await this.findUnavailableApplications(ruleGroup);
      if (missing.length > 0) {
        this.logger.warn(
          `Rule group '${ruleGroup.name}' reads ${missing.join(', ')}, not available for this server. ` +
            `Its collection is held until you configure it or remove those rules.`,
        );
      }

      // Verify the only hard dependency for rule execution: the media server.
      // Ancillary services (Radarr/Sonarr/Seerr/Tautulli) are exercised at the
      // call site by the rules that actually use them, so a transient blip in
      // an unrelated backend must not abort the whole rule run. Plex auto
      // re-discovery is handled inside verifyConnection().
      try {
        await this.mediaServerFactory.verifyConnection();
      } catch (error) {
        this.logger.warn(
          `Media server unreachable. Skipping execution of rule '${ruleGroup.name}'.`,
        );
        this.logger.debug(error);
        throw new RuleExecutionFailure(
          this.buildRuleHandlerFailedDto(ruleGroup),
          'media-server-unreachable',
        );
      }

      // reset API caches, make sure latest data is used
      cacheManager.flushAll();

      const comparator = this.comparatorFactory.create();
      const mediaServer = await this.getMediaServer();

      const mediaItemCount = await mediaServer.getLibraryContentCount(
        ruleGroup.libraryId.toString(),
        ruleGroup.dataType ? ruleGroup.dataType : undefined,
      );

      const totalEvaluations = mediaItemCount * ruleGroup.rules.length;

      this.progressManager.initialize({
        name: ruleGroup.name,
        totalEvaluations: totalEvaluations,
      });

      let collectionSyncChanges: CollectionMembershipSyncChanges = {
        addedMediaServerIds: new Set<string>(),
        removedMediaServerIds: new Set<string>(),
      };
      this.heldMediaServerIds = new Set<string>();

      // Snapshot whether this collection was already linked to a media server
      // collection BEFORE this run. handleCollection below can link a freshly
      // created automatic collection to a pre-existing, same-named server
      // collection; the post-handle state would then look "already linked" and
      // make the sync below import that collection's existing contents as
      // manual. Capturing the pre-run state lets the run that *establishes* the
      // link skip that import - the membership-provenance guard (#2663)
      // otherwise reads the link state too late (after handleCollection has
      // already linked it) and never skips.
      //
      // Be honest about the scope: this only suppresses the import on the run
      // that adopts the collection. On the NEXT run the collection is already
      // linked (collectionLinkedBeforeRun === true), so the import runs and the
      // pre-existing, rule-unselected items get tracked as manual then. We can't
      // distinguish "was on the BoxSet at adoption time" from "the user added it
      // to the BoxSet afterwards" without persisted provenance, so the guard
      // only removes the noisy first-run flood - a long-lived adopted collection
      // still absorbs its foreign items as manual on a later run.
      const collectionLinkedBeforeRun = ruleGroup.collection?.id
        ? Boolean(
            (
              await this.collectionService.getCollection(
                ruleGroup.collection.id,
              )
            )?.mediaServerId,
          )
        : false;

      if (ruleGroup.useRules) {
        this.logger.log(`Executing rules for '${ruleGroup.name}'`);
        this.startTime = new Date();

        // reset media server cache if group uses a rule that requires it (collection rules for example)
        await this.rulesService.resetCacheIfGroupUsesRuleThatRequiresIt(
          ruleGroup,
        );

        // Prefetch watch history so per-item getWatchHistory calls during
        // evaluation are served from an in-memory snapshot instead of
        // individual HTTP requests. Scoped to this group's library, since that
        // is the only library it evaluates. Reused across rule groups within a
        // scheduler batch; rebuilt here when the reset above flushed it. Gated
        // on the server being able to answer watch history in bulk - Plex from
        // one central endpoint, Jellyfin from one sweep per user; Emby cannot
        // and keeps its per-item path. Abort-checked first so a cancellation
        // that lands just before evaluation doesn't kick off a long sweep.
        abortSignal.throwIfAborted();
        if (
          mediaServer.supportsFeature(MediaServerFeature.CENTRAL_WATCH_HISTORY)
        ) {
          await mediaServer.prefetchWatchHistory({
            libraryId: ruleGroup.libraryId,
            abortSignal,
          });
        }
        if (this.usesTracearr(ruleGroup)) {
          await this.tracearrApi.prefetchHistory();
        }

        // prepare
        this.workerData = [];
        this.resultData = [];
        this.statisticsData = [];
        this.transientFailureMediaIds = new Set<string>();
        this.mediaData = { page: 0, finished: false, data: [] };

        this.mediaDataType = ruleGroup.dataType || undefined;

        // Run-scoped dedupe for the Sonarr/Radarr identity lookups that stay
        // uncached at the API layer (#2897). Scoped to the evaluation loop only
        // and never handed to the collection/action phase below, so a deletion
        // can never read a pre-deletion entry from it.
        const arrLookupCache = new ArrLookupCache();

        // An excluded movie whose file changed is listed under a new id, in
        // the folder its exclusion recorded (#4255).
        // Global ones and the group's own: another group's library can list
        // the same file as another item.
        const movieExclusions =
          ruleGroup.dataType === 'movie'
            ? await this.rulesService.getExclusions(ruleGroup.id)
            : [];
        if (!movieExclusions) {
          throw new Error(
            `Could not read the exclusions of '${ruleGroup.name}'`,
          );
        }
        const excludedIds = new Set(
          movieExclusions.map((exclusion) => exclusion.mediaServerId),
        );
        const exclusionFolders = new Set(
          movieExclusions
            .filter(hasMovieIdentity)
            .map((exclusion) => folderOf(exclusion.path)),
        );
        const listedExcluded: MediaItem[] = [];

        // Run rules data chunks of 50
        while (!this.mediaData.finished) {
          abortSignal.throwIfAborted();
          await this.getMediaData(ruleGroup.libraryId, abortSignal);
          listedExcluded.push(
            ...this.mediaData.data.filter(
              (item) =>
                excludedIds.has(item.id) ||
                exclusionFolders.has(folderOf(item.path)),
            ),
          );

          const ruleResult = await comparator.executeRulesWithData(
            ruleGroup,
            this.mediaData.data,
            () => {
              this.progressManager.incrementProcessed(
                this.mediaData.data.length,
              );
            },
            abortSignal,
            arrLookupCache,
          );

          // executeRulesWithData throws on evaluation failure; a silently
          // skipped chunk would be removed from the collection as
          // "no longer matching" (#3307).
          this.statisticsData.push(...ruleResult.stats);
          this.resultData.push(...ruleResult.data);
          for (const id of ruleResult.transientFailureMediaIds) {
            this.transientFailureMediaIds.add(id);
          }
        }

        if (listedExcluded.length > 0) {
          this.heldMediaServerIds =
            await this.rulesService.relinkMovedExclusions(
              movieExclusions,
              listedExcluded,
            );
        }

        abortSignal.throwIfAborted();
        collectionSyncChanges = await this.handleCollection(
          await this.rulesService.getRuleGroupById(ruleGroup.id), // refetch to get latest changes
          abortSignal,
        );

        this.logger.log(`Execution of rules for '${ruleGroup.name}' done.`);
      }

      abortSignal.throwIfAborted();
      await this.syncManualMediaServerToCollectionDB(
        await this.rulesService.getRuleGroupById(ruleGroup.id), // refetch to get latest changes
        collectionSyncChanges,
        collectionLinkedBeforeRun,
        abortSignal,
      );
    } catch (error) {
      const executionBeingAborted =
        error instanceof DOMException && error.name === 'AbortError';

      if (!executionBeingAborted) {
        if (error instanceof RuleExecutionFailure) {
          failedPayload = error.payload;
          result = {
            status: 'failed',
            failedPayload: error.payload,
            ...(error.reason ? { reason: error.reason } : undefined),
          };
        } else {
          this.logger.error('Error running rules executor.');
          this.logger.debug(error);
          failedPayload = this.buildRuleHandlerFailedDto(ruleGroup);
          result = { status: 'failed', failedPayload };
        }
      } else {
        this.logger.log(`Execution of rule '${ruleGroup.name}' was aborted.`);
        result = { status: 'aborted' };
      }
    } finally {
      this.progressManager.reset();

      if (failedPayload) {
        this.eventEmitter.emit(
          MaintainerrEvent.RuleHandler_Failed,
          failedPayload,
        );
      }

      this.eventEmitter.emit(
        MaintainerrEvent.RuleHandler_Finished,
        new RuleHandlerFinishedEventDto(
          failedPayload
            ? `Finished execution of rule '${ruleGroup.name}' with errors.`
            : `Finished execution of rule '${ruleGroup.name}'`,
        ),
      );
    }

    await this.reportExecution(ruleGroup, result.status, membersBefore);

    return result;
  }

  private async getMemberIds(
    ruleGroup: RuleGroupDto,
  ): Promise<Set<string> | undefined> {
    return ruleGroup.collection?.id
      ? await this.collectionService.getCollectionMediaServerIds(
          ruleGroup.collection.id,
        )
      : undefined;
  }

  /**
   * Compares the members before and after instead of counting what the rule
   * changed, so items the media server sync added or dropped are included.
   */
  private async reportExecution(
    ruleGroup: RuleGroupDto,
    status: RuleGroupExecutedDto['status'],
    before: Set<string> | undefined,
  ): Promise<void> {
    const after = await this.getMemberIds(ruleGroup);
    const collection = ruleGroup.collection;

    this.eventEmitter.emit(
      MaintainerrEvent.RuleGroup_Executed,
      new RuleGroupExecutedDto(
        ruleGroup.name,
        status,
        ruleGroup.notifications?.map((notification) => notification.id) ?? [],
        collection?.manualCollection
          ? collection.manualCollectionName
          : collection?.title,
        collection?.arrAction,
        before &&
          after && {
            added: [...after].filter((id) => !before.has(id)).length,
            removed: [...before].filter((id) => !after.has(id)).length,
            total: after.size,
          },
      ),
    );
  }

  private async syncManualMediaServerToCollectionDB(
    rulegroup: RuleGroup,
    collectionSyncChanges: CollectionMembershipSyncChanges,
    collectionLinkedBeforeRun?: boolean,
    abortSignal?: AbortSignal,
  ) {
    if (rulegroup && rulegroup.collectionId) {
      const syncContext = await this.getCollectionForMediaServerSync(
        rulegroup,
        collectionLinkedBeforeRun,
      );
      const collection = syncContext.collection;

      if (collection) {
        if (syncContext.sharedManualCollection) {
          // The reconcile takes children in for every group linked to the
          // collection, any of which may use rules, so it always gets the
          // trash state.
          const children = await this.getCollectionChildrenForSync(
            collection,
            true,
            abortSignal,
          );

          if (children === undefined) {
            return;
          }
          abortSignal?.throwIfAborted();

          await this.collectionService.reconcileSharedManualCollectionState(
            collection,
            {
              addedMediaServerIds: collectionSyncChanges.addedMediaServerIds,
              removedMediaServerIds:
                collectionSyncChanges.removedMediaServerIds,
              serverChildren: children,
            },
          );

          this.logger.log(
            `Synced collection '${collection.manualCollectionName}' with media server`,
          );
          return;
        }

        const collectionMedia = await this.collectionService.getCollectionMedia(
          rulegroup.collectionId,
        );

        const children = await this.getCollectionChildrenForSync(
          collection,
          Boolean(rulegroup.useRules),
          abortSignal,
        );

        if (children === undefined) {
          return;
        }
        abortSignal?.throwIfAborted();

        // Whether an empty child list means "this collection is empty" or only
        // "the server answered with nothing this time". Asked as a capability
        // rather than by server type: the shared layer must not branch on which
        // server is configured, and a fourth one would otherwise silently
        // inherit Plex's answer.
        const emptyChildListIsTrustworthy = (
          await this.getMediaServer()
        ).supportsFeature(MediaServerFeature.TRUSTWORTHY_EMPTY_COLLECTION);

        // Handle manually added
        if (syncContext.skipManualChildImport) {
          this.logger.debug(
            `Skipping manual child import for newly linked automatic collection '${collection.title}' to avoid marking existing collection contents as manual.`,
          );
        } else if (children && children.length > 0) {
          // When two automatic rule groups share a title they end up linked
          // to the same media server collection. Items rule-owned by a
          // sibling collection must not be imported here as manual - that
          // would subject them to this rule's deleteAfterDays. If we cannot
          // determine sibling ownership (DB error), refuse to import: a
          // silent fallback to "no siblings" would re-introduce the
          // contamination this guard exists to prevent.
          let siblingRuleOwnedIds: Set<string> | undefined;
          try {
            siblingRuleOwnedIds =
              await this.collectionService.getSiblingRuleOwnedMediaServerIds(
                collection,
              );
          } catch (error) {
            this.logger.warn(
              `Could not determine sibling rule ownership for '${collection.title}'. Skipping manual child import to avoid cross-rule contamination.`,
            );
            this.logger.debug(error);
          }

          // Members a sibling collection holds under any membership type. The
          // rule-owned set above drives reconcile; this wider one guards
          // adoption, because a sibling's manual-only member is still theirs.
          // Unknown membership refuses the import for the same reason unknown
          // ownership does.
          let siblingMemberIds: Set<string> | undefined;
          try {
            siblingMemberIds =
              await this.collectionService.getSiblingMemberMediaServerIds(
                collection,
              );
          } catch (error) {
            this.logger.warn(
              `Could not determine sibling membership for '${collection.title}'. Skipping manual child import to avoid cross-rule contamination.`,
            );
            this.logger.debug(error);
          }

          if (
            siblingRuleOwnedIds !== undefined &&
            siblingMemberIds !== undefined
          ) {
            // Heal items a rule removed that the media server never dropped: an
            // active marker means the item is our orphan, not a user's manual
            // add, so remove it from the server rather than re-adopt it below.
            // Sibling-owned ids are excluded so a shared collection's items are
            // never removed out from under the rule group that still owns them.
            // Best-effort, like the sibling lookup above: a DB error here must
            // not fail an otherwise-successful rule run. On failure we skip the
            // manual adoption below (rather than adopt a possibly-unremoved
            // orphan as a permanent manual member) and retry next run.
            let orphanIds = new Set<string>();
            let reconciled = true;
            try {
              orphanIds =
                await this.collectionService.reconcileRuleRemovedOrphans(
                  collection,
                  children,
                  siblingRuleOwnedIds,
                  true, // a non-empty child read is a trustworthy snapshot
                );
            } catch (error) {
              reconciled = false;
              this.logger.warn(
                `Could not reconcile rule-removed orphans for '${collection.title}'; skipping manual import this run.`,
              );
              this.logger.debug(error);
            }

            // Fetch exclusions to avoid re-adding excluded items as manual
            const exclusions = await this.rulesService.getExclusions(
              rulegroup.id,
            );
            const collectionMediaIds = new Set(
              collectionMedia
                .map((item) => item?.mediaServerId)
                .filter((mediaServerId): mediaServerId is string =>
                  Boolean(mediaServerId),
                ),
            );
            const exclusionCascade = buildExclusionCascadeSets(exclusions);
            const missingManualChildren: CollectionMediaChange[] = [];
            const adoptedChildLabels: string[] = [];

            for (const child of children) {
              if (child && child.id) {
                const childId = child.id.toString();

                // Skip items that were just added/removed by rule execution.
                // The media server API may still return stale children after removal.
                if (
                  collectionSyncChanges.addedMediaServerIds.has(childId) ||
                  collectionSyncChanges.removedMediaServerIds.has(childId)
                ) {
                  continue;
                }

                // A media server collection can hold any item type (a user
                // can drop a movie into a seasons BoxSet, and Jellyfin's
                // recursive child fallback can surface episodes). Only adopt
                // children of the rule's own media type.
                if (
                  rulegroup.dataType &&
                  child.type &&
                  child.type !== rulegroup.dataType
                ) {
                  this.logger.debug(
                    `Not importing '${this.describeMediaItemForLog(child)}' from the media server collection for '${collection.title}' - it is a ${child.type} while the rule manages ${rulegroup.dataType} items.`,
                  );
                  continue;
                }

                // Skip items that are excluded
                if (
                  isMediaItemExcluded(exclusionCascade, child) ||
                  this.heldMediaServerIds.has(childId)
                ) {
                  continue;
                }

                if (siblingRuleOwnedIds.has(childId)) {
                  continue;
                }

                // A sibling's manual member is the sibling's, not ours. The
                // self-heal stopped removing these from the shared collection,
                // so without this they fall through and get adopted here -
                // becoming arrAction-eligible under OUR deleteAfterDays.
                if (siblingMemberIds.has(childId)) {
                  continue;
                }

                // A rule-removal orphan the media server retained: it is being
                // self-healed above, so never re-adopt it as a manual member.
                if (orphanIds.has(childId)) {
                  continue;
                }

                // A trashed child is left to the rule, which matches it or lets
                // it be adopted once its file is back: adopted now, it would
                // stay manual and the rule could never remove it. Skipped here
                // only, as the removal sweep below must still see it or a held
                // member would be dropped.
                if (rulegroup.useRules && child.trashed) {
                  continue;
                }

                if (!collectionMediaIds.has(childId)) {
                  collectionMediaIds.add(childId);
                  missingManualChildren.push({
                    mediaServerId: childId,
                    reason: {
                      type: 'media_added_manually',
                    },
                  });
                  adoptedChildLabels.push(
                    `'${this.describeMediaItemForLog(child)}' (${childId})`,
                  );
                }
              }
            }

            if (reconciled && missingManualChildren.length > 0) {
              // Name the adopted items: a member that appears with the
              // "manual" tag without the user having added it is otherwise
              // undiagnosable from the logs.
              const maxNamedChildren = 10;
              const overflowCount =
                adoptedChildLabels.length - maxNamedChildren;
              this.logger.log(
                `Importing ${missingManualChildren.length} item(s) present in the media server collection for '${collection.title}' but not owned by its rule as manual member(s): ${adoptedChildLabels
                  .slice(0, maxNamedChildren)
                  .join(
                    ', ',
                  )}${overflowCount > 0 ? ` and ${overflowCount} more` : ''}`,
              );
              await this.collectionService.syncMediaServerChildrenToCollection(
                collection,
                missingManualChildren,
                CollectionMediaManualMembershipSource.LOCAL,
              );
            }
          }
        } else {
          // Empty child snapshot: still reconcile so a propagated removal's
          // marker clears and the table stays bounded. Nothing is present, so
          // there is no self-heal or sibling concern; an empty read is only a
          // trustworthy "gone" signal for Plex, not Jellyfin/Emby.
          try {
            await this.collectionService.reconcileRuleRemovedOrphans(
              collection,
              children ?? [],
              new Set(),
              emptyChildListIsTrustworthy,
            );
          } catch (error) {
            this.logger.warn(
              `Could not reconcile rule-removed orphans for '${collection.title}'.`,
            );
            this.logger.debug(error);
          }
        }

        // Handle manually removed items from collections.
        // An empty child list only means "no members left" on a server whose
        // empty answer is trustworthy. Where it is not, acting on it would flag
        // every member as removed by hand during a brief post-modification sync
        // delay, so the sweep waits for a non-empty read.
        const shouldCheckRemovals =
          emptyChildListIsTrustworthy || (children && children.length > 0);

        if (
          collectionMedia &&
          collectionMedia.length > 0 &&
          shouldCheckRemovals
        ) {
          // Members the media server collection no longer lists.
          const droppedByMediaServer: CollectionMediaChange[] = [];

          for (const mediaItem of collectionMedia) {
            if (!mediaItem?.mediaServerId) {
              continue;
            }

            if (
              collectionSyncChanges.addedMediaServerIds.has(
                mediaItem.mediaServerId,
              ) ||
              collectionSyncChanges.removedMediaServerIds.has(
                mediaItem.mediaServerId,
              )
            ) {
              continue;
            }

            if (
              !children ||
              !children.find((e) => mediaItem.mediaServerId === e.id.toString())
            ) {
              droppedByMediaServer.push({
                mediaServerId: mediaItem.mediaServerId,
                reason: {
                  type: 'media_removed_manually',
                },
              });
            }
          }

          // One call for the whole set, so emptying a collection by hand costs
          // one media-server request and one notification, not N of each.
          if (droppedByMediaServer.length > 0) {
            await this.collectionService.removeFromCollection(
              collection.id,
              droppedByMediaServer,
              'manual',
            );
          }
        }

        this.logger.log(
          `Synced collection '${
            collection.manualCollection
              ? collection.manualCollectionName
              : collection.title
          }' with media server`,
        );
      }
    }
  }

  private async getCollectionForMediaServerSync(
    rulegroup: RuleGroup,
    collectionLinkedBeforeRun?: boolean,
  ): Promise<MediaServerSyncContext> {
    const collection = await this.collectionService.getCollection(
      rulegroup.collectionId,
    );

    if (!collection) {
      return {};
    }

    if (collection.manualCollection) {
      const relinkedCollection =
        await this.collectionService.relinkManualCollection(collection);

      if (!relinkedCollection.mediaServerId) {
        return {};
      }

      const isSharedMediaServerCollection =
        await this.collectionService.isMediaServerCollectionShared(
          relinkedCollection,
        );

      return isSharedMediaServerCollection
        ? {
            collection: relinkedCollection,
            sharedManualCollection: true,
          }
        : { collection: relinkedCollection };
    }

    // Prefer the link state captured BEFORE this run (handleCollection may have
    // linked a freshly created collection to a pre-existing server collection
    // in the meantime). A collection linked only during this run must skip the
    // manual child import so it does not absorb that server collection's
    // existing contents as manual members. Falls back to the collection's
    // current link state when the caller didn't capture the pre-run snapshot.
    const wasLinkedBeforeSync =
      collectionLinkedBeforeRun ?? Boolean(collection.mediaServerId);

    const linkedCollection =
      await this.collectionService.checkAutomaticMediaServerLink(collection);

    // Kept in Maintainerr only still holds a link when the server refused the
    // teardown above. The opt-in is what decides here, not the link: syncing
    // would import remote members and push removals back to a collection the
    // rule is no longer supposed to touch. The reconcile keeps retrying.
    if (linkedCollection.keepInMaintainerrOnly) {
      return {};
    }

    if (!linkedCollection.mediaServerId) {
      this.logger.debug(
        `Skipping media server sync for '${linkedCollection.title}' - no media server collection exists.`,
      );
      return {};
    }

    return {
      collection: linkedCollection,
      skipManualChildImport: !wasLinkedBeforeSync,
      skipManualChildImportReason: !wasLinkedBeforeSync
        ? 'newly-linked-automatic-collection'
        : undefined,
    };
  }

  private async getCollectionChildrenForSync(
    collection: Collection,
    trashState: boolean,
    abortSignal?: AbortSignal,
  ): Promise<MediaItem[] | undefined> {
    try {
      const mediaServer = await this.getMediaServer();
      // Every run passes its stop, which the read stops with. The trash state
      // costs Plex an episode read per show or season it marks, so only an
      // import that holds trashed children back asks for it.
      return await (abortSignal
        ? mediaServer.getCollectionChildren(collection.mediaServerId, {
            abortSignal,
            trashState,
          })
        : mediaServer.getCollectionChildren(collection.mediaServerId));
    } catch (error) {
      // A stopped run, not a collection that could not be enumerated.
      abortSignal?.throwIfAborted();
      this.logger.warn(
        `Skipping media server child sync for collection '${collection.title}' because the linked media server collection could not be enumerated.`,
      );
      this.logger.debug(error);

      if (!collection.manualCollection) {
        const linkedCollection =
          await this.collectionService.checkAutomaticMediaServerLink(
            collection,
          );

        if (!linkedCollection.mediaServerId) {
          this.logger.warn(
            `Cleared stale media server link for collection '${linkedCollection.title}' after child sync failed.`,
          );
        }
      }

      return undefined;
    }
  }

  private describeMediaItemForLog(item: MediaItem): string {
    if (item.type === 'season' && item.parentTitle) {
      return `${item.parentTitle} - ${item.title}`;
    }
    if (item.type === 'episode' && item.grandparentTitle) {
      return `${item.grandparentTitle} - ${item.title}`;
    }
    return item.title || item.id;
  }

  private async handleCollection(
    rulegroup: RuleGroup,
    abortSignal?: AbortSignal,
  ): Promise<CollectionMembershipSyncChanges> {
    try {
      let collection = await this.collectionService.getCollection(
        rulegroup?.collectionId,
      );

      const exclusions = await this.rulesService.getExclusions(rulegroup?.id);
      const exclusionCascade = buildExclusionCascadeSets(exclusions);

      const statsByMediaServerId = new Map<string, IComparisonStatistics>();
      for (const stat of this.statisticsData ?? []) {
        const mediaServerId = stat.mediaServerId;
        if (!statsByMediaServerId.has(mediaServerId)) {
          statsByMediaServerId.set(mediaServerId, stat);
        }
      }

      // Filter exclusions out of results. Cascade is keyed off the show/season
      // exclusion's own mediaServerId (via type), so a single-episode exclusion
      // only skips that episode - not its siblings (issue #2858).
      const desiredMediaServerIds = new Set<string>();

      for (const item of this.resultData ?? []) {
        if (!isMediaItemExcluded(exclusionCascade, item)) {
          desiredMediaServerIds.add(item.id);
        }
      }

      if (collection) {
        const collMediaData = await this.collectionService.getCollectionMedia(
          collection.id,
        );

        // check media server collection link - ensure Plex collection exists if we have media
        if (collMediaData.length > 0) {
          if (collection.mediaServerId) {
            // If we have a mediaServerId, verify it still exists
            collection =
              await this.collectionService.checkAutomaticMediaServerLink(
                collection,
              );
          }
          // if collection doesn't exist in media server but should.. resync current data.
          // Kept in Maintainerr only never should.
          //
          // The member list is deliberately empty: addToCollection reads the
          // collection's current members from the database and syncs those to the
          // freshly created server collection itself. Passing them in only ran every
          // existing row back through the membership update, re-marking each one and
          // writing an "Added" log record per item per run - and it passed
          // `collection.manualCollection`, a property of the COLLECTION, as the
          // per-MEMBERSHIP "added by hand" flag. On a manual collection that stamped
          // every rule-owned row as a manual member, which no rule can then remove
          // while it still ages into deleteAfterDays.
          if (!collection.mediaServerId && !collection.keepInMaintainerrOnly) {
            collection = await this.collectionService.addToCollection(
              collection.id,
              [],
            );
            if (collection) {
              collection =
                await this.collectionService.saveCollection(collection);
            }
          }
        }

        const matchedMediaServerIds = new Set(desiredMediaServerIds);
        // Ensure manually added media always remains included
        for (const mediaItem of collMediaData) {
          if (hasCollectionMediaManualMembership(mediaItem)) {
            desiredMediaServerIds.add(mediaItem.mediaServerId);
          }
        }

        const currentMediaServerIds = new Set<string>(
          collMediaData.map((e) => {
            return e.mediaServerId;
          }),
        );
        const ruleOwnedCurrentMediaServerIds = new Set<string>(
          collMediaData
            .filter((mediaItem) => hasCollectionMediaRuleMembership(mediaItem))
            .map((mediaItem) => mediaItem.mediaServerId),
        );
        const flaggedCurrentMediaServerIds = new Set<string>(
          collMediaData
            .filter((mediaItem) => mediaItem.ruleEvaluationFailed)
            .map((mediaItem) => mediaItem.mediaServerId),
        );

        // Suppress re-adds for items the collection handler just processed.
        // Conditions like "watched" / "lastViewedAt before N days" stay true
        // after the handler action, so without this guard the user gets a
        // `Media Removed` event immediately followed by `Media Added` for
        // the same title - confusing and noisy via email/Discord.
        //
        // The marks are consumed here: this pass blocks the immediate echo,
        // and any subsequent pass treats the items normally. If the rule
        // still legitimately matches on a later pass (e.g. an unmonitored
        // file becomes watched again months later), the item gets re-added
        // and the user sees the expected notification cycle.
        let suppressedReAddCount = 0;
        const mediaToAdd: string[] = [];
        for (const mediaServerId of desiredMediaServerIds) {
          if (currentMediaServerIds.has(mediaServerId)) continue;
          // A member it holds follows its rule as before: dropped, it could be
          // adopted by another rule group sharing the collection.
          if (this.heldMediaServerIds.has(mediaServerId)) continue;
          if (
            this.recentlyHandledMedia.wasRecentlyHandled(
              collection.id,
              mediaServerId,
            )
          ) {
            suppressedReAddCount++;
            continue;
          }
          mediaToAdd.push(mediaServerId);
        }
        this.recentlyHandledMedia.clearForCollection(collection.id);
        if (suppressedReAddCount > 0) {
          this.logger.log(
            `Suppressed re-add of ${suppressedReAddCount} media item${
              suppressedReAddCount === 1 ? '' : 's'
            } in '${
              collection.manualCollection
                ? collection.manualCollectionName
                : collection.title
            }' that the collection handler just processed.`,
          );
        }

        const dataToAdd: CollectionMediaChange[] = this.prepareDataAmendment(
          mediaToAdd.map((el) => {
            return {
              mediaServerId: el,
              reason: {
                type: 'media_added_by_rule',
                data: statsByMediaServerId.get(el),
              },
            } satisfies CollectionMediaChange;
          }),
        );

        const mediaToRemove: string[] = [];
        const preservedTransientRemovalMediaServerIds: string[] = [];
        // A held member its rule still wants stays the rule's, flagged so the
        // handler skips it until the hold resolves (#4255).
        const heldMemberMediaServerIds: string[] = [];
        for (const mediaServerId of currentMediaServerIds) {
          if (desiredMediaServerIds.has(mediaServerId)) {
            if (
              this.heldMediaServerIds.has(mediaServerId) &&
              ruleOwnedCurrentMediaServerIds.has(mediaServerId)
            ) {
              heldMemberMediaServerIds.push(mediaServerId);
            }
            continue;
          }
          if (
            ruleOwnedCurrentMediaServerIds.has(mediaServerId) &&
            this.transientFailureMediaIds.has(mediaServerId)
          ) {
            preservedTransientRemovalMediaServerIds.push(mediaServerId);
            continue;
          }
          mediaToRemove.push(mediaServerId);
        }

        // An automatic group's rule keeps these in the shared collection: this
        // rule claims them, or gives them up, on their row alone.
        for (const member of collMediaData.filter(isCollectionMediaAutomatic)) {
          const id = member.mediaServerId;
          if (this.heldMediaServerIds.has(id)) continue;
          const includedByRule = matchedMediaServerIds.has(id);
          if (includedByRule || !this.transientFailureMediaIds.has(id)) {
            await this.collectionService
              .updateCollectionMediaMembership(member, { includedByRule })
              .catch((error) => {
                this.logger.warn('Failed to update a shared collection member');
                this.logger.debug(error);
              });
          } else if (ruleOwnedCurrentMediaServerIds.has(id)) {
            preservedTransientRemovalMediaServerIds.push(id);
          }
        }

        const preservedTransientRemovalMediaServerIdSet = new Set([
          ...preservedTransientRemovalMediaServerIds,
          ...heldMemberMediaServerIds,
        ]);
        // A flag clears once the rule wants the member again: cleared before a
        // removal that then fails, it would leave an unwanted member due.
        const clearedTransientFailureMediaServerIds = [
          ...flaggedCurrentMediaServerIds,
        ].filter(
          (mediaServerId) =>
            desiredMediaServerIds.has(mediaServerId) &&
            !preservedTransientRemovalMediaServerIdSet.has(mediaServerId),
        );

        // The removals too: one the media server refuses stays a member, which
        // the handler would act on though no rule wants it.
        await this.collectionService.setCollectionMediaRuleEvaluationFailed(
          collection.id,
          [...preservedTransientRemovalMediaServerIdSet, ...mediaToRemove],
          true,
        );
        await this.collectionService.setCollectionMediaRuleEvaluationFailed(
          collection.id,
          clearedTransientFailureMediaServerIds,
          false,
        );

        if (preservedTransientRemovalMediaServerIds.length > 0) {
          this.logger.debug(
            `Skipped rule-driven removal for ${preservedTransientRemovalMediaServerIds.length} media item${
              preservedTransientRemovalMediaServerIds.length === 1 ? '' : 's'
            } in '${
              collection.manualCollection
                ? collection.manualCollectionName
                : collection.title
            }' because rule data was transiently unavailable this run; will retry next pass.`,
          );
        }

        const dataToRemove: CollectionMediaChange[] = this.prepareDataAmendment(
          mediaToRemove.map((el) => {
            return {
              mediaServerId: el,
              reason: {
                type: 'media_removed_by_rule',
                data: statsByMediaServerId.get(el),
              },
            } satisfies CollectionMediaChange;
          }),
        );

        if (dataToRemove.length > 0) {
          this.logger.log(
            `Removing ${dataToRemove.length} media items from '${
              collection.manualCollection
                ? collection.manualCollectionName
                : collection.title
            }'.`,
          );
        }

        if (dataToAdd.length > 0) {
          this.logger.log(
            `Adding ${dataToAdd.length} media items to '${
              collection.manualCollection
                ? collection.manualCollectionName
                : collection.title
            }'.`,
          );
        }

        collection =
          await this.collectionService.relinkManualCollection(collection);

        abortSignal?.throwIfAborted();
        if (dataToAdd.length > 0) {
          collection =
            collMediaData.length > 0
              ? await this.collectionService.addToCollectionWithResolvedLink(
                  collection,
                  dataToAdd,
                )
              : await this.collectionService.addToCollection(
                  collection.id,
                  dataToAdd,
                );
        }

        abortSignal?.throwIfAborted();
        if (collection && dataToRemove.length > 0) {
          collection =
            collMediaData.length > 0
              ? await this.collectionService.removeFromCollectionWithResolvedLink(
                  collection,
                  dataToRemove,
                  'rule',
                )
              : await this.collectionService.removeFromCollection(
                  collection.id,
                  dataToRemove,
                  'rule',
                );
        }

        if (!collection) {
          throw new Error(
            `Collection update failed for rule group ${rulegroup?.id} (collectionId: ${rulegroup?.collectionId})`,
          );
        }

        // Determine which items were actually added/removed by comparing DB state
        const updatedMedia =
          (await this.collectionService.getCollectionMedia(collection?.id)) ??
          [];
        const updatedMediaServerIds = new Set(
          updatedMedia.map((e) => e.mediaServerId),
        );

        // Cached provider ids per item, so *arr tag resolution has a tmdb/tvdb
        // fallback even when the media-server item omits them.
        const providerIdsByMediaServerId = new Map<
          string,
          { tmdbId?: number | null; tvdbId?: number | null }
        >();
        for (const m of updatedMedia) {
          providerIdsByMediaServerId.set(m.mediaServerId, {
            tmdbId: m.tmdbId,
            tvdbId: m.tvdbId,
          });
        }
        const toArrTagItem = (m: CollectionMediaChange) => ({
          mediaServerId: m.mediaServerId,
          ...providerIdsByMediaServerId.get(m.mediaServerId),
        });

        const addedToCollection = dataToAdd.filter(
          (m) =>
            updatedMediaServerIds.has(m.mediaServerId) &&
            !currentMediaServerIds.has(m.mediaServerId),
        );
        const removedFromCollection = dataToRemove.filter(
          (m) =>
            !updatedMediaServerIds.has(m.mediaServerId) &&
            currentMediaServerIds.has(m.mediaServerId),
        );

        if (removedFromCollection.length > 0) {
          this.eventEmitter.emit(
            MaintainerrEvent.CollectionMedia_Removed,
            new CollectionMediaRemovedDto(
              removedFromCollection,
              collection.title,
              {
                type: 'rulegroup',
                value: rulegroup.id,
              },
              collection.id,
              collection.deleteAfterDays,
            ),
          );
        }

        if (addedToCollection.length > 0) {
          this.eventEmitter.emit(
            MaintainerrEvent.CollectionMedia_Added,
            new CollectionMediaAddedDto(
              addedToCollection,
              collection.title,
              { type: 'rulegroup', value: rulegroup.id },
              collection.id,
              collection.deleteAfterDays,
            ),
          );
        }

        // Tag what this run added; the removals were untagged where their rows
        // went (removeFromCollectionInternal). Best-effort: never throws or
        // alters membership, so a tagging failure can't affect the run.
        await this.servarrTagService.syncMembershipTags(
          collection,
          addedToCollection.map(toArrTagItem),
          [],
        );

        // add the run duration to the collection
        await this.AddCollectionRunDuration(collection);

        return {
          addedMediaServerIds: new Set(
            addedToCollection.map((item) => item.mediaServerId),
          ),
          removedMediaServerIds: new Set(
            removedFromCollection.map((item) => item.mediaServerId),
          ),
        };
      } else {
        this.logger.log(
          `collection not found with id ${rulegroup?.collectionId}`,
        );

        throw new RuleExecutionFailure(
          this.buildRuleHandlerFailedDto(rulegroup),
        );
      }
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') {
        throw error;
      }

      if (error instanceof RuleExecutionFailure) {
        throw error;
      }

      this.logger.warn('Exception occurred while handling rule');
      this.logger.debug(error);

      throw new RuleExecutionFailure(this.buildRuleHandlerFailedDto(rulegroup));
    }
  }

  private async getAllActiveRuleGroups(): Promise<RuleGroupDto[]> {
    return await this.rulesService.getRuleGroups(true);
  }

  private prepareDataAmendment(
    arr: CollectionMediaChange[],
  ): CollectionMediaChange[] {
    const uniqueArr: CollectionMediaChange[] = [];
    arr.filter(
      (item) =>
        !uniqueArr.find((el) => el.mediaServerId === item.mediaServerId) &&
        uniqueArr.push(item),
    );
    return uniqueArr;
  }

  private async AddCollectionRunDuration(collection: Collection) {
    // add the run duration to the collection
    collection.lastDurationInSeconds = Math.floor(
      (new Date().getTime() - this.startTime.getTime()) / 1000,
    );

    await this.collectionService.saveCollection(collection);
  }

  private async getMediaData(
    libraryId: string,
    abortSignal: AbortSignal,
  ): Promise<void> {
    const size = 50;
    const mediaServer = await this.getMediaServer();
    const response = await mediaServer.getLibraryContents(
      libraryId,
      {
        offset: +this.mediaData.page * size,
        limit: size,
        type: this.mediaDataType,
      },
      // The comparator holds a show or season wholly in the trash.
      { abortSignal, trashState: true },
    );

    if (response) {
      this.mediaData.data = response.items ? response.items : [];

      if ((+this.mediaData.page + 1) * size >= response.totalSize) {
        this.mediaData.finished = true;
      }
    } else {
      this.mediaData.finished = true;
    }
    this.mediaData.page++;
  }
}
