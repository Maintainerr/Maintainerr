import {
  MaintainerrEvent,
  MediaItem,
  MetadataProviderPreference,
} from '@maintainerr/contracts';
import { Inject, Injectable } from '@nestjs/common';
import { OnEvent } from '@nestjs/event-emitter';
import { MediaServerFactory } from '../api/media-server/media-server.factory';
import { MaintainerrLogger } from '../logging/logs.service';
import { SettingsDataService } from '../settings/settings-data.service';
import {
  ArrLibrary,
  MetadataLookupPolicy,
  metadataLookupPoliciesByService,
} from './interfaces/metadata-lookup-policy.interface';
import {
  IMetadataProvider,
  MetadataProviders,
} from './interfaces/metadata-provider.interface';
import {
  FranchiseDetails,
  MetadataDetails,
  PersonDetails,
  ProviderIds,
  ResolvedMediaIds,
  TvHierarchyRef,
} from './interfaces/metadata.types';
import { MetadataLookupCandidate } from './metadata-lookup.util';

const ARR_ID_KEYS = ['tmdb', 'tvdb', 'imdb'] as const;

/** Each id `ids` carries, paired with the *arr library field that holds it. */
const arrIdPairs = (ids: Partial<ProviderIds>) =>
  ARR_ID_KEYS.filter((key) => ids[key]).map(
    (key) => [`${key}Id` as const, ids[key]] as const,
  );

/** A provider's year that disagreed with the media server's, kept for agreement checks. */
interface ProviderYearDisagreement {
  providerName: string;
  year: number;
  details: MetadataDetails;
}

@Injectable()
export class MetadataService {
  private preference: MetadataProviderPreference =
    MetadataProviderPreference.TMDB_PRIMARY;

  constructor(
    @Inject(MetadataProviders)
    private readonly providers: IMetadataProvider[],
    private readonly mediaServerFactory: MediaServerFactory,
    private readonly settings: SettingsDataService,
    private readonly logger: MaintainerrLogger,
  ) {
    logger.setContext(MetadataService.name);
  }

  onApplicationBootstrap() {
    this.preference =
      this.settings.metadata_provider_preference ??
      MetadataProviderPreference.TMDB_PRIMARY;
  }

  @OnEvent(MaintainerrEvent.Settings_Updated)
  handleSettingsUpdate(payload: {
    oldSettings: { metadata_provider_preference?: MetadataProviderPreference };
    settings: { metadata_provider_preference?: MetadataProviderPreference };
  }) {
    // Only a save that changed it: any other carries the value it read, which
    // a save in between may have changed.
    const preference = payload.settings.metadata_provider_preference;
    if (
      preference &&
      preference !== payload.oldSettings?.metadata_provider_preference
    ) {
      this.preference = preference;
    }
  }

  private static readonly preferenceToProviderName: Record<
    MetadataProviderPreference,
    string
  > = {
    [MetadataProviderPreference.TMDB_PRIMARY]: 'TMDB',
    [MetadataProviderPreference.TVDB_PRIMARY]: 'TVDB',
  };

  /**
   * The primary preference first, then the rest. With `ids`, a provider that is
   * the authority for the item (a Sportarr league) moves ahead of the primary
   * one, so the general providers only answer for it when it has nothing.
   */
  private getOrderedProviders(ids?: ProviderIds): IMetadataProvider[] {
    const primaryName =
      MetadataService.preferenceToProviderName[this.preference];
    const preferred = this.providers.find(
      (provider) => provider.name === primaryName,
    );

    const ordered = [
      ...(preferred ? [preferred] : []),
      ...this.providers.filter((provider) => provider !== preferred),
    ].filter((provider) => provider.isAvailable());
    if (!ids) {
      return ordered;
    }

    return [
      ...ordered.filter((provider) => provider.isAuthorityFor(ids)),
      ...ordered.filter((provider) => !provider.isAuthorityFor(ids)),
    ];
  }

  public getOrderedProviderKeys(): string[] {
    return this.getOrderedProviders().map((provider) => provider.idKey);
  }

  private getLookupPolicyForService(service: string): MetadataLookupPolicy {
    return metadataLookupPoliciesByService[service.toLowerCase()] ?? {};
  }

  /**
   * Validates policy provider keys against all registered providers (not just
   * available ones). An unavailable provider key like 'tvdb' is still valid -
   * it just means the provider isn't configured right now. The "unsupported"
   * warning only fires for completely unknown keys (e.g. a typo).
   */
  private resolveLookupPolicyProviderKeys(
    lookupPolicy: MetadataLookupPolicy = {},
  ): {
    providerKeys: string[];
    hasExplicitRestriction: boolean;
  } {
    const hasExplicitRestriction = Array.isArray(lookupPolicy.providerKeys);

    if (!hasExplicitRestriction) {
      return {
        providerKeys: this.getOrderedProviderKeys(),
        hasExplicitRestriction: false,
      };
    }

    const registeredProviderKeys = new Set(
      this.providers.map((provider) => provider.idKey),
    );

    const providerKeys = lookupPolicy.providerKeys.filter((providerKey) =>
      registeredProviderKeys.has(providerKey),
    );

    if (lookupPolicy.providerKeys.length > 0 && providerKeys.length === 0) {
      this.logger.warn(
        `Metadata lookup policy references only unsupported providers: ${lookupPolicy.providerKeys.join(', ')}`,
      );
    }

    return {
      providerKeys,
      hasExplicitRestriction,
    };
  }

  private buildLookupCandidates(
    ids: Partial<ProviderIds>,
    candidateKeys: string[],
    allowedProviderKeys?: Set<string>,
  ): MetadataLookupCandidate[] {
    const seen = new Set<string>();
    const lookupCandidates: MetadataLookupCandidate[] = [];

    for (const providerKey of candidateKeys) {
      if (seen.has(providerKey)) {
        continue;
      }

      seen.add(providerKey);

      if (allowedProviderKeys && !allowedProviderKeys.has(providerKey)) {
        continue;
      }

      const id = ids[providerKey];
      if (typeof id !== 'number' || !Number.isFinite(id)) {
        continue;
      }

      lookupCandidates.push({
        providerKey,
        id,
      });
    }

    return lookupCandidates;
  }

  private buildLookupCandidatesWithPolicy(
    ids: Partial<ProviderIds>,
    lookupPolicy: MetadataLookupPolicy = {},
  ): MetadataLookupCandidate[] {
    const { providerKeys, hasExplicitRestriction } =
      this.resolveLookupPolicyProviderKeys(lookupPolicy);
    const allowedProviderKeys = hasExplicitRestriction
      ? new Set(providerKeys)
      : undefined;

    return this.buildLookupCandidates(
      ids,
      [...providerKeys, ...Object.keys(ids)],
      allowedProviderKeys,
    );
  }

  public async resolveLookupCandidates(
    mediaServerId: string,
    lookupPolicy: MetadataLookupPolicy,
    fallbackIds: Partial<ProviderIds> = {},
  ): Promise<MetadataLookupCandidate[]> {
    const item = await this.readResolutionItem(mediaServerId);
    const resolvedIds = item
      ? await this.resolveIdsFromMediaItemWithLookupPolicy(item, lookupPolicy)
      : undefined;

    return this.buildLookupCandidatesWithPolicy(
      {
        ...(resolvedIds || !item
          ? fallbackIds
          : this.withoutContradictedIds(item, fallbackIds)),
        ...resolvedIds,
      },
      lookupPolicy,
    );
  }

  /** The item an id lookup starts from: an episode's or season's show. */
  private async readResolutionItem(
    mediaServerId: string,
  ): Promise<MediaItem | undefined> {
    try {
      const mediaServer = await this.mediaServerFactory.getService();
      const mediaItem = await mediaServer.getMetadata(mediaServerId);

      if (!mediaItem) {
        this.logger.warn(
          `Failed to fetch metadata for media server item: ${mediaServerId}`,
        );
        return undefined;
      }

      return await this.getHierarchyResolutionItem(mediaItem, mediaServerId);
    } catch (error) {
      this.logger.warn(`Failed to resolve IDs for ${mediaServerId}`);
      this.logger.debug(error);
      return undefined;
    }
  }

  /**
   * A member's cached ids are from when it joined its collection. An item
   * matched to another title since names another id, and then a failed lookup
   * may only use the cached ids it repeats. A season or episode read without
   * its show cannot speak for the show's ids.
   */
  private withoutContradictedIds(
    item: MediaItem,
    cachedIds: Partial<ProviderIds>,
  ): Partial<ProviderIds> {
    if (item.type !== 'movie' && item.type !== 'show') {
      return cachedIds;
    }

    const ownIds = this.extractDirectIds(item);
    const named = Object.entries(cachedIds).filter(
      ([key, id]) => id != null && ownIds[key] !== undefined,
    );
    return named.every(([key, id]) => ownIds[key] === id)
      ? cachedIds
      : Object.fromEntries(named.filter(([key, id]) => ownIds[key] === id));
  }

  public async resolveLookupCandidatesFromMediaItem(
    item: MediaItem,
    lookupPolicy: MetadataLookupPolicy,
    fallbackIds: Partial<ProviderIds> = {},
  ): Promise<MetadataLookupCandidate[]> {
    const resolvedIds = await this.resolveIdsFromMediaItemWithLookupPolicy(
      item,
      lookupPolicy,
    );

    return this.buildLookupCandidatesWithPolicy(
      {
        ...fallbackIds,
        ...resolvedIds,
      },
      lookupPolicy,
    );
  }

  public async resolveLookupCandidatesForService(
    mediaServerId: string,
    service: string,
    fallbackIds: Partial<ProviderIds> = {},
    arrLibrary?: ArrLibrary,
  ): Promise<MetadataLookupCandidate[]> {
    return this.resolveLookupCandidates(
      mediaServerId,
      {
        ...this.getLookupPolicyForService(service),
        arr: arrLibrary && { library: arrLibrary, cachedIds: fallbackIds },
      },
      fallbackIds,
    );
  }

  /**
   * Whether the item carries any external id a lookup could start from.
   *
   * Purely local - it reads what the media server already sent and makes no
   * request - so a `false` here can never be an outage. Resolution answering
   * `undefined` otherwise means two different things: "nothing to look up" and
   * "the lookup failed", and only the second should pause rule evaluation.
   *
   * Note this is broader than "TMDB or TVDB can extract an id": an item with
   * only an imdb id has neither, but is still resolvable online by
   * cross-referencing, so it must not count as unresolvable.
   */
  public hasExternalIds(item: MediaItem): boolean {
    const ids = this.extractDirectIds(item);

    return Object.entries(ids).some(([key, value]) => key !== 'type' && value);
  }

  public async resolveLookupCandidatesFromMediaItemForService(
    item: MediaItem,
    service: string,
    fallbackIds: Partial<ProviderIds> = {},
    arrLibrary?: ArrLibrary,
  ): Promise<MetadataLookupCandidate[]> {
    return this.resolveLookupCandidatesFromMediaItem(
      item,
      {
        ...this.getLookupPolicyForService(service),
        arr: arrLibrary && { library: arrLibrary, cachedIds: fallbackIds },
      },
      fallbackIds,
    );
  }

  private async withProviderFallback<T>(
    ids: ProviderIds,
    callback: (
      provider: IMetadataProvider,
      id: number,
    ) => Promise<T | undefined>,
  ): Promise<T | undefined> {
    return (await this.withProviderFallbackDetailed(ids, callback))?.result;
  }

  private async withProviderFallbackDetailed<T>(
    ids: ProviderIds,
    callback: (
      provider: IMetadataProvider,
      id: number,
    ) => Promise<T | undefined>,
  ): Promise<{ result: T; provider: string; id: number } | undefined> {
    for (const provider of this.getOrderedProviders(ids)) {
      const id = provider.extractId(ids);
      if (id === undefined) {
        continue;
      }

      const result = await callback(provider, id);
      if (result !== undefined) {
        return { result, provider: provider.name, id };
      }
    }

    return undefined;
  }

  private normalizeRequiredProviderKeys(
    requiredProviderKeys?: string | string[],
  ): string[] {
    if (!requiredProviderKeys) {
      return [];
    }

    return Array.isArray(requiredProviderKeys)
      ? requiredProviderKeys
      : [requiredProviderKeys];
  }

  private async resolveIdsFromHierarchyMediaItemInternal(
    item: MediaItem,
    providerKeys: string[] = [],
    providerMatchMode: 'all' | 'any' = 'all',
    sourceMediaServerId?: string,
    arr?: MetadataLookupPolicy['arr'],
  ): Promise<ResolvedMediaIds | undefined> {
    try {
      const resolutionItem = await this.getHierarchyResolutionItem(
        item,
        sourceMediaServerId,
      );

      if (!resolutionItem) {
        return undefined;
      }

      return this.resolveIdsFromMediaItemInternal(
        resolutionItem,
        providerKeys,
        providerMatchMode,
        arr,
      );
    } catch (error) {
      this.logger.warn('Failed to resolve IDs from hierarchy media item');
      this.logger.debug(error);
      return undefined;
    }
  }

  private async resolveIdsFromMediaItemInternal(
    item: MediaItem,
    providerKeys: string[] = [],
    providerMatchMode: 'all' | 'any' = 'all',
    arr?: MetadataLookupPolicy['arr'],
  ): Promise<ResolvedMediaIds | undefined> {
    try {
      const ids = this.extractDirectIds(item);
      const hasAvailableDirectIds = this.getOrderedProviders().some(
        (provider) => provider.extractId(ids) !== undefined,
      );
      let metadataDetails: MetadataDetails | null | undefined;

      if (hasAvailableDirectIds) {
        metadataDetails = await this.validateDirectIds(item, ids);

        if (!metadataDetails) {
          // null is a year rejection, which the *arr must not overrule.
          return metadataDetails === null
            ? undefined
            : await this.resolveIdsFromArrLibrary(item, arr);
        }

        if (metadataDetails.externalIds) {
          this.fillMissingIds(ids, metadataDetails.externalIds);
        }
      }

      if (providerKeys.length === 0) {
        if (hasAvailableDirectIds) {
          return ids;
        }
      } else if (this.hasRequiredIds(ids, providerKeys, providerMatchMode)) {
        return ids;
      }

      await this.resolveAllIds(
        ids,
        providerKeys,
        metadataDetails,
        providerMatchMode,
      );

      // A provider that answered, even without the key the policy needs,
      // rules the *arr library out.
      return this.hasRequiredIds(ids, providerKeys, providerMatchMode)
        ? ids
        : this.getOrderedProviders().some(
              (provider) => provider.extractId(ids) !== undefined,
            )
          ? undefined
          : await this.resolveIdsFromArrLibrary(item, arr);
    } catch (error) {
      this.logger.warn('Failed to resolve IDs from media item');
      this.logger.debug(error);
      return undefined;
    }
  }

  /**
   * The *arr entry for an item no provider could look up (#3787). It must share
   * one of the item's ids, contradict none of them or the cached ones, be the
   * only such entry, and have a year within the provider tolerance.
   */
  private async resolveIdsFromArrLibrary(
    item: MediaItem,
    arr?: MetadataLookupPolicy['arr'],
  ): Promise<ResolvedMediaIds | undefined> {
    const own = arrIdPairs(this.extractDirectIds(item));
    const itemYear = this.readItemYear(item);
    if (!arr || own.length === 0 || itemYear === undefined) {
      return undefined;
    }

    const known = [...own, ...arrIdPairs(arr.cachedIds)];
    const matches = (await arr.library())?.filter(
      (entry) =>
        own.some(([field, id]) => entry[field] === id) &&
        known.every(([field, id]) => !entry[field] || entry[field] === id),
    );
    if (matches?.length !== 1) {
      if (matches) {
        this.logger.debug(
          `${matches.length} *arr library entries match the ids of "${item.title}"; exactly one is needed.`,
        );
      }
      return undefined;
    }

    const [entry] = matches;
    if (!entry.year || Math.abs(itemYear - entry.year) > 1) {
      this.logger.debug(
        `Rejected the *arr entry for "${item.title}" (${itemYear}): the *arr has ${entry.year || 'no year'}.`,
      );
      return undefined;
    }

    this.logger.debug(
      `Resolved "${item.title}" from the *arr library, as no metadata provider could.`,
    );
    const resolved: ResolvedMediaIds = { type: this.mediaTypeFromItem(item) };
    this.fillMissingIds(resolved, { tmdb: entry.tmdbId, tvdb: entry.tvdbId });
    return resolved;
  }

  private async getHierarchyResolutionItem(
    item: MediaItem,
    sourceMediaServerId?: string,
  ): Promise<MediaItem | undefined> {
    // Only episodes/seasons resolve their ids from a parent (up to the show).
    // A movie's (or show's) own provider ids live on the item itself, and on
    // Emby/Jellyfin a movie's parentId points at an id-less library/container
    // folder - walking up there discards the real ids and the lookup fails
    // (#3065). Switch on item.type, never on parentId presence.
    if (item.type !== 'season' && item.type !== 'episode') {
      return item;
    }

    const hierarchyTargetId =
      item.type === 'episode' ? item.grandparentId : item.parentId;

    if (!hierarchyTargetId) {
      return item;
    }

    const mediaServer = await this.mediaServerFactory.getService();
    const hierarchyItem = await mediaServer.getMetadata(hierarchyTargetId);

    if (!hierarchyItem) {
      const itemLabel = sourceMediaServerId ?? item.id;
      this.logger.warn(
        `Failed to fetch hierarchy metadata for media server item ${itemLabel} via parent item ${hierarchyTargetId}`,
      );
      return undefined;
    }

    return hierarchyItem;
  }

  async resolveIds(
    mediaServerId: string,
    requiredProviderKeys?: string | string[],
  ): Promise<ResolvedMediaIds | undefined> {
    const normalizedKeys =
      this.normalizeRequiredProviderKeys(requiredProviderKeys);
    const lookupPolicy: MetadataLookupPolicy =
      normalizedKeys.length > 0
        ? { providerKeys: normalizedKeys, providerMatchMode: 'all' }
        : {};

    return this.resolveIdsWithLookupPolicy(mediaServerId, lookupPolicy);
  }

  async resolveIdsForService(
    mediaServerId: string,
    service: string,
  ): Promise<ResolvedMediaIds | undefined> {
    return this.resolveIdsWithLookupPolicy(
      mediaServerId,
      this.getLookupPolicyForService(service),
    );
  }

  public async resolveIdsWithLookupPolicy(
    mediaServerId: string,
    lookupPolicy: MetadataLookupPolicy,
  ): Promise<ResolvedMediaIds | undefined> {
    const { providerKeys, hasExplicitRestriction } =
      this.resolveLookupPolicyProviderKeys(lookupPolicy);

    if (hasExplicitRestriction && providerKeys.length === 0) {
      return undefined;
    }

    const item = await this.readResolutionItem(mediaServerId);
    return item
      ? this.resolveIdsFromMediaItemWithLookupPolicy(item, lookupPolicy)
      : undefined;
  }

  async resolveIdsFromHierarchyMediaItem(
    item: MediaItem,
    requiredProviderKeys?: string | string[],
    sourceMediaServerId?: string,
  ): Promise<ResolvedMediaIds | undefined> {
    return this.resolveIdsFromHierarchyMediaItemInternal(
      item,
      this.normalizeRequiredProviderKeys(requiredProviderKeys),
      'all',
      sourceMediaServerId,
    );
  }

  async resolveIdsFromMediaItem(
    item: MediaItem,
    requiredProviderKeys?: string | string[],
  ): Promise<ResolvedMediaIds | undefined> {
    const normalizedKeys =
      this.normalizeRequiredProviderKeys(requiredProviderKeys);
    const lookupPolicy: MetadataLookupPolicy =
      normalizedKeys.length > 0
        ? { providerKeys: normalizedKeys, providerMatchMode: 'all' }
        : {};

    return this.resolveIdsFromMediaItemWithLookupPolicy(item, lookupPolicy);
  }

  async resolveIdsFromMediaItemForService(
    item: MediaItem,
    service: string,
  ): Promise<ResolvedMediaIds | undefined> {
    return this.resolveIdsFromMediaItemWithLookupPolicy(
      item,
      this.getLookupPolicyForService(service),
    );
  }

  public async resolveIdsFromMediaItemWithLookupPolicy(
    item: MediaItem,
    lookupPolicy: MetadataLookupPolicy,
  ): Promise<ResolvedMediaIds | undefined> {
    const { providerKeys, hasExplicitRestriction } =
      this.resolveLookupPolicyProviderKeys(lookupPolicy);

    if (hasExplicitRestriction && providerKeys.length === 0) {
      return undefined;
    }

    return this.resolveIdsFromMediaItemInternal(
      item,
      providerKeys,
      lookupPolicy.providerMatchMode ?? 'any',
      lookupPolicy.arr,
    );
  }

  /**
   * Returns metadata details for the given IDs.
   *
   * Default behavior (no options): walks providers in preference order and
   * returns the first non-undefined record - the fast path that existing
   * callers (poster/backdrop lookups, ID resolution) rely on.
   *
   * `{ merge: true }`: walks every available provider and fills any optional
   * field the primary left undefined from later providers. Field-agnostic, so
   * any new optional field on `MetadataDetails` is picked up automatically.
   * Use this for fallback paths where it's worth doubling cold-cache API
   * calls to avoid silent nulls when the primary returns a partial record.
   */
  async getDetails(
    ids: ProviderIds,
    type: 'movie' | 'tv',
    options: { merge?: boolean } = {},
  ): Promise<MetadataDetails | undefined> {
    if (!options.merge) {
      const providerResult = await this.withProviderFallbackDetailed(
        ids,
        (provider, id) => provider.getDetails(id, type),
      );

      if (!providerResult) {
        return undefined;
      }

      if (providerResult.result.externalIds) {
        await this.applyIdCorrections(
          ids,
          providerResult.result.externalIds,
          providerResult.provider,
          type,
        );
      }

      return providerResult.result;
    }

    let merged: MetadataDetails | undefined;
    let primaryProviderName: string | undefined;

    for (const provider of this.getOrderedProviders(ids)) {
      const id = provider.extractId(ids);
      if (id === undefined) {
        continue;
      }

      const details = await provider.getDetails(id, type);
      if (!details) {
        continue;
      }

      if (!merged) {
        merged = { ...details };
        primaryProviderName = provider.name;
        continue;
      }

      // Safe write: optional MetadataDetails fields are the only ones that
      // can be undefined on `merged`; required fields (id, title, type,
      // externalIds) are always set by the primary, so the assignment only
      // ever fills holes in optional slots.
      const mergedRecord = merged as unknown as Record<string, unknown>;
      const detailsRecord = details as unknown as Record<string, unknown>;
      for (const key of Object.keys(detailsRecord)) {
        if (
          mergedRecord[key] === undefined &&
          detailsRecord[key] !== undefined
        ) {
          mergedRecord[key] = detailsRecord[key];
        }
      }
    }

    if (!merged) {
      return undefined;
    }

    if (merged.externalIds && primaryProviderName) {
      await this.applyIdCorrections(
        ids,
        merged.externalIds,
        primaryProviderName,
        type,
      );
    }

    return merged;
  }

  /**
   * Media-server IDs are authoritative. A same-provider redirect is trusted; a
   * cross-provider correction is applied only if it round-trips, so a wrong/dead
   * cross-reference (#3010) can't overwrite a good ID.
   */
  private async applyIdCorrections(
    ids: ProviderIds,
    externalIds: ProviderIds,
    sourceProviderName: string,
    type: 'movie' | 'tv',
    itemTitle?: string,
  ): Promise<void> {
    const sourceProvider = this.providers.find(
      (provider) => provider.name === sourceProviderName,
    );
    const sourceId = sourceProvider?.extractId(externalIds);
    const target = itemTitle ? ` for "${itemTitle}"` : '';

    for (const provider of this.providers) {
      const currentId = provider.extractId(ids);
      const proposedId = provider.extractId(externalIds);

      if (
        currentId === undefined ||
        proposedId === undefined ||
        currentId === proposedId
      ) {
        continue;
      }

      // Same-provider id is a redirect - authoritative, no lookup needed.
      const isRedirect = provider === sourceProvider;

      // Don't corroborate against an unconfigured provider: keep the id silently
      // rather than fire an outbound request/warning on TMDB-only setups.
      if (!isRedirect && !provider.isAvailable()) {
        continue;
      }

      if (
        isRedirect ||
        (await this.crossReferenceRoundTrips(
          provider,
          proposedId,
          sourceProvider,
          sourceId,
          type,
        ))
      ) {
        this.logger.warn(
          `Corrected ${provider.name} ID${target}: ${currentId} to ${proposedId} via ${sourceProviderName} cross-reference. The media server's original ID appears outdated.`,
        );
        provider.assignId(ids, proposedId);
        continue;
      }

      this.logger.warn(
        `Kept media-server ${provider.name} ID${target}: ${currentId}. ${sourceProviderName} cross-reference suggested ${proposedId}, but a direct ${provider.name} lookup did not corroborate it, so the original media-server ID was preserved.`,
      );
    }
  }

  /** Fail-closed: the proposed ID must resolve and point back at the source ID. */
  private async crossReferenceRoundTrips(
    provider: IMetadataProvider,
    proposedId: number,
    sourceProvider: IMetadataProvider | undefined,
    sourceId: number | undefined,
    type: 'movie' | 'tv',
  ): Promise<boolean> {
    if (!sourceProvider || sourceId === undefined) {
      return false;
    }

    try {
      const proposedDetails = await provider.getDetails(proposedId, type);
      if (!proposedDetails?.externalIds) {
        return false;
      }

      return sourceProvider.extractId(proposedDetails.externalIds) === sourceId;
    } catch (error) {
      this.logger.debug(error);
      return false;
    }
  }

  async getPersonDetails(ids: ProviderIds): Promise<PersonDetails | undefined> {
    return this.withProviderFallback(ids, (provider, id) =>
      provider.getPersonDetails(id),
    );
  }

  async getFranchise(
    ids: ProviderIds,
  ): Promise<FranchiseDetails | null | undefined> {
    return this.withProviderFallback(ids, (provider, id) =>
      provider.getFranchise(id),
    );
  }

  async getPosterUrl(
    ids: ProviderIds,
    type: 'movie' | 'tv',
    size = 'w500',
    mediaServerItemId?: string,
  ): Promise<{ url: string; provider: string; id: number } | undefined> {
    const { ids: resolvedIds, hierarchy } = await this.resolveShowLookup(
      ids,
      type,
      mediaServerItemId,
    );
    return this.resolveImageUrl(resolvedIds, type, (provider, id) =>
      provider.getPosterUrl(id, type, { sizeHint: size, ref: hierarchy }),
    );
  }

  /**
   * Episodes resolve to their own still. Seasons keep the show's backdrop -
   * TMDB's season image set is posters-only, and TVDB's series record carries
   * a single image per season, so neither offers a season background to use.
   */
  async getBackdropUrl(
    ids: ProviderIds,
    type: 'movie' | 'tv',
    size = 'w1280',
    mediaServerItemId?: string,
  ): Promise<{ url: string; provider: string; id: number } | undefined> {
    const { ids: resolvedIds, hierarchy } = await this.resolveShowLookup(
      ids,
      type,
      mediaServerItemId,
    );
    return this.resolveImageUrl(resolvedIds, type, (provider, id) =>
      provider.getBackdropUrl(id, type, { sizeHint: size, ref: hierarchy }),
    );
  }

  /**
   * Provider description for an item, used where the media server has none of
   * its own. Seasons and episodes resolve to their own description and fall
   * back to the show's when the provider only describes the series.
   */
  async getOverview(
    ids: ProviderIds,
    type: 'movie' | 'tv',
    mediaServerItemId?: string,
  ): Promise<string | undefined> {
    const { ids: resolvedIds, hierarchy } = await this.resolveShowLookup(
      ids,
      type,
      mediaServerItemId,
    );

    // Same ID resolution the image lookups run, so an item the media server
    // only tagged with one provider's ID still reaches a configured provider.
    const providerIds: ResolvedMediaIds = { ...resolvedIds, type };
    await this.resolveAllIds(providerIds, this.getOrderedProviderKeys());

    if (hierarchy) {
      const hierarchyOverview = await this.withProviderFallback(
        providerIds,
        (provider, id) => provider.getHierarchyOverview(id, hierarchy),
      );

      if (hierarchyOverview) {
        return hierarchyOverview;
      }
    }

    const details = await this.getDetails(providerIds, type);
    return details?.overview || undefined;
  }

  /**
   * For season/episode items, resolve the parent show's provider IDs so that
   * lookups use show-level IDs instead of season-specific ones, and report
   * which season/episode the item is so providers can answer for it rather
   * than for the show.
   */
  private async resolveShowLookup(
    ids: ProviderIds,
    type: 'movie' | 'tv',
    mediaServerItemId?: string,
  ): Promise<{ ids: ProviderIds; hierarchy?: TvHierarchyRef }> {
    if (!mediaServerItemId || type !== 'tv') {
      return { ids };
    }

    try {
      const mediaServer = await this.mediaServerFactory.getService();
      const item = await mediaServer.getMetadata(mediaServerItemId);

      if (!item || (item.type !== 'season' && item.type !== 'episode')) {
        return { ids };
      }

      const hierarchy = this.readHierarchyRef(item);
      const showId =
        item.type === 'episode' ? item.grandparentId : item.parentId;

      if (!showId) {
        return { ids, hierarchy };
      }

      const show = await mediaServer.getMetadata(showId);

      if (!show) {
        return { ids, hierarchy };
      }

      const showIds = this.extractDirectIds(show);
      // The show's IDs only, keeping 'type' from original: an ID the item
      // carries for itself, such as a TVDB episode ID, names no show (#3819).
      const merged: ProviderIds = { type: ids.type };
      for (const [key, value] of Object.entries(showIds)) {
        if (key !== 'type' && value !== undefined) {
          merged[key] = value;
        }
      }

      return { ids: merged, hierarchy };
    } catch (err) {
      this.logger.warn(
        `Failed to resolve show IDs for item ${mediaServerItemId}: ${err}`,
      );
      return { ids };
    }
  }

  /**
   * A season is its own `index`; an episode is its `index` inside `parentIndex`.
   * Season 0 (specials) is a real season, so guard on null, not truthiness.
   */
  private readHierarchyRef(item: MediaItem): TvHierarchyRef | undefined {
    if (item.type === 'season') {
      return item.index != null ? { seasonNumber: item.index } : undefined;
    }

    if (item.type === 'episode') {
      return item.parentIndex != null
        ? { seasonNumber: item.parentIndex, episodeNumber: item.index }
        : undefined;
    }

    return undefined;
  }

  private hasRequiredIds(
    ids: ProviderIds,
    requiredProviderKeys: string[] = [],
    matchMode: 'all' | 'any' = 'all',
  ): boolean {
    if (requiredProviderKeys.length > 0) {
      const resolvedRequiredIds = requiredProviderKeys.map((providerKey) => {
        const provider = this.providers.find(
          (item) => item.idKey === providerKey,
        );
        return provider ? provider.extractId(ids) !== undefined : true;
      });

      return matchMode === 'any'
        ? resolvedRequiredIds.some(Boolean)
        : resolvedRequiredIds.every(Boolean);
    }

    return this.getOrderedProviders().some(
      (provider) => provider.extractId(ids) !== undefined,
    );
  }

  private fillMissingIds(ids: ProviderIds, source: ProviderIds): void {
    for (const [key, value] of Object.entries(source)) {
      if (value === undefined || ids[key] !== undefined) {
        continue;
      }

      ids[key] = value;
    }
  }

  private async resolveImageUrl(
    ids: ProviderIds,
    type: 'movie' | 'tv',
    callback: (
      provider: IMetadataProvider,
      id: number,
    ) => Promise<string | undefined>,
  ): Promise<{ url: string; provider: string; id: number } | undefined> {
    const bag: ResolvedMediaIds = { ...ids, type };
    await this.resolveAllIds(bag, this.getOrderedProviderKeys());

    for (const [key, value] of Object.entries(bag)) {
      if (value !== undefined && key !== 'type') {
        ids[key] = value;
      }
    }

    const result = await this.withProviderFallbackDetailed(ids, callback);
    if (!result) {
      return undefined;
    }

    return { url: result.result, provider: result.provider, id: result.id };
  }

  private mediaTypeFromItem(item: MediaItem): 'movie' | 'tv' {
    return ['show', 'season', 'episode'].includes(item.type) ? 'tv' : 'movie';
  }

  private extractDirectIds(item: MediaItem): ResolvedMediaIds {
    const ids: ResolvedMediaIds = { type: this.mediaTypeFromItem(item) };
    if (!item.providerIds) {
      return ids;
    }

    const providerKeys = new Set(
      this.providers.map((provider) => provider.idKey),
    );

    for (const [key, values] of Object.entries(item.providerIds)) {
      if (!values?.length) {
        continue;
      }

      if (providerKeys.has(key)) {
        const provider = this.providers.find(
          (itemProvider) => itemProvider.idKey === key,
        );
        if (provider) {
          // A namespace can hold more than one id: Plex files a legacy agent
          // guid beside a modern one and both land under tvdb. Take the first
          // that reads as an id rather than only the first present.
          const numericId = values
            .map((value) => provider.parseId(value))
            .find((candidate) => Number.isFinite(candidate));
          if (numericId !== undefined) {
            provider.assignId(ids, numericId);
          }
        }
        continue;
      }

      const value = values.find(Boolean);
      if (value) {
        ids[key] = value;
      }
    }

    return ids;
  }

  private readTitleYear(title: string): number | undefined {
    const trimmedTitle = title.trim();
    const parenthesizedSuffixStart = trimmedTitle.length - 6;
    const parenthesizedYear = trimmedTitle.slice(
      parenthesizedSuffixStart + 1,
      trimmedTitle.length - 1,
    );

    if (
      parenthesizedSuffixStart >= 0 &&
      trimmedTitle.endsWith(')') &&
      trimmedTitle.charAt(parenthesizedSuffixStart) === '(' &&
      this.isYear(parenthesizedYear)
    ) {
      return Number.parseInt(parenthesizedYear, 10);
    }

    const spaceSeparatedSuffixStart = trimmedTitle.length - 5;
    const spacedYear = trimmedTitle.slice(spaceSeparatedSuffixStart + 1);
    if (
      spaceSeparatedSuffixStart >= 0 &&
      trimmedTitle.charAt(spaceSeparatedSuffixStart) === ' ' &&
      this.isYear(spacedYear)
    ) {
      return Number.parseInt(spacedYear, 10);
    }

    return undefined;
  }

  private isYear(value: string): boolean {
    return (
      value.length === 4 &&
      value.charCodeAt(0) >= 48 &&
      value.charCodeAt(0) <= 57 &&
      value.charCodeAt(1) >= 48 &&
      value.charCodeAt(1) <= 57 &&
      value.charCodeAt(2) >= 48 &&
      value.charCodeAt(2) <= 57 &&
      value.charCodeAt(3) >= 48 &&
      value.charCodeAt(3) <= 57
    );
  }

  private readItemYear(
    item: Pick<MediaItem, 'year' | 'originallyAvailableAt' | 'title'>,
  ): number | undefined {
    if (item.year !== undefined) {
      return item.year;
    }

    if (item.originallyAvailableAt) {
      return item.originallyAvailableAt.getUTCFullYear();
    }

    return this.readTitleYear(item.title);
  }

  /**
   * Validate direct provider IDs from the media server by walking the
   * configured providers in preference order. Each provider is asked for
   * details about whatever direct ID it can extract from the item, and
   * the first provider whose release year matches the media server's year
   * "vouches" for the ID set - we return its details and use its external
   * IDs to fill in the other provider slots.
   *
   * This is the ID-primary / year-sanity model:
   *   - The ID is the decisive signal. A successful lookup means the ID
   *     points at a real entry in the authoritative provider for that type.
   *   - The release year is the only sanity check. Titles are deliberately
   *     not compared, because cosmetic title drift (localization, numeral
   *     form, edition suffixes) is normal and comparing them caused the
   *     regressions in #2636 / #2638.
   *   - Cross-provider fallback gives the library a second opinion when
   *     the preferred provider disagrees with the media server on year -
   *     the scenario the metadata settings description already promises
   *     users when they configure TVDB alongside TMDB.
   *
   * Rejection is the fail-closed default when no provider agrees on the
   * year. If the media server has no year signal at all, the first
   * successful provider lookup is trusted (we have nothing to reject with).
   */
  private async validateDirectIds(
    item: MediaItem,
    ids: ResolvedMediaIds,
  ): Promise<MetadataDetails | null | undefined> {
    const itemYear = this.readItemYear(item);
    const disagreements: ProviderYearDisagreement[] = [];
    const consulted = new Set<IMetadataProvider>();

    const evaluate = async (
      provider: IMetadataProvider,
    ): Promise<MetadataDetails | undefined> => {
      if (consulted.has(provider)) return undefined;
      const id = provider.extractId(ids);
      if (id === undefined) return undefined;
      consulted.add(provider);

      const providerDetails = await provider.getDetails(id, ids.type);
      if (!providerDetails) return undefined;

      if (providerDetails.externalIds) {
        await this.applyIdCorrections(
          ids,
          providerDetails.externalIds,
          provider.name,
          ids.type,
          item.title,
        );
        this.fillMissingIds(ids, providerDetails.externalIds);
      }

      // Missing year on either side: nothing to sanity-check against. We
      // trust the ID, but log so ambiguous accepts stay visible. A provider
      // that dates its entries and still has no year is the suspicious case,
      // so that one is logged at warn; a provider with no year concept at all
      // and a media server item with no year are both common and stay at
      // debug.
      if (providerDetails.year === undefined) {
        const message = `Accepted direct provider IDs for "${item.title}" via ${provider.name} without a year check - ${provider.name} returned no release year for this entry.`;
        if (provider.hasReleaseYears) {
          this.logger.warn(message);
        } else {
          this.logger.debug(message);
        }
        return providerDetails;
      }
      if (itemYear === undefined) {
        this.logger.debug(
          `Accepted direct provider IDs for "${item.title}" via ${provider.name} without a year check - media server item has no year.`,
        );
        return providerDetails;
      }

      const delta = Math.abs(itemYear - providerDetails.year);

      if (delta === 0) {
        if (disagreements.length > 0) {
          this.logger.debug(
            `Direct provider IDs for "${item.title}" validated by ${provider.name} (${providerDetails.year}) after year disagreement from: ${this.describeYearDisagreements(
              disagreements,
            ).join(', ')}.`,
          );
        }
        return providerDetails;
      }

      // ±1 tolerance covers festival/theatrical release drift.
      if (delta === 1) {
        this.logger.log(
          `Accepted direct provider IDs for "${item.title}" (${itemYear}) with a one-year drift from ${provider.name} id ${id} "${providerDetails.title}" (${providerDetails.year}).`,
        );
        return providerDetails;
      }

      disagreements.push({
        providerName: provider.name,
        year: providerDetails.year,
        details: providerDetails,
      });
      return undefined;
    };

    // First pass: consult every provider that already has an ID on the item.
    for (const provider of this.getOrderedProviders(ids)) {
      const providerDetails = await evaluate(provider);
      if (providerDetails) return providerDetails;
    }

    // Second pass: if all direct provider IDs disagreed on year, bridge from
    // non-provider external references (for example IMDB) so a configured
    // provider that was not on the item can still vouch.
    if (disagreements.length > 0) {
      await this.bridgeMissingProviderIds(ids);
      for (const provider of this.getOrderedProviders(ids)) {
        const providerDetails = await evaluate(provider);
        if (providerDetails) return providerDetails;
      }
    }

    // Two providers agreeing on a year the media server disputes ⇒ the media
    // server is the outlier. Accept rather than reject - we can't write its year
    // back anyway, so rejecting would only block the rule.
    const agreement = this.findProviderYearAgreement(disagreements);
    if (agreement) {
      this.logger.log(
        `Accepted direct provider IDs for "${item.title}" on provider agreement: ${agreement.providerNames.join(
          ' and ',
        )} agree on ${agreement.year}, but the media server reports ${itemYear}. Treating the media server's year as incorrect.`,
      );
      return agreement.details;
    }

    if (disagreements.length > 0) {
      this.logger.warn(
        `Rejected direct provider IDs for media server item "${item.title}" (${itemYear}) because no configured metadata provider confirmed the release year. Disagreements: ${this.describeYearDisagreements(
          disagreements,
        ).join(
          '; ',
        )}. The media server likely has incorrect metadata for this item, so no external IDs will be returned from this resolution attempt.`,
      );
      return null;
    }

    return undefined;
  }

  /**
   * A year ≥2 providers agree on. Disagreements are in preference order, so
   * matches[0] is the preferred provider's details. Undefined if none agree.
   */
  private findProviderYearAgreement(
    disagreements: ProviderYearDisagreement[],
  ):
    | { year: number; details: MetadataDetails; providerNames: string[] }
    | undefined {
    for (const candidate of disagreements) {
      const matches = disagreements.filter(
        (disagreement) => disagreement.year === candidate.year,
      );
      const providerNames = [
        ...new Set(matches.map((match) => match.providerName)),
      ];

      if (providerNames.length >= 2) {
        return {
          year: candidate.year,
          details: matches[0].details,
          providerNames,
        };
      }
    }

    return undefined;
  }

  private describeYearDisagreements(
    disagreements: ProviderYearDisagreement[],
  ): string[] {
    return disagreements.map(
      (disagreement) =>
        `${disagreement.providerName} returned ${disagreement.year}`,
    );
  }

  private async bridgeMissingProviderIds(ids: ResolvedMediaIds): Promise<void> {
    const availableProviderKeys = new Set(this.getOrderedProviderKeys());
    for (const [key, value] of Object.entries(ids)) {
      if (!value || key === 'type' || availableProviderKeys.has(key)) {
        continue;
      }
      for (const provider of this.getOrderedProviders()) {
        if (provider.extractId(ids) !== undefined) {
          continue;
        }
        const results = await provider.findByExternalId(value, key);
        if (!results) {
          continue;
        }
        for (const result of results) {
          const id = ids.type === 'movie' ? result.movieId : result.tvShowId;
          if (id !== undefined) {
            provider.assignId(ids, id);
          }
        }
      }
    }
  }

  private async resolveAllIds(
    ids: ResolvedMediaIds,
    requiredProviderKeys: string[] = [],
    metadataDetails?: MetadataDetails,
    providerMatchMode: 'all' | 'any' = 'all',
  ): Promise<void> {
    if (
      this.providers.some((provider) => provider.extractId(ids) !== undefined)
    ) {
      const resolvedDetails =
        metadataDetails ?? (await this.getDetails(ids, ids.type));

      if (resolvedDetails?.externalIds) {
        this.fillMissingIds(ids, resolvedDetails.externalIds);
      }

      if (this.hasRequiredIds(ids, requiredProviderKeys, providerMatchMode)) {
        return;
      }
    }

    const availableProviderKeys = new Set(this.getOrderedProviderKeys());
    for (const [key, value] of Object.entries(ids)) {
      if (!value || key === 'type' || availableProviderKeys.has(key)) {
        continue;
      }

      for (const provider of this.getOrderedProviders()) {
        if (provider.extractId(ids) !== undefined) {
          continue;
        }

        const results = await provider.findByExternalId(value, key);
        if (!results?.length) {
          continue;
        }

        for (const result of results) {
          const id = ids.type === 'movie' ? result.movieId : result.tvShowId;
          if (id !== undefined) {
            provider.assignId(ids, id);
          }
        }
      }

      if (this.hasRequiredIds(ids, requiredProviderKeys, providerMatchMode)) {
        return;
      }
    }
  }
}
