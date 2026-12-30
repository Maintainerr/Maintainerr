import {
  MediaItem,
  MediaItemType,
  RuleValueType,
} from '@maintainerr/contracts';
import { Injectable } from '@nestjs/common';
import {
  PlexSeenBy,
  SimplePlexUser,
} from '../../..//modules/api/plex-api/interfaces/library.interfaces';
import { PlexApiService } from '../../../modules/api/plex-api/plex-api.service';
import { PlexAdapterService } from '../../api/media-server/plex/plex-adapter.service';
import { PlexMapper } from '../../api/media-server/plex/plex.mapper';
import { PlexMetadata } from '../../api/plex-api/interfaces/media.interface';
import { MaintainerrLogger } from '../../logging/logs.service';
import {
  Application,
  Property,
  RuleConstants,
} from '../constants/rules.constants';
import { RuleGroupDto } from '../dtos/ruleGroup.dto';
import { ArrLookupCache } from '../helpers/arr-lookup-cache';
import {
  countRuleCollectionNames,
  definedUniqueValues,
  filterRuleCollectionNames,
  getParentBackedRuleItem,
  mapMatchingRuleUsersToNames,
  requireRuleParent,
  trimRulePropertyNames,
  uniqueTrimmedRulePropertyNames,
} from '../helpers/rule-property.helper';
import {
  isFranchiseProperty,
  MetadataRuleValueService,
} from './metadata-rule-value.service';

@Injectable()
export class PlexGetterService {
  plexProperties: Property[];

  constructor(
    private readonly plexApi: PlexApiService,
    private readonly plexAdapter: PlexAdapterService,
    private readonly metadataRuleValueService: MetadataRuleValueService,
    private readonly logger: MaintainerrLogger,
  ) {
    logger.setContext(PlexGetterService.name);
    const ruleConstanst = new RuleConstants();
    this.plexProperties = ruleConstanst.applications.find(
      (el) => el.id === Application.PLEX,
    ).props;
  }

  async get(
    id: number,
    libItem: MediaItem,
    dataType?: MediaItemType,
    ruleGroup?: RuleGroupDto,
    arrLookupCache?: ArrLookupCache,
  ): Promise<RuleValueType> {
    try {
      const prop = this.plexProperties.find((el) => el.id === id);

      if (prop?.name === 'studios') {
        return await this.metadataRuleValueService.getStudios(
          libItem,
          arrLookupCache,
        );
      }

      if (isFranchiseProperty(prop?.name)) {
        return await this.metadataRuleValueService.getFranchiseValue(
          prop.name,
          libItem,
          arrLookupCache,
        );
      }

      // Which library's prefetched watch-history snapshot may answer the reads
      // below. Absent (a single-item rule test) means every watch read goes
      // live rather than risk another library's snapshot.
      const libraryId = ruleGroup?.libraryId;

      // fetch metadata, parent & grandparent from cache, this data is more complete
      // libItem.id maps to Plex's ratingKey
      const metadata: PlexMetadata = await this.plexApi.getMetadata(libItem.id);

      // Parent/grandparent metadata is only needed for some properties.
      // Lazy-load and memoize so we don't fetch unless a case uses it. Only a
      // season or episode has a parent key, so one that cannot be read is a
      // failed read (#3877).
      let parentPromise: Promise<PlexMetadata> | undefined;
      const getParent = async (): Promise<PlexMetadata | undefined> => {
        if (!metadata?.parentRatingKey) return undefined;
        parentPromise ??= this.plexApi
          .getMetadata(metadata.parentRatingKey)
          .then(requireRuleParent);
        return parentPromise;
      };

      let grandparentPromise: Promise<PlexMetadata> | undefined;
      const getGrandparent = async (): Promise<PlexMetadata | undefined> => {
        if (!metadata?.grandparentRatingKey) return undefined;
        grandparentPromise ??= this.plexApi
          .getMetadata(metadata.grandparentRatingKey)
          .then(requireRuleParent);
        return grandparentPromise;
      };

      // The show a season/episode belongs to. Undefined for anything else, so
      // the `*Show` properties answer `null` (does not apply) instead of
      // throwing into the transient signal - same as Jellyfin and Emby.
      const getShowMetadata = async (): Promise<PlexMetadata | undefined> =>
        metadata?.type === 'season'
          ? getParent()
          : metadata?.type === 'episode'
            ? getGrandparent()
            : undefined;

      switch (prop.name) {
        case 'addDate': {
          return metadata.addedAt ? new Date(+metadata.addedAt * 1000) : null;
        }
        case 'seenBy': {
          // Errors must surface so the outer catch returns `undefined` for an
          // unknown viewer set instead of collapsing the failure into a
          // confirmed empty `[]`. Same contract as `lastViewedAt` (id 7).
          const plexUsers = await this.plexApi.getCorrectedUsers(false);
          const viewers = await this.plexApi.getWatchHistory(
            metadata.ratingKey,
            true,
            metadata.type,
            libraryId,
          );
          const viewerIds = viewers.map((el) => +el.accountID);
          return mapMatchingRuleUsersToNames(
            viewerIds,
            plexUsers,
            (user) => user.plexId,
            (user) => user.username,
          );
        }
        case 'releaseDate': {
          return new Date(metadata.originallyAvailableAt)
            ? new Date(metadata.originallyAvailableAt)
            : null;
        }
        case 'rating_critics': {
          return metadata.rating ? +metadata.rating : 0;
        }
        case 'rating_audience': {
          return metadata.audienceRating ? +metadata.audienceRating : 0;
        }
        case 'rating_user': {
          return metadata.userRating ? +metadata.userRating : 0;
        }
        case 'people': {
          return metadata.Role ? metadata.Role.map((el) => el.tag) : null;
        }
        case 'viewCount': {
          const watchState = await this.plexAdapter.getWatchState(
            metadata.ratingKey,
            libItem.viewCount,
          );
          return watchState.viewCount;
        }
        case 'isWatched': {
          const watchState = await this.plexAdapter.getWatchState(
            metadata.ratingKey,
            libItem.viewCount,
          );
          return watchState.isWatched;
        }
        case 'labels': {
          const item = await getParentBackedRuleItem(
            metadata.type,
            metadata,
            getParent,
            getGrandparent,
          );

          return item.Label ? item.Label.map((l) => l.tag) : [];
        }
        case 'collections': {
          return countRuleCollectionNames(
            metadata.Collection?.map((collection) => collection.tag) ?? [],
            ruleGroup,
          );
        }
        case 'sw_collections_including_parent': {
          const parent = await getParent();
          const grandparent = await getGrandparent();
          return countRuleCollectionNames(
            [
              ...(metadata.Collection?.map((collection) => collection.tag) ??
                []),
              ...(parent?.Collection?.map((collection) => collection.tag) ??
                []),
              ...(grandparent?.Collection?.map(
                (collection) => collection.tag,
              ) ?? []),
            ],
            ruleGroup,
          );
        }
        case 'playlists': {
          if (metadata.type !== 'episode' && metadata.type !== 'movie') {
            const filtered = [];

            const seasons =
              metadata.type !== 'season'
                ? await this.plexApi.getChildrenMetadata(metadata.ratingKey)
                : [metadata];
            for (const season of seasons) {
              const episodes = await this.plexApi.getChildrenMetadata(
                season.ratingKey,
              );
              for (const episode of episodes) {
                const playlists = await this.plexApi.getPlaylists(
                  episode.ratingKey,
                  arrLookupCache,
                );

                // add if it doesn't exist yet
                playlists.forEach((el) => {
                  if (!filtered.find((fil) => fil.ratingKey === el.ratingKey)) {
                    filtered.push(el);
                  }
                });
              }
            }
            return filtered.length;
          } else {
            const playlists = await this.plexApi.getPlaylists(
              metadata.ratingKey,
              arrLookupCache,
            );
            return playlists.length;
          }
        }
        case 'playlist_names': {
          if (metadata.type !== 'episode' && metadata.type !== 'movie') {
            const filtered = [];

            const seasons =
              metadata.type !== 'season'
                ? await this.plexApi.getChildrenMetadata(metadata.ratingKey)
                : [metadata];
            for (const season of seasons) {
              const episodes = await this.plexApi.getChildrenMetadata(
                season.ratingKey,
              );
              for (const episode of episodes) {
                const playlists = await this.plexApi.getPlaylists(
                  episode.ratingKey,
                  arrLookupCache,
                );

                // add if it doesn't exist yet
                playlists?.forEach((el) => {
                  if (!filtered.find((fil) => fil.ratingKey === el.ratingKey)) {
                    filtered.push(el);
                  }
                });
              }
            }
            return trimRulePropertyNames(filtered.map((el) => el.title));
          } else {
            const playlists = await this.plexApi.getPlaylists(
              metadata.ratingKey,
              arrLookupCache,
            );
            return trimRulePropertyNames(
              playlists ? playlists.map((el) => el.title) : [],
            );
          }
        }
        case 'collection_names': {
          return trimRulePropertyNames(
            metadata.Collection?.map((collection) => collection.tag) ?? [],
          );
        }
        case 'sw_collection_names_including_parent': {
          const parent = await getParent();
          const grandparent = await getGrandparent();
          return trimRulePropertyNames([
            ...(metadata.Collection?.map((collection) => collection.tag) ?? []),
            ...(parent?.Collection?.map((collection) => collection.tag) ?? []),
            ...(grandparent?.Collection?.map((collection) => collection.tag) ??
              []),
          ]);
        }
        case 'lastViewedAt': {
          // Errors must surface so the outer catch returns `undefined` for an
          // unknown watch state instead of collapsing the failure into a
          // confirmed never-watched `null`.
          const seenby = await this.plexApi.getWatchHistory(
            metadata.ratingKey,
            true,
            metadata.type,
            libraryId,
          );
          // Marking something played by hand, or a scrobble from an external
          // tracker, moves the item's own lastViewedAt without writing a
          // history row - so start from that and let any newer view win.
          const newest = (seenby ?? []).reduce(
            (latest, el) => Math.max(latest, el.viewedAt * 1000),
            libItem.lastViewedAt?.getTime() ?? 0,
          );
          return newest > 0 ? new Date(newest) : null;
        }
        case 'lastPlayedAt': {
          // Plex moves the item's own lastViewedAt on any playback but only
          // writes a history row for a completed view, so the item field alone
          // is the last play attempt (verified on 1.43). It therefore reports
          // the same value lastViewedAt does on Plex.
          return libItem.lastViewedAt ?? null;
        }
        case 'fileVideoResolution': {
          return metadata.Media[0].videoResolution
            ? metadata.Media[0].videoResolution
            : null;
        }
        case 'fileBitrate': {
          return metadata.Media[0].bitrate ? metadata.Media[0].bitrate : 0;
        }
        case 'fileVideoCodec': {
          return metadata.Media[0].videoCodec
            ? metadata.Media[0].videoCodec
            : null;
        }
        case 'genre': {
          const item = await getParentBackedRuleItem(
            metadata.type,
            metadata,
            getParent,
            getGrandparent,
          );
          return item.Genre ? item.Genre.map((el) => el.tag) : null;
        }
        case 'sw_allEpisodesSeenBy':
        case 'sw_allEpisodesSeenBySinceAdded':
          return await this.getUsersWhoWatchedEveryEpisode(
            metadata,
            libraryId,
            prop.name === 'sw_allEpisodesSeenBySinceAdded'
              ? this.getAddedAtCutoff(metadata)
              : undefined,
          );
        // At season/show level this returns the UNION of users that watched
        // any descendant episode - not the intersection. Plex's per-show
        // watch history aggregates child views, so any account that watched
        // at least one episode appears here. Use `sw_allEpisodesSeenBy` when
        // you need "watched every episode" semantics instead.
        case 'sw_watchers':
        case 'sw_watchersSinceAdded': {
          const plexUsers = await this.plexApi.getCorrectedUsers(false);

          const watchHistory = await this.plexApi.getWatchHistory(
            metadata.ratingKey,
            true,
            metadata.type,
            libraryId,
          );

          const watchedAfter =
            prop.name === 'sw_watchersSinceAdded'
              ? this.getAddedAtCutoff(metadata)
              : undefined;
          const viewers = (
            watchedAfter === undefined
              ? watchHistory
              : this.filterWatchHistoryAfter(watchHistory, watchedAfter)
          ).map((entry) => +entry.accountID);
          const uniqueViewers = [...new Set(viewers)];

          if (uniqueViewers && uniqueViewers.length > 0) {
            return mapMatchingRuleUsersToNames(
              uniqueViewers,
              plexUsers,
              (user) => +user.plexId,
              (user) => user.username,
            );
          }
          return [];
        }
        case 'sw_lastWatched': {
          const watchHistory = await this.plexApi.getWatchHistory(
            metadata.ratingKey,
            true,
            metadata.type,
            libraryId,
          );
          // getWatchHistory returns [] for a confirmed-empty history (it throws
          // on a real outage). [] is truthy and the sort/filter below index
          // watchHistory[0], so guard up front: "never watched" returns null
          // (confirmed absent) rather than reading viewedAt off undefined (#3083).
          if (!watchHistory.length) {
            return null;
          }
          watchHistory.sort((a, b) => b.parentIndex - a.parentIndex);
          const newestSeason = watchHistory.filter(
            (el) => el.parentIndex === watchHistory[0].parentIndex,
          );
          newestSeason.sort((a, b) => b.index - a.index);
          return new Date(+newestSeason[0].viewedAt * 1000);
        }
        case 'sw_lastViewedAtThroughSeason': {
          // Does not apply is an answer, not a failed read. The executor sweeps
          // a whole library at one dataType, so the transient signal would
          // freeze every item in a wrongly-typed group (#3402).
          if (metadata.type !== 'season') {
            return null;
          }

          const currentSeason = metadata.index;
          const showRatingKey = metadata.parentRatingKey;
          if (
            currentSeason === undefined ||
            !Number.isSafeInteger(currentSeason) ||
            currentSeason < 0 ||
            typeof showRatingKey !== 'string' ||
            !showRatingKey
          ) {
            throw new Error('Plex season metadata is missing its valid scope');
          }

          // Plex show history retains rows for episodes no longer in the
          // library, so those views count. Jellyfin and Emby instead inspect
          // the show's current episode children.
          const watchHistory = await this.plexApi.getWatchHistory(
            showRatingKey,
            true,
            'show',
            libraryId,
          );
          let latestViewedAtMs: number | undefined;

          for (const view of watchHistory) {
            const viewedSeason = view.parentIndex;
            if (
              viewedSeason === undefined ||
              !Number.isSafeInteger(viewedSeason) ||
              viewedSeason < 0
            ) {
              // Stop rather than skip the row: dropping it under-reports views
              // and would let NOT_EXISTS delete watched media. Name the cause -
              // some connections omit the parent fields on history rows (#3082).
              throw new Error(
                `Plex history row for show ${showRatingKey} has no usable season (parentIndex ${viewedSeason}); some connections omit the parent fields on history rows (#3082)`,
              );
            }

            const qualifies =
              currentSeason === 0
                ? viewedSeason === 0
                : viewedSeason > 0 && viewedSeason <= currentSeason;
            if (!qualifies) continue;
            if (!Number.isFinite(view.viewedAt) || view.viewedAt < 0) {
              throw new Error('Plex history row has invalid view date');
            }

            const viewedAtMs = view.viewedAt * 1000;
            if (!Number.isFinite(new Date(viewedAtMs).getTime())) {
              throw new Error('Plex history row has invalid view date');
            }
            if (
              latestViewedAtMs === undefined ||
              viewedAtMs > latestViewedAtMs
            ) {
              latestViewedAtMs = viewedAtMs;
            }
          }

          return latestViewedAtMs === undefined
            ? null
            : new Date(latestViewedAtMs);
        }
        case 'sw_episodes': {
          if (metadata.type === 'season') {
            const eps = await this.plexApi.getChildrenMetadata(
              metadata.ratingKey,
            );
            return eps.length ? eps.length : 0;
          }

          return metadata.leafCount ? +metadata.leafCount : 0;
        }
        case 'sw_viewedEpisodes': {
          let viewCount = 0;
          const seasons =
            metadata.type !== 'season'
              ? await this.plexApi.getChildrenMetadata(metadata.ratingKey)
              : [metadata];
          for (const season of seasons) {
            const episodes = await this.plexApi.getChildrenMetadata(
              season.ratingKey,
            );
            for (const episode of episodes) {
              const views = await this.plexApi.getWatchHistory(
                episode.ratingKey,
                true,
                'episode',
                libraryId,
              );
              if (views?.length > 0) {
                viewCount++;
              }
            }
          }
          return viewCount;
        }
        case 'sw_markedWatchedEpisodes': {
          // Uses Plex's watched STATE (viewedLeafCount) instead of play history.
          // Unlike sw_viewedEpisodes (which counts episodes with a play-history
          // entry), this also counts episodes manually marked as watched: Plex
          // updates viewedLeafCount for manual marks but records no play history.
          return metadata.viewedLeafCount ? +metadata.viewedLeafCount : 0;
        }
        case 'sw_amountOfViews': {
          let viewCount = 0;

          // for episodes
          if (metadata.type === 'episode') {
            const views = await this.plexApi.getWatchHistory(
              metadata.ratingKey,
              true,
              metadata.type,
              libraryId,
            );
            viewCount =
              views?.length > 0 ? viewCount + views.length : viewCount;
          } else {
            // for seasons & shows
            const seasons =
              metadata.type !== 'season'
                ? await this.plexApi.getChildrenMetadata(metadata.ratingKey)
                : [metadata];
            for (const season of seasons) {
              const episodes = await this.plexApi.getChildrenMetadata(
                season.ratingKey,
              );
              for (const episode of episodes) {
                const views = await this.plexApi.getWatchHistory(
                  episode.ratingKey,
                  true,
                  'episode',
                  libraryId,
                );
                viewCount =
                  views?.length > 0 ? viewCount + views.length : viewCount;
              }
            }
          }
          return viewCount;
        }
        case 'sw_lastEpisodeAddedAt': {
          const seasons =
            metadata.type !== 'season'
              ? await this.plexApi.getChildrenMetadata(metadata.ratingKey)
              : [metadata];

          let lastAddedAt: number | null = null;

          for (const season of seasons) {
            const episodes = await this.plexApi.getChildrenMetadata(
              season.ratingKey,
            );
            for (const episode of episodes) {
              const addedAt = Number(episode.addedAt);
              if (
                Number.isFinite(addedAt) &&
                addedAt > 0 &&
                (lastAddedAt === null || addedAt > lastAddedAt)
              ) {
                lastAddedAt = addedAt;
              }
            }
          }

          return lastAddedAt !== null ? new Date(lastAddedAt * 1000) : null;
        }
        case 'sw_lastEpisodeAiredAt': {
          const seasons =
            metadata.type !== 'season'
              ? (
                  await this.plexApi.getChildrenMetadata(metadata.ratingKey)
                ).sort((a, b) => a.index - b.index)
              : [metadata];

          const lastEpDate = await this.plexApi
            .getChildrenMetadata(seasons[seasons.length - 1].ratingKey)
            .then((eps) => {
              eps.sort((a, b) => a.index - b.index);
              return eps[eps.length - 1]?.originallyAvailableAt || null;
            });

          // originallyAvailableAt is usually an ISO 8601 date string, no need to convert from epoch time
          return lastEpDate ? new Date(lastEpDate) : null;
        }
        case 'watchlist_isListedByUsers':
        case 'watchlist_isWatchlisted': {
          // returns the users that have this media item, or its parent, in
          // their watchlist
          const parent = await getParent();
          const grandparent = await getGrandparent();
          const guid = grandparent
            ? grandparent.guid
            : parent
              ? parent.guid
              : metadata.guid;

          const asBoolean = prop.name === 'watchlist_isWatchlisted';
          const usernames = await this.getWatchlistedByUsernames(
            guid,
            asBoolean,
            arrLookupCache,
          );

          if (usernames === undefined) {
            return undefined;
          }

          return asBoolean ? usernames.length > 0 : usernames;
        }
        case 'sw_seasonLastEpisodeAiredAt': {
          const parent = await getParent();
          if (!parent) {
            return null;
          }
          const lastEpDate = await this.plexApi
            .getChildrenMetadata(parent.ratingKey)
            .then((eps) => {
              eps.sort((a, b) => a.index - b.index);
              return eps[eps.length - 1]?.originallyAvailableAt || null;
            });

          // originallyAvailableAt is usually an ISO 8601 date string, no need to convert from epoch time
          return lastEpDate ? new Date(lastEpDate) : null;
        }
        case 'rating_imdb': {
          return (
            metadata.Rating?.find(
              (x) => x.image.startsWith('imdb') && x.type == 'audience',
            )?.value ?? null
          );
        }
        case 'rating_rottenTomatoesCritic': {
          return (
            metadata.Rating?.find(
              (x) => x.image.startsWith('rottentomatoes') && x.type == 'critic',
            )?.value ?? null
          );
        }
        case 'rating_rottenTomatoesAudience': {
          return (
            metadata.Rating?.find(
              (x) =>
                x.image.startsWith('rottentomatoes') && x.type == 'audience',
            )?.value ?? null
          );
        }
        case 'rating_tmdb': {
          return (
            metadata.Rating?.find(
              (x) => x.image.startsWith('themoviedb') && x.type == 'audience',
            )?.value ?? null
          );
        }
        case 'rating_imdbShow': {
          const showMetadata = await getShowMetadata();
          if (!showMetadata) return null;

          return (
            showMetadata.Rating?.find(
              (x) => x.image.startsWith('imdb') && x.type == 'audience',
            )?.value ?? null
          );
        }
        case 'rating_rottenTomatoesCriticShow': {
          const showMetadata = await getShowMetadata();
          if (!showMetadata) return null;

          return (
            showMetadata.Rating?.find(
              (x) => x.image.startsWith('rottentomatoes') && x.type == 'critic',
            )?.value ?? null
          );
        }
        case 'rating_rottenTomatoesAudienceShow': {
          const showMetadata = await getShowMetadata();
          if (!showMetadata) return null;

          return (
            showMetadata.Rating?.find(
              (x) =>
                x.image.startsWith('rottentomatoes') && x.type == 'audience',
            )?.value ?? null
          );
        }
        case 'rating_tmdbShow': {
          const showMetadata = await getShowMetadata();
          if (!showMetadata) return null;

          return (
            showMetadata.Rating?.find(
              (x) => x.image.startsWith('themoviedb') && x.type == 'audience',
            )?.value ?? null
          );
        }
        case 'collectionsIncludingSmart': {
          if (
            metadata.type !== 'episode' &&
            metadata.type !== 'movie' &&
            metadata.type !== 'season' &&
            metadata.type !== 'show'
          ) {
            throw new Error(`Unexpected metadata type ${metadata.type}`);
          }

          const collections = await this.plexApi.getCollections(
            ruleGroup.libraryId,
            metadata.type,
          );

          const smartCollections = collections.filter((x) => x.smart);
          let smartCollectionCount = 0;

          for (const smartCollection of smartCollections) {
            const children = await this.plexApi.getCollectionChildren(
              smartCollection.ratingKey,
            );

            if (children.some((x) => x.ratingKey === metadata.ratingKey)) {
              smartCollectionCount++;
            }
          }

          const normalCollectionCount = countRuleCollectionNames(
            metadata.Collection?.map((collection) => collection.tag) ?? [],
            ruleGroup,
          );

          return normalCollectionCount + smartCollectionCount;
        }
        case 'sw_collections_including_parent_and_smart': {
          const parent = await getParent();
          const grandparent = await getGrandparent();
          const combinedCollections = [
            ...(metadata.Collection || []),
            ...(parent?.Collection || []),
            ...(grandparent?.Collection || []),
          ];

          const collections = await this.plexApi.getCollections(
            ruleGroup.libraryId,
          );

          const smartCollections = collections.filter((x) => x.smart);
          let smartCollectionCount = 0;

          for (const smartCollection of smartCollections) {
            const children = await this.plexApi.getCollectionChildren(
              smartCollection.ratingKey,
            );

            const ratingKeys = definedUniqueValues([
              metadata.ratingKey,
              parent?.ratingKey,
              grandparent?.ratingKey,
            ]);

            smartCollectionCount += children.filter((x) =>
              ratingKeys.includes(x.ratingKey),
            ).length;
          }

          const normalCollectionCount = countRuleCollectionNames(
            combinedCollections.map((collection) => collection.tag),
            ruleGroup,
          );

          return normalCollectionCount + smartCollectionCount;
        }
        case 'sw_collection_names_including_parent_and_smart': {
          const parent = await getParent();
          const grandparent = await getGrandparent();
          const collections = await this.plexApi.getCollections(
            ruleGroup.libraryId,
          );

          const smartCollections = collections.filter((x) => x.smart);
          const smartCollectionNames: string[] = [];

          for (const smartCollection of smartCollections) {
            const children = await this.plexApi.getCollectionChildren(
              smartCollection.ratingKey,
            );

            const ratingKeys = definedUniqueValues([
              metadata.ratingKey,
              parent?.ratingKey,
              grandparent?.ratingKey,
            ]);

            if (children.some((x) => ratingKeys.includes(x.ratingKey))) {
              smartCollectionNames.push(smartCollection.title);
            }
          }

          return uniqueTrimmedRulePropertyNames([
            ...(metadata.Collection?.map((x) => x.tag) || []),
            ...(parent?.Collection?.map((x) => x.tag) || []),
            ...(grandparent?.Collection?.map((x) => x.tag) || []),
            ...smartCollectionNames,
          ]);
        }
        case 'collection_names_including_smart': {
          if (
            metadata.type !== 'episode' &&
            metadata.type !== 'movie' &&
            metadata.type !== 'season' &&
            metadata.type !== 'show'
          ) {
            throw new Error(`Unexpected metadata type ${metadata.type}`);
          }

          const collections = await this.plexApi.getCollections(
            ruleGroup.libraryId,
            metadata.type,
          );

          const smartCollections = collections.filter((x) => x.smart);
          const smartCollectionNames: string[] = [];

          for (const smartCollection of smartCollections) {
            const children = await this.plexApi.getCollectionChildren(
              smartCollection.ratingKey,
            );

            if (children.some((x) => x.ratingKey === metadata.ratingKey)) {
              smartCollectionNames.push(smartCollection.title);
            }
          }

          return uniqueTrimmedRulePropertyNames([
            ...(metadata.Collection?.map((x) => x.tag) || []),
            ...smartCollectionNames,
          ]);
        }
        case 'collection_siblings_lastViewedAt': {
          // Aggregate "last view date" across every movie that shares a Plex
          // collection with this item, so one recently-watched sibling keeps
          // the whole set out of the delete pool.
          //
          // We use getWatchHistory (/status/sessions/history/all) - not the
          // per-child lastViewedAt field - because library metadata is scoped
          // to the calling account (admin-only), while the history endpoint
          // returns every user's entries when called with an admin token.
          // Same pattern as the existing lastViewedAt rule (prop id 7).
          const memberTags = filterRuleCollectionNames(
            metadata.Collection?.map((collection) => collection.tag) ?? [],
            ruleGroup,
          );

          if (memberTags.length === 0 || !ruleGroup?.libraryId) {
            return null;
          }

          const memberTagSet = new Set(memberTags.map((t) => t.toLowerCase()));
          const libraryCollections = await this.plexApi.getCollections(
            ruleGroup.libraryId,
            metadata.type === 'movie' ? 'movie' : undefined,
          );
          const matching = (libraryCollections ?? []).filter((c) =>
            memberTagSet.has(c.title.trim().toLowerCase()),
          );

          let latest = 0;
          for (const coll of matching) {
            const children = await this.plexApi.getCollectionChildren(
              coll.ratingKey,
            );
            for (const child of children ?? []) {
              // Errors propagate to the outer catch so a transient lookup
              // failure doesn't silently understate `latest` and trigger a
              // false delete on a recently-watched sibling collection.
              const history = await this.plexApi.getWatchHistory(
                child.ratingKey,
                true,
                child.type,
                libraryId,
              );
              for (const entry of history) {
                if (entry.viewedAt && +entry.viewedAt > latest) {
                  latest = +entry.viewedAt;
                }
              }
            }
          }

          return latest > 0 ? new Date(latest * 1000) : null;
        }
        default: {
          return null;
        }
      }
    } catch (error) {
      this.logger.warn(
        `Plex-Getter - Action failed for '${libItem.title}' with id '${libItem.id}'`,
      );
      this.logger.debug(
        `Plex-Getter - Action failed for '${libItem.title}' with id '${libItem.id}'`,
        error,
      );
      return undefined;
    }
  }

  private async getUsersWhoWatchedEveryEpisode(
    metadata: PlexMetadata,
    libraryId: string | undefined,
    watchedAfter?: number,
  ): Promise<string[]> {
    const plexUsers = await this.plexApi.getCorrectedUsers(false);
    const seasons =
      metadata.type === 'season'
        ? [metadata]
        : await this.plexApi.getChildrenMetadata(metadata.ratingKey);
    const allViewerIds = new Set(plexUsers.map((user) => user.plexId));
    let hasEpisodes = false;

    for (const season of seasons) {
      const episodes = await this.plexApi.getChildrenMetadata(season.ratingKey);
      for (const episode of episodes) {
        hasEpisodes = true;
        // Errors propagate to the outer catch - silently treating a failed
        // lookup as "no viewers" would drop genuine viewers from `allViewerIds`
        // and mark the show as unwatched-by-everyone.
        const watchHistory = await this.plexApi.getWatchHistory(
          episode.ratingKey,
          true,
          'episode',
          libraryId,
        );
        const viewers =
          watchedAfter === undefined
            ? watchHistory
            : this.filterWatchHistoryAfter(watchHistory, watchedAfter);
        const episodeViewerIds = new Set(viewers.map((view) => view.accountID));
        for (const viewerId of allViewerIds) {
          if (!episodeViewerIds.has(viewerId)) {
            allViewerIds.delete(viewerId);
          }
        }
      }
    }

    if (!hasEpisodes) {
      return [];
    }

    return mapMatchingRuleUsersToNames(
      [...allViewerIds],
      plexUsers,
      (user) => user.plexId,
      (user) => user.username,
    );
  }

  private filterWatchHistoryAfter(
    watchHistory: PlexSeenBy[],
    watchedAfter: number,
  ): PlexSeenBy[] {
    return watchHistory.filter((entry) => {
      if (!Number.isSafeInteger(entry.viewedAt) || entry.viewedAt < 0) {
        throw new Error('Plex watch history has an invalid viewedAt timestamp');
      }
      return entry.viewedAt > watchedAfter;
    });
  }

  private getAddedAtCutoff(metadata: PlexMetadata): number {
    if (!Number.isSafeInteger(metadata.addedAt) || metadata.addedAt < 0) {
      throw new Error('Plex metadata has an invalid addedAt timestamp');
    }
    return metadata.addedAt;
  }

  /**
   * The users whose plex.tv watchlist holds the item behind `guid`.
   *
   * `undefined` means the answer could not be established and must not be read
   * as "nobody" (#3307). `stopAtFirstMatch` skips the remaining lookups once a
   * user matches, for the boolean property.
   */
  private async getWatchlistedByUsernames(
    guid: string | undefined,
    stopAtFirstMatch: boolean,
    arrLookupCache?: ArrLookupCache,
  ): Promise<string[] | undefined> {
    // Watchlist entries are keyed on the Plex agent id, so an item without one
    // cannot be correlated with any watchlist. Transient rather than an empty
    // answer: a definitive one would let unmatched and personal media match a
    // "not watchlisted" rule.
    const plexAgentId = PlexMapper.extractPlexAgentId(guid);
    if (!plexAgentId) {
      return undefined;
    }

    const plexUsers: SimplePlexUser[] = await this.plexApi.getCorrectedUsers();

    // When plex.tv is unreachable, no users will have UUIDs. This is a
    // transient transport failure, so return `undefined` - `null` would
    // read as "confirmed absent" and let the executor remove protected
    // items (#3307).
    if (plexUsers.length > 0 && !plexUsers.some((u) => u.uuid !== undefined)) {
      this.logger.warn(
        'Unable to check watchlists: no user UUIDs available (plex.tv may be unreachable)',
      );
      return undefined;
    }

    const usernames: string[] = [];
    for (const user of plexUsers.filter((u) => u.uuid !== undefined)) {
      // Once per user per run, a failed read included: a read per item made
      // plex.tv answer 429 (#4256).
      const readWatchlist = () =>
        this.plexApi.getWatchlistIdsForUser(user.uuid, user.username);
      const watchlist = await (arrLookupCache?.memoize(
        `plex:watchlist:${user.uuid}`,
        readWatchlist,
      ) ?? readWatchlist());

      // A failed fetch would silently understate the list, so surface it as
      // transient instead of a confirmed answer.
      if (watchlist === undefined) {
        return undefined;
      }

      // A watchlist Plex refuses to share is permanently unreadable, so skip
      // that user and let the others still decide the rule - blocking on it
      // stalls the whole rule forever (#3395).
      if (watchlist === null) {
        continue;
      }

      if (watchlist.some((entry) => entry.id === plexAgentId)) {
        usernames.push(user.username);
        if (stopAtFirstMatch) {
          break;
        }
      }
    }

    return usernames;
  }
}
