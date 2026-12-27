import {
  additionalArrInstanceIds,
  LeftoverCleanupScope,
  leftoverCleanupScope,
  MediaItem,
} from '@maintainerr/contracts';
import { Injectable } from '@nestjs/common';
import { dirname } from 'path';
import { DownloadClientApiService } from '../api/download-client-api/download-client-api.service';
import { MediaServerFactory } from '../api/media-server/media-server.factory';
import { OmbiApiService } from '../api/ombi-api/ombi-api.service';
import { SeerrApiService } from '../api/seerr-api/seerr-api.service';
import {
  findEpisodeForMediaItem,
  hasSonarrEpisodeIdentity,
  hasSonarrSeriesIdentity,
} from '../api/servarr-api/helpers/sonarr.helper';
import {
  SonarrEpisode,
  SonarrSeries,
} from '../api/servarr-api/interfaces/sonarr.interface';
import { ServarrService } from '../api/servarr-api/servarr.service';
import { Collection } from '../collections/entities/collection.entities';
import { CollectionMedia } from '../collections/entities/collection_media.entities';
import {
  CheckedItem,
  ServarrAction,
} from '../collections/interfaces/collection.interface';
import { MaintainerrLogger } from '../logging/logs.service';
import {
  findMetadataLookupMatch,
  formatMetadataLookupCandidates,
} from '../metadata/metadata-lookup.util';
import { MetadataService } from '../metadata/metadata.service';
import { ArrLookupCache } from '../rules/helpers/arr-lookup-cache';
import { SettingsDataService } from '../settings/settings-data.service';
import {
  LeftoverCleanupInput,
  LeftoverFolderCleanupService,
} from './leftover-folder-cleanup.service';

/** Leftover-cleanup fences plus the resolved season folder, read pre-delete. */
interface SonarrCleanupInputs {
  fences: Pick<
    LeftoverCleanupInput,
    'rootFolderPaths' | 'deletedFilePaths' | 'otherItemPaths'
  >;
  seasonFolderPath: string | undefined;
}

@Injectable()
export class SonarrActionHandler {
  constructor(
    private readonly servarrApi: ServarrService,
    private readonly mediaServerFactory: MediaServerFactory,
    private readonly seerrApi: SeerrApiService,
    private readonly ombiApi: OmbiApiService,
    private readonly metadataService: MetadataService,
    private readonly settings: SettingsDataService,
    private readonly downloadClient: DownloadClientApiService,
    private readonly folderCleanup: LeftoverFolderCleanupService,
    private readonly logger: MaintainerrLogger,
  ) {
    logger.setContext(SonarrActionHandler.name);
  }

  public async handleAction(
    collection: Collection,
    media: CollectionMedia,
    libraryReads?: ArrLookupCache,
    checked?: CheckedItem,
  ): Promise<boolean> {
    const mediaServer = await this.mediaServerFactory.getService();
    const sonarrApiClient = await this.servarrApi.getSonarrApiClient(
      collection.sonarrSettingsId,
    );

    let mediaData: MediaItem | undefined = undefined;

    if (['season', 'episode'].includes(collection.type)) {
      mediaData = checked
        ? checked.item
        : await mediaServer.getMetadata(media.mediaServerId);
    }

    // Every season-scoped Sonarr call has to be limited to this one number, and
    // it is missing more often than it looks: the metadata read fails because
    // the season is gone (Plex drops an emptied season on its next scan, while
    // the item stays queued for retry), or the season simply has no index -
    // Jellyfin and Emby file episodes they can't place under a permanent
    // "Season Unknown" that carries no IndexNumber. Either way the index used to
    // reach `unmonitorSeasons` as its whole-show default and delete every
    // remaining episode file of the show (#3415), so fail closed: no Sonarr call
    // is made, and the collection handler decides whether to keep the item for
    // retry or prune it.
    const seasonNumber =
      collection.type === 'season' ? mediaData?.index : undefined;

    if (collection.type === 'season' && seasonNumber == null) {
      this.logger.warn(
        `[Sonarr] Couldn't determine the season number for media server item ${media.mediaServerId}. No action was taken.`,
      );
      return false;
    }

    // Matched to a league with Sportarr's own id alone, or to nothing, a show is
    // not the one whose ids were stored when the item joined.
    if (
      checked?.show?.type === 'show' &&
      !hasSonarrSeriesIdentity(checked.show)
    ) {
      this.logger.log(
        `The show of media server item ${media.mediaServerId} has no TVDB, TMDB or IMDb ID. No action was taken. Please check this show manually.`,
      );
      return false;
    }

    const lookupCandidates =
      await this.metadataService.resolveLookupCandidatesForService(
        checked ? checked.show : media.mediaServerId,
        'sonarr',
        {
          tvdb: media.tvdbId,
          tmdb: media.tmdbId,
        },
        () =>
          libraryReads
            ? libraryReads.memoize(
                `sonarr:${collection.sonarrSettingsId}:library`,
                () => sonarrApiClient.getSeries(),
                (entries) => entries === undefined,
              )
            : sonarrApiClient.getSeries(),
      );

    if (lookupCandidates.length === 0) {
      this.logger.log(
        `Couldn't resolve any supported external IDs for media server item ${media.mediaServerId}. No action was taken. Please check this show manually.`,
      );
      return false;
    }

    const matchedResult = await findMetadataLookupMatch(lookupCandidates, {
      tvdb: (id) => sonarrApiClient.getSeriesByTvdbId(id),
    });
    let sonarrMedia = matchedResult?.result;

    if (sonarrMedia === undefined) {
      // Transient Sonarr lookup failure (vs. null = confirmed not tracked):
      // fail closed instead of falling through to a media-server delete on a
      // blip. The item stays in the collection and is retried next run. (#3125)
      this.logger.log(
        `Couldn't reach Sonarr to resolve a series for media server item ${media.mediaServerId}. No action was taken; will retry next run.`,
      );
      return false;
    }

    if (!sonarrMedia?.id) {
      const attemptedIds = formatMetadataLookupCandidates(lookupCandidates);

      if (collection.arrAction === ServarrAction.CHANGE_QUALITY_PROFILE) {
        this.logger.log(
          `Couldn't find show in Sonarr using resolved external IDs [${attemptedIds}] for media server item ${media.mediaServerId}. No quality profile change was applied.`,
        );
        return false;
      }

      if (
        collection.arrAction !== ServarrAction.UNMONITOR &&
        collection.arrAction !== ServarrAction.UNMONITOR_SHOW_IF_EMPTY
      ) {
        this.logger.log(
          `Couldn't find show in Sonarr using resolved external IDs [${attemptedIds}] for media server item ${media.mediaServerId}. Attempting to remove from the filesystem via media server.`,
        );
        if (
          collection.cleanupLeftoverFolders &&
          leftoverCleanupScope(collection.type, collection.arrAction)
        ) {
          this.folderCleanup.logNotApplicableForUntrackedItem(
            media.mediaServerId,
          );
        }
        await mediaServer.deleteFromDisk(media.mediaServerId);
        await this.deleteFromAdditionalInstances(
          collection,
          lookupCandidates.find((c) => c.providerKey === 'tvdb')?.id,
        );
        return true;
      } else {
        this.logger.log(
          `Couldn't find show in Sonarr using resolved external IDs [${attemptedIds}] for media server item ${media.mediaServerId}. No unmonitor action was taken.`,
        );
        return false;
      }
    }

    // A row added through the Sonarr library carries no cached ids, and the
    // request removal that follows needs the TMDB id. Sonarr reports 0 when it
    // has none, which must leave the row as it is.
    if (sonarrMedia.tmdbId) {
      media.tmdbId ??= sonarrMedia.tmdbId;
    }

    // A media server can number an episode differently from Sonarr (#3819,
    // #3896). When its file or TVDB id names one Sonarr episode, everything
    // below acts on that episode by Sonarr's numbers; otherwise by the media
    // server's.
    if (
      collection.type === 'episode' &&
      mediaData &&
      hasSonarrEpisodeIdentity(mediaData)
    ) {
      const episode = await this.matchSonarrEpisode(
        sonarrApiClient,
        sonarrMedia,
        mediaData,
        collection.sonarrSettingsId,
        libraryReads,
      );
      if (episode === undefined) {
        this.logger.warn(
          `[Sonarr] Couldn't read the episodes of show '${sonarrMedia.title}' to identify '${mediaData.title ?? media.mediaServerId}'. No action was taken.`,
        );
        return false;
      }
      if (episode) {
        mediaData = {
          ...mediaData,
          parentIndex: episode.seasonNumber,
          index: episode.episodeNumber,
        };
      }
    }

    // Capture the download ids before any delete (the history is consumed
    // afterwards). A whole-show delete removes every torrent the series
    // produced; a season/episode delete removes only the torrents fully covered
    // by it, since a season/series pack also backs episodes that are kept.
    const isFileDeletingAction =
      collection.arrAction === ServarrAction.DELETE ||
      collection.arrAction === ServarrAction.UNMONITOR_DELETE_ALL ||
      collection.arrAction === ServarrAction.UNMONITOR_DELETE_EXISTING ||
      collection.arrAction === ServarrAction.DELETE_SHOW_IF_EMPTY;
    let downloadIds: string[] = [];
    if (isFileDeletingAction && this.settings.downloadClientConfigured()) {
      if (collection.type === 'show') {
        downloadIds = await sonarrApiClient.getDownloadIdsForSeries(
          sonarrMedia.id,
        );
      } else if (
        collection.type === 'season' ||
        collection.type === 'episode'
      ) {
        downloadIds = await this.resolveCoveredDownloadIds(
          sonarrApiClient,
          sonarrMedia,
          collection.type,
          mediaData,
          seasonNumber,
        );
      }
    }

    // Leftover-folder cleanup inputs, captured before the delete (the episode
    // files are gone afterwards). Only the actions that delete episode files one
    // by one strand a folder; `deleteShow` removes the whole series folder in
    // Sonarr itself, so DELETE on a show is excluded. Episode scope shares the
    // season folder with the episodes that are kept, so it is never cleaned.
    // Gathered only when the feature is on, to keep the common path free of
    // extra Sonarr calls.
    const seriesFolderPath = sonarrMedia.path;
    const cleanupScope = collection.cleanupLeftoverFolders
      ? leftoverCleanupScope(collection.type, collection.arrAction)
      : undefined;
    const cleanupInputs = cleanupScope
      ? await this.collectCleanupInputs(
          sonarrApiClient,
          sonarrMedia,
          cleanupScope === 'season' ? seasonNumber : undefined,
        )
      : undefined;

    switch (collection.arrAction) {
      case ServarrAction.DELETE_SHOW_IF_EMPTY:
        if (collection.type !== 'season') {
          this.logger.warn(
            `[Sonarr] DELETE_SHOW_IF_EMPTY is only supported for type: season, got: ${collection.type}`,
          );
          break;
        }
        sonarrMedia = await sonarrApiClient.unmonitorSeasons(
          sonarrMedia.id,
          seasonNumber,
          true,
        );

        if (!sonarrMedia) {
          return false;
        }

        this.logger.log(
          `[Sonarr] Removed season ${seasonNumber} from show '${sonarrMedia.title}'`,
        );
        {
          const showDeleted = await this.deleteShowIfEmpty(
            sonarrApiClient,
            matchedResult.candidate,
            media.tmdbId,
            seasonNumber,
            collection.listExclusions,
          );
          await this.downloadClient.removeDownloads(downloadIds);
          // Skipped when the show itself was deleted: Sonarr removes the whole
          // series folder in that case, season folders included.
          if (!showDeleted) {
            await this.cleanupLeftoverFolder(
              cleanupScope,
              cleanupInputs,
              seriesFolderPath,
              sonarrMedia.title,
            );
          }
        }
        return true;
      case ServarrAction.DELETE:
        switch (collection.type) {
          case 'season':
            sonarrMedia = await sonarrApiClient.unmonitorSeasons(
              sonarrMedia.id,
              seasonNumber,
              true,
            );

            if (!sonarrMedia) {
              return false;
            }

            this.logger.log(
              `[Sonarr] Removed season ${seasonNumber} from show '${sonarrMedia.title}'`,
            );
            await this.downloadClient.removeDownloads(downloadIds);
            await this.cleanupLeftoverFolder(
              cleanupScope,
              cleanupInputs,
              seriesFolderPath,
              sonarrMedia.title,
            );
            return true;
          case 'episode': {
            const episodeLookup = this.getEpisodeLookup(mediaData);

            if (!episodeLookup) {
              this.logger.warn(
                `[Sonarr] Couldn't identify episode '${mediaData?.title ?? media.mediaServerId}' for show '${sonarrMedia.title}'. No delete action was taken.`,
              );
              return false;
            }

            if (
              !(await sonarrApiClient.UnmonitorDeleteEpisodes(
                sonarrMedia.id,
                episodeLookup.seasonNumber,
                episodeLookup.episodeNumbers,
                true,
                episodeLookup.airDate,
              ))
            ) {
              return false;
            }

            this.logger.log(
              `[Sonarr] Removed season ${mediaData?.parentIndex} ${this.getEpisodeLogLabel(mediaData)} from show '${sonarrMedia.title}'`,
            );
            await this.downloadClient.removeDownloads(downloadIds);
            return true;
          }
          default:
            if (
              !(await sonarrApiClient.deleteShow(
                sonarrMedia.id,
                true,
                collection.listExclusions,
              ))
            ) {
              return false;
            }
            this.logger.log(`Removed show '${sonarrMedia.title}' from Sonarr`);
            await this.downloadClient.removeDownloads(downloadIds);
            await this.deleteFromAdditionalInstances(
              collection,
              sonarrMedia.tvdbId,
            );
            return true;
        }
        break;
      case ServarrAction.UNMONITOR_SHOW_IF_EMPTY:
        if (collection.type !== 'season') {
          this.logger.warn(
            `[Sonarr] UNMONITOR_SHOW_IF_EMPTY is only supported for type: season, got: ${collection.type}`,
          );
          break;
        }
        sonarrMedia = await sonarrApiClient.unmonitorSeasons(
          sonarrMedia.id,
          seasonNumber,
          false,
        );

        if (!sonarrMedia) {
          return false;
        }

        this.logger.log(
          `[Sonarr] Unmonitored season ${seasonNumber} from show '${sonarrMedia.title}'`,
        );
        await this.unmonitorShowIfEmptyAndEnded(
          sonarrApiClient,
          matchedResult.candidate,
        );
        return true;
      case ServarrAction.UNMONITOR:
        switch (collection.type) {
          case 'season':
            sonarrMedia = await sonarrApiClient.unmonitorSeasons(
              sonarrMedia.id,
              seasonNumber,
              false,
            );

            if (!sonarrMedia) {
              return false;
            }

            this.logger.log(
              `[Sonarr] Unmonitored season ${seasonNumber} from show '${sonarrMedia.title}'`,
            );
            return true;
          case 'episode': {
            const episodeLookup = this.getEpisodeLookup(mediaData);

            if (!episodeLookup) {
              this.logger.warn(
                `[Sonarr] Couldn't identify episode '${mediaData?.title ?? media.mediaServerId}' for show '${sonarrMedia.title}'. No unmonitor action was taken.`,
              );
              return false;
            }

            if (
              !(await sonarrApiClient.UnmonitorDeleteEpisodes(
                sonarrMedia.id,
                episodeLookup.seasonNumber,
                episodeLookup.episodeNumbers,
                false,
                episodeLookup.airDate,
              ))
            ) {
              return false;
            }

            this.logger.log(
              `[Sonarr] Unmonitored season ${mediaData?.parentIndex} ${this.getEpisodeLogLabel(mediaData)} from show '${sonarrMedia.title}'`,
            );
            return true;
          }
          default:
            sonarrMedia = await sonarrApiClient.unmonitorSeasons(
              sonarrMedia.id,
              'all',
              false,
            );

            if (sonarrMedia) {
              sonarrMedia.monitored = false;
              if (!(await sonarrApiClient.updateSeries(sonarrMedia))) {
                return false;
              }
              this.logger.log(
                `[Sonarr] Unmonitored show '${sonarrMedia.title}'`,
              );
              return true;
            }

            return false;
        }
      case ServarrAction.UNMONITOR_DELETE_ALL:
        switch (collection.type) {
          case 'show':
            sonarrMedia = await sonarrApiClient.unmonitorSeasons(
              sonarrMedia.id,
              'all',
              true,
            );

            if (sonarrMedia) {
              sonarrMedia.monitored = false;
              if (!(await sonarrApiClient.updateSeries(sonarrMedia))) {
                return false;
              }
              this.logger.log(
                `[Sonarr] Unmonitored show '${sonarrMedia.title}' and removed all episodes`,
              );
              await this.downloadClient.removeDownloads(downloadIds);
              await this.cleanupLeftoverFolder(
                cleanupScope,
                cleanupInputs,
                seriesFolderPath,
                sonarrMedia.title,
              );
              return true;
            }

            return false;
          default:
            this.logger.warn(
              `[Sonarr] UNMONITOR_DELETE_ALL is not supported for type: ${collection.type}`,
            );
            return false;
        }
      case ServarrAction.UNMONITOR_DELETE_EXISTING:
        switch (collection.type) {
          case 'season':
            sonarrMedia = await sonarrApiClient.unmonitorSeasons(
              sonarrMedia.id,
              seasonNumber,
              true,
              true,
            );

            if (!sonarrMedia) {
              return false;
            }

            this.logger.log(
              `[Sonarr] Removed existing episodes from season ${seasonNumber} from show '${sonarrMedia.title}'`,
            );
            await this.downloadClient.removeDownloads(downloadIds);
            await this.cleanupLeftoverFolder(
              cleanupScope,
              cleanupInputs,
              seriesFolderPath,
              sonarrMedia.title,
            );
            return true;
          case 'show':
            sonarrMedia = await sonarrApiClient.unmonitorSeasons(
              sonarrMedia.id,
              'existing',
              true,
            );

            if (sonarrMedia) {
              sonarrMedia.monitored = false;
              if (!(await sonarrApiClient.updateSeries(sonarrMedia))) {
                return false;
              }
              this.logger.log(
                `[Sonarr] Unmonitored show '${sonarrMedia.title}' and removed existing episodes`,
              );
              await this.downloadClient.removeDownloads(downloadIds);
              await this.cleanupLeftoverFolder(
                cleanupScope,
                cleanupInputs,
                seriesFolderPath,
                sonarrMedia.title,
              );
              return true;
            }

            return false;
          default:
            this.logger.warn(
              `[Sonarr] UNMONITOR_DELETE_EXISTING is not supported for type: ${collection.type}`,
            );
            return false;
        }
        break;
      case ServarrAction.CHANGE_QUALITY_PROFILE: {
        if (collection.type === 'season' || collection.type === 'episode') {
          this.logger.warn(
            `[Sonarr] CHANGE_QUALITY_PROFILE is not supported for type: ${collection.type}. Quality profiles can only be changed for entire shows.`,
          );
          return false;
        }

        const targetProfileId = collection.sonarrQualityProfileId;

        if (!targetProfileId) {
          this.logger.warn(
            `No target quality profile configured for collection ${collection.title}`,
          );
          return false;
        }

        if (!Number.isInteger(targetProfileId) || targetProfileId <= 0) {
          this.logger.warn(
            `[Sonarr] Invalid quality profile ID (${targetProfileId}) for collection ${collection.title}`,
          );
          return false;
        }

        if (sonarrMedia.qualityProfileId === targetProfileId) {
          return true;
        }

        sonarrMedia.qualityProfileId = targetProfileId;
        if (!(await sonarrApiClient.updateSeries(sonarrMedia))) {
          return false;
        }

        this.logger.log(
          `[Sonarr] Changed quality profile for show '${sonarrMedia.title}' to profile ID ${targetProfileId}`,
        );

        await sonarrApiClient.searchSeries(sonarrMedia.id);
        return true;
      }
    }

    return false;
  }

  /**
   * Repeats a show delete on the collection's additional Sonarr instances,
   * matched there by TVDB ID, never by the primary instance's series id, and
   * removed with the primary call's arguments. Best-effort: the primary delete
   * has already run, so a failing instance is logged and never fails it.
   */
  private async deleteFromAdditionalInstances(
    collection: Collection,
    tvdbId: number | undefined,
  ): Promise<void> {
    const settingsIds = additionalArrInstanceIds(collection);
    if (settingsIds.length === 0) {
      return;
    }

    if (!tvdbId) {
      this.logger.warn(
        `[Sonarr] Couldn't remove the show from the additional Sonarr servers: no TVDB ID is known for it`,
      );
      return;
    }

    for (const settingsId of settingsIds) {
      try {
        const sonarrApiClient =
          await this.servarrApi.getSonarrApiClient(settingsId);
        const series = await sonarrApiClient.getSeriesByTvdbId(tvdbId);

        if (series === undefined) {
          this.logger.warn(
            `[Sonarr] Couldn't reach additional Sonarr server ${settingsId} to remove show with TVDB ID ${tvdbId}`,
          );
          continue;
        }

        if (!series?.id) {
          this.logger.debug(
            `[Sonarr] Show with TVDB ID ${tvdbId} isn't in additional Sonarr server ${settingsId}; nothing to remove there`,
          );
          continue;
        }

        const downloadIds = this.settings.downloadClientConfigured()
          ? await sonarrApiClient.getDownloadIdsForSeries(series.id)
          : [];

        if (
          !(await sonarrApiClient.deleteShow(
            series.id,
            true,
            collection.listExclusions,
          ))
        ) {
          this.logger.warn(
            `[Sonarr] Couldn't remove show '${series.title}' from additional Sonarr server ${settingsId}`,
          );
          continue;
        }

        this.logger.log(
          `[Sonarr] Removed show '${series.title}' from additional Sonarr server ${settingsId}`,
        );
        await this.downloadClient.removeDownloads(downloadIds);
      } catch (error) {
        this.logger.warn(
          `[Sonarr] Couldn't remove show with TVDB ID ${tvdbId} from additional Sonarr server ${settingsId}`,
        );
        this.logger.debug(error);
      }
    }
  }

  /**
   * The torrents a season/episode delete fully covers: those whose every backed
   * episode is in the deleted set. A season/series pack also backs episodes that
   * are kept, so it is excluded. Keyed on Sonarr's episodeId - this is the only
   * safeguard for a lone pack, since removeDownloads' cross-seed guard protects
   * torrents that share a content path, not one torrent backing several wanted
   * episodes. Fails closed: returns [] whenever coverage cannot be proven.
   */
  private async resolveCoveredDownloadIds(
    sonarrApiClient: Awaited<ReturnType<ServarrService['getSonarrApiClient']>>,
    sonarrMedia: SonarrSeries,
    type: 'season' | 'episode',
    mediaData?: MediaItem,
    // The handler's once-resolved, fail-closed season number (#3415) - not
    // re-derived here so the guard cannot be bypassed by a future edit.
    seasonNumber?: number,
  ): Promise<string[]> {
    try {
      // The deleted set comes from Sonarr's episode list (what the delete acts
      // on), not history, so it matches the files actually removed.
      let deletedEpisodes: SonarrEpisode[];
      if (type === 'season') {
        if (seasonNumber === undefined || seasonNumber === null) {
          this.logger.debug(
            `[Sonarr] Skipping download cleanup for '${sonarrMedia.title}': season number could not be determined.`,
          );
          return [];
        }
        deletedEpisodes = await sonarrApiClient.getEpisodes(
          sonarrMedia.id,
          seasonNumber,
        );
      } else {
        const lookup = this.getEpisodeLookup(mediaData);
        if (!lookup || lookup.episodeNumbers.length === 0) {
          this.logger.debug(
            `[Sonarr] Skipping download cleanup for '${sonarrMedia.title}': episode(s) could not be identified (e.g. air-date only).`,
          );
          return [];
        }
        deletedEpisodes = await sonarrApiClient.getEpisodes(
          sonarrMedia.id,
          lookup.seasonNumber,
          lookup.episodeNumbers,
        );
      }

      const deletedEpisodeIds = new Set(deletedEpisodes.map((e) => e.id));
      if (deletedEpisodeIds.size === 0) {
        this.logger.debug(
          `[Sonarr] Skipping download cleanup for '${sonarrMedia.title}': no matching episodes resolved.`,
        );
        return [];
      }

      const history = await sonarrApiClient.getSeriesDownloadHistory(
        sonarrMedia.id,
      );
      if (history.length === 0) {
        this.logger.debug(
          `[Sonarr] Skipping download cleanup for '${sonarrMedia.title}': no download history found.`,
        );
        return [];
      }

      const episodesByHash = new Map<string, Set<number | undefined>>();
      for (const item of history) {
        let episodes = episodesByHash.get(item.hash);
        if (!episodes) {
          episodes = new Set();
          episodesByHash.set(item.hash, episodes);
        }
        episodes.add(item.episodeId);
      }

      const covered: string[] = [];
      for (const [hash, episodes] of episodesByHash) {
        const fullyCovered = [...episodes].every(
          (episodeId) =>
            episodeId !== undefined && deletedEpisodeIds.has(episodeId),
        );
        if (fullyCovered) {
          covered.push(hash);
        } else {
          this.logger.debug(
            `[Sonarr] Keeping download ${hash} for '${sonarrMedia.title}': it also backs episodes outside this delete.`,
          );
        }
      }

      return covered;
    } catch (error) {
      this.logger.debug(
        `[Sonarr] Download cleanup coverage check failed for '${sonarrMedia.title}'; skipping. ${error}`,
      );
      return [];
    }
  }

  /**
   * The fences the leftover-folder cleanup needs, read before the delete since
   * the episode files are consumed by it: the root folders it may act inside,
   * the file paths that prove the folder is the one just emptied, the other
   * series folders it must not touch, and - for a season - the folder itself.
   *
   * Every read here is uncached: these fence a filesystem delete, and a series
   * or a moved file that the cached snapshot predates would leave the fence
   * blind to it.
   *
   * The season folder is read from the episode files themselves - Sonarr's
   * season-folder naming is configurable, so it is never derived from the
   * season number. It stays undefined when the series has no season folders
   * (episodes live in the series root, shared across seasons) or when the
   * season's files do not all sit in one folder, which skips the cleanup.
   */
  private async collectCleanupInputs(
    sonarrApiClient: Awaited<ReturnType<ServarrService['getSonarrApiClient']>>,
    sonarrMedia: SonarrSeries,
    seasonNumber: number | undefined,
  ): Promise<SonarrCleanupInputs | undefined> {
    try {
      const [rootFolders, allSeries, episodeFiles] = await Promise.all([
        sonarrApiClient.getRootFolders({ fresh: true }),
        sonarrApiClient.getSeries(),
        sonarrApiClient.getEpisodeFiles(sonarrMedia.id),
      ]);

      // undefined = the listing failed, so what it would have fenced is
      // unknown - not "nothing". Skip rather than fence on a guess: an empty
      // deleted-file list drops the proof that this is the folder the delete
      // emptied, and an empty series list drops the fence that keeps the
      // cleanup off another tracked item's folder.
      if (episodeFiles === undefined || allSeries === undefined) {
        return undefined;
      }

      const isSeasonScope = seasonNumber !== undefined && seasonNumber !== null;
      const deletedFilePaths = episodeFiles
        .filter((file) => !isSeasonScope || file.seasonNumber === seasonNumber)
        .map((file) => file.path)
        .filter((p): p is string => !!p);
      if (deletedFilePaths.length === 0) {
        return undefined;
      }

      const seasonFolders = new Set(deletedFilePaths.map((p) => dirname(p)));

      return {
        fences: {
          rootFolderPaths: (rootFolders ?? [])
            .map((folder) => folder.path)
            .filter((p): p is string => !!p),
          deletedFilePaths,
          otherItemPaths: allSeries
            .filter((series) => series.id !== sonarrMedia.id)
            .map((series) => series.path)
            .filter((p): p is string => !!p),
        },
        seasonFolderPath:
          isSeasonScope && sonarrMedia.seasonFolder && seasonFolders.size === 1
            ? [...seasonFolders][0]
            : undefined,
      };
    } catch (error) {
      this.logger.debug(
        `[Sonarr] Couldn't resolve the leftover cleanup inputs: ${error}`,
      );
      return undefined;
    }
  }

  /**
   * Removes the folder the delete just stranded. Which folder that is comes
   * from the `leftoverCleanupScope` captured before the delete, so the option
   * the UI offered and the folder the handler removes cannot drift apart.
   */
  private async cleanupLeftoverFolder(
    scope: LeftoverCleanupScope | undefined,
    inputs: SonarrCleanupInputs | undefined,
    seriesFolderPath: string | undefined,
    label: string | undefined,
  ): Promise<void> {
    if (!inputs) {
      return;
    }

    switch (scope) {
      case 'series':
        await this.folderCleanup.cleanupAfterDelete({
          ...inputs.fences,
          folderPath: seriesFolderPath,
          scope,
          label,
        });
        return;
      case 'season':
        if (!inputs.seasonFolderPath) {
          return;
        }
        await this.folderCleanup.cleanupAfterDelete({
          ...inputs.fences,
          folderPath: inputs.seasonFolderPath,
          scope,
          parentPath: seriesFolderPath,
          label,
        });
        return;
      default:
        // 'movie' is Radarr's scope and undefined means nothing is stranded;
        // neither is reachable for a Sonarr collection type.
        return;
    }
  }

  private async matchSonarrEpisode(
    sonarrApiClient: Awaited<ReturnType<ServarrService['getSonarrApiClient']>>,
    sonarrMedia: SonarrSeries,
    mediaData: MediaItem,
    settingsId: number,
    libraryReads?: ArrLookupCache,
  ): Promise<SonarrEpisode | null | undefined> {
    // `undefined` when Sonarr couldn't be read, so the caller acts on no
    // episode rather than on the one the media server's numbers name, which
    // could be the wrong one. `null` when nothing matched.
    // Both lists are read once per batch. A file deleted earlier in the batch
    // can't match a later item's path, so a stale list is safe.
    const listEpisodes = () => sonarrApiClient.getEpisodes(sonarrMedia.id);
    const listEpisodeFiles = () =>
      sonarrApiClient.getEpisodeFiles(sonarrMedia.id);
    try {
      const episodes = await (libraryReads
        ? libraryReads.memoize(
            `sonarr:${settingsId}:episodes-all:${sonarrMedia.id}`,
            listEpisodes,
            (episodes) => episodes === undefined,
          )
        : listEpisodes());
      const episodeFiles = !mediaData.path
        ? []
        : await (libraryReads
            ? libraryReads.memoize(
                `sonarr:${settingsId}:episode-files:${sonarrMedia.id}`,
                listEpisodeFiles,
                (files) => files === undefined,
              )
            : listEpisodeFiles());
      if (episodes === undefined || episodeFiles === undefined) {
        return undefined;
      }
      return (
        findEpisodeForMediaItem(
          episodes,
          episodeFiles,
          mediaData,
          sonarrMedia.tvdbId,
        ) ?? null
      );
    } catch (error) {
      this.logger.debug(error);
      return undefined;
    }
  }

  private getEpisodeLookup(mediaData?: MediaItem):
    | {
        seasonNumber: number;
        episodeNumbers: number[];
        airDate?: Date;
      }
    | undefined {
    if (mediaData?.parentIndex === undefined) {
      return undefined;
    }

    if (mediaData.index !== undefined) {
      return {
        seasonNumber: mediaData.parentIndex,
        episodeNumbers: [mediaData.index],
      };
    }

    if (mediaData.originallyAvailableAt) {
      return {
        seasonNumber: mediaData.parentIndex,
        episodeNumbers: [],
        airDate: mediaData.originallyAvailableAt,
      };
    }

    return undefined;
  }

  private getEpisodeLogLabel(mediaData?: MediaItem): string {
    if (mediaData?.index !== undefined) {
      return `episode ${mediaData.index}`;
    }

    if (mediaData?.originallyAvailableAt) {
      return `episode airing ${
        mediaData.originallyAvailableAt.toISOString().split('T')[0]
      }`;
    }

    return 'episode';
  }

  private async deleteShowIfEmpty(
    sonarrApiClient: Awaited<ReturnType<ServarrService['getSonarrApiClient']>>,
    lookupCandidate: { providerKey: string; id: number },
    tmdbId: number | undefined,
    removedSeasonNumber: number | undefined,
    listExclusions: boolean | undefined,
  ): Promise<boolean> {
    const series = await this.refetchSeries(sonarrApiClient, lookupCandidate);

    if (!series?.id) {
      this.logger.debug(
        `[Sonarr] Skipping empty-show cleanup: series refetch returned no result for ${lookupCandidate.providerKey} id ${lookupCandidate.id}`,
      );
      return false;
    }

    if (!this.isShowEmpty(series, 'files')) {
      this.logger.debug(
        `[Sonarr] Show '${series.title}' still has ${series.statistics?.episodeFileCount ?? 0} episode file(s) - skipping show deletion`,
      );
      return false;
    }

    const requestServices = [
      { label: 'Seerr', api: this.seerrApi },
      { label: 'Ombi', api: this.ombiApi },
    ].filter(({ api }) => api.isConfigured());
    const hasRequestCheckInputs =
      tmdbId !== undefined && removedSeasonNumber !== undefined;

    if (requestServices.length > 0 && hasRequestCheckInputs) {
      // The stored id is another title's once the item was matched anew.
      // Sonarr names the show it would delete.
      const checks = requestServices.flatMap((service) =>
        [...new Set([tmdbId, series.tmdbId || tmdbId])].map((id) => ({
          ...service,
          id,
        })),
      );
      for (const { label, api, id } of checks) {
        const hasRemainingRequests = await api.hasRemainingSeasonRequests(
          id,
          removedSeasonNumber,
        );

        if (hasRemainingRequests === true) {
          this.logger.debug(
            `[Sonarr] Show '${series.title}' has other active ${label} season requests - skipping show deletion`,
          );
          return false;
        }

        if (hasRemainingRequests === undefined) {
          this.logger.debug(
            `[Sonarr] Show '${series.title}' ${label} state could not be determined - skipping show deletion`,
          );
          return false;
        }
      }

      if (
        !(await sonarrApiClient.deleteShow(series.id, true, listExclusions))
      ) {
        return false;
      }
      this.logger.log(
        `[Sonarr] Show '${series.title}' has no files and no remaining season requests - deleted from Sonarr`,
      );
      return true;
    }

    // No request-service fallback. The file gate above already proved the show has no
    // episode files; `ended` confirms no further episodes are coming. We do
    // NOT additionally require every season to be unmonitored: Sonarr carries
    // every TVDB season on the series, including ones the user never
    // downloaded, and those stay monitored forever - which would block
    // deletion of a genuinely empty, ended show indefinitely (issue #2757 /
    // #2891: e.g. a show where the user only ever had seasons 1-4).
    if (series.status !== 'ended') {
      this.logger.debug(
        `[Sonarr] Show '${series.title}' has no episode files but is not ended (status=${series.status}) - skipping show deletion`,
      );
      return false;
    }

    if (!(await sonarrApiClient.deleteShow(series.id, true, listExclusions))) {
      return false;
    }
    this.logger.log(
      `[Sonarr] Show '${series.title}' is ended with no episode files remaining - deleted from Sonarr`,
    );
    return true;
  }

  private async unmonitorShowIfEmptyAndEnded(
    sonarrApiClient: Awaited<ReturnType<ServarrService['getSonarrApiClient']>>,
    lookupCandidate: { providerKey: string; id: number },
  ): Promise<void> {
    const series = await this.refetchSeries(sonarrApiClient, lookupCandidate);

    if (!series) {
      this.logger.debug(
        `[Sonarr] Skipping empty-show unmonitor: series refetch returned no result for ${lookupCandidate.providerKey} id ${lookupCandidate.id}`,
      );
      return;
    }

    if (!this.isShowEmptyAndEnded(series, 'monitored')) {
      this.logger.debug(
        `[Sonarr] Show '${series.title}' is not ended or still has monitored seasons with files (status=${series.status}) - skipping show unmonitor`,
      );
      return;
    }

    series.monitored = false;
    await sonarrApiClient.updateSeries(series);
    this.logger.log(
      `[Sonarr] Show '${series.title}' is ended with no monitored seasons holding files - unmonitored show`,
    );
  }

  private async refetchSeries(
    sonarrApiClient: Awaited<ReturnType<ServarrService['getSonarrApiClient']>>,
    lookupCandidate: { providerKey: string; id: number },
  ): Promise<SonarrSeries | undefined> {
    switch (lookupCandidate.providerKey) {
      case 'tvdb':
        return sonarrApiClient.getSeriesByTvdbId(lookupCandidate.id);
      default:
        return undefined;
    }
  }

  private isShowEmptyAndEnded(
    series: SonarrSeries,
    mode: 'files' | 'monitored',
  ): boolean {
    return series.status === 'ended' && this.isShowEmpty(series, mode);
  }

  private isShowEmpty(
    series: SonarrSeries,
    mode: 'files' | 'monitored',
  ): boolean {
    if (mode === 'files') {
      return (series.statistics?.episodeFileCount ?? 0) === 0;
    }

    // 'monitored': the show counts as empty once no season is still both
    // monitored AND holding files. Seasons the user never downloaded stay
    // monitored on the series object indefinitely (Sonarr carries every TVDB
    // season) and have zero files - they must not count as monitored content,
    // or a genuinely finished show could never be unmonitored (#2757 / #2891).
    //
    // A monitored season is only treated as empty when Sonarr *explicitly*
    // reports zero files. season.statistics is optional; if it's absent the
    // file count is unknown, so the season is treated as still having content
    // (conservative - never unmonitor a show on an assumption).
    return series.seasons.every(
      (season) =>
        !season.monitored || season.statistics?.episodeFileCount === 0,
    );
  }
}
