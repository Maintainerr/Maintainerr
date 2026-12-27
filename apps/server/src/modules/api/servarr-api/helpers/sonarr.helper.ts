import { MediaItem } from '@maintainerr/contracts';
import { assertApiKey, connectionTestConfig } from '../../lib/connectionTest';
import { MaintainerrLogger } from '../../../logging/logs.service';
import { SLOW_INSTANCE_TIMEOUT_MS } from '../../lib/httpTimeouts';
import { ServarrApi } from '../common/servarr-api.service';
import {
  DownloadHistoryItem,
  SonarrEpisode,
  SonarrEpisodeFile,
  SonarrInfo,
  SonarrSeries,
} from '../interfaces/sonarr.interface';

/**
 * The one Sonarr episode the item's TVDB episode id names. A media server can
 * number an episode differently from Sonarr (#3819), so the id finds it
 * wherever Sonarr files it. A legacy Plex agent files the series id under the
 * episode, which is ignored.
 */
const findEpisodeByTvdbId = (
  episodes: SonarrEpisode[],
  item: MediaItem,
  seriesTvdbId: number,
): SonarrEpisode | undefined => {
  const ids = (item.providerIds?.tvdb ?? [])
    .map(Number)
    .filter((id) => id > 0 && id !== seriesTvdbId);
  const matches = episodes.filter((episode) => ids.includes(episode.tvdbId));
  return matches.length === 1 ? matches[0] : undefined;
};

// Forward slashes and composed Unicode on both sides: a Windows server reports
// backslashes, and macOS can hand one side a decomposed file name.
const toComparablePath = (path: string): string =>
  path.split('\\').join('/').normalize('NFC');

const fileNameOf = (path: string): string =>
  path.slice(path.lastIndexOf('/') + 1);

type EpisodeFileIndex = Map<
  string,
  { file: SonarrEpisodeFile; path: string }[]
>;

// Every episode of a series is matched against one memoized file list, so the
// list is indexed by file name once rather than normalized again per item.
const episodeFileIndexes = new WeakMap<SonarrEpisodeFile[], EpisodeFileIndex>();

const indexEpisodeFiles = (
  episodeFiles: SonarrEpisodeFile[],
): EpisodeFileIndex => {
  let index = episodeFileIndexes.get(episodeFiles);
  if (index) {
    return index;
  }

  index = new Map();
  for (const file of episodeFiles) {
    if (!file.relativePath) {
      continue;
    }
    const path = `/${toComparablePath(file.relativePath)}`;
    const name = fileNameOf(path);
    const entries = index.get(name);
    if (entries) {
      entries.push({ file, path });
    } else {
      index.set(name, [{ file, path }]);
    }
  }
  episodeFileIndexes.set(episodeFiles, index);
  return index;
};

/**
 * The one Sonarr episode whose file the item plays. The media server mounts
 * the library at its own root, so its path is matched on the end Sonarr's
 * series-relative path covers. A file holding several episodes names none.
 */
const findEpisodeByFilePath = (
  episodes: SonarrEpisode[],
  episodeFiles: SonarrEpisodeFile[],
  item: MediaItem,
): SonarrEpisode | undefined => {
  if (!item.path) {
    return undefined;
  }

  const itemPath = toComparablePath(item.path);
  const files = (
    indexEpisodeFiles(episodeFiles).get(fileNameOf(itemPath)) ?? []
  ).filter(({ path }) => itemPath.endsWith(path));
  if (files.length !== 1) {
    return undefined;
  }

  const matches = episodes.filter(
    (episode) => episode.episodeFileId === files[0].file.id,
  );
  return matches.length === 1 ? matches[0] : undefined;
};

// An item without an episode number takes the air-date fallback instead.
const hasTvdbEpisodeIdentity = (item: MediaItem): boolean =>
  item.index !== undefined && Boolean(item.providerIds?.tvdb?.length);

/**
 * Whether the item carries anything `findEpisodeForMediaItem` can match on,
 * so a caller can skip the Sonarr reads when it does not.
 */
export const hasSonarrEpisodeIdentity = (item: MediaItem): boolean =>
  Boolean(item.path) || hasTvdbEpisodeIdentity(item);

/**
 * Whether a show names an id Sonarr can know. A placeholder such as "0" or
 * "tt0000000" is none.
 */
export const hasSonarrSeriesIdentity = (show: MediaItem): boolean => {
  const { tvdb = [], tmdb = [], imdb = [] } = show.providerIds ?? {};
  const isId = (id: string) => Number.isInteger(Number(id)) && Number(id) > 0;
  const isImdbId = (id: string) =>
    id.startsWith('tt') &&
    [...id.slice(2)].every((c) => c >= '0' && c <= '9') &&
    isId(id.slice(2));

  return (
    [...tvdb, ...tmdb].some(isId) ||
    imdb.some((id) => isImdbId(id.trim().toLowerCase()))
  );
};

/**
 * The Sonarr episode a media server item stands for: the one its file holds,
 * otherwise, for a numbered item, the one its TVDB episode id names.
 */
export const findEpisodeForMediaItem = (
  episodes: SonarrEpisode[],
  episodeFiles: SonarrEpisodeFile[],
  item: MediaItem,
  seriesTvdbId: number,
): SonarrEpisode | undefined =>
  findEpisodeByFilePath(episodes, episodeFiles, item) ??
  (hasTvdbEpisodeIdentity(item)
    ? findEpisodeByTvdbId(episodes, item, seriesTvdbId)
    : undefined);

export class SonarrApi extends ServarrApi<{
  seriesId: number;
  episodeId: number;
}> {
  constructor(
    {
      url,
      apiKey,
      cacheName,
    }: {
      url: string;
      apiKey: string;
      cacheName?: string;
    },
    protected readonly logger: MaintainerrLogger,
  ) {
    super({ url, apiKey, cacheName }, logger);
    this.logger.setContext(SonarrApi.name);
  }

  /**
   * Every tracked series. Uncached: the filesystem-delete fence must see a
   * series added since the last read; the id fallback memoizes it per run
   * or batch itself.
   */
  public async getSeries(): Promise<SonarrSeries[]> {
    try {
      const response = await this.getWithoutCache<SonarrSeries[]>('/series', {
        timeout: SLOW_INSTANCE_TIMEOUT_MS,
      });

      return response;
    } catch (error) {
      this.logger.warn('Failed to retrieve series');
      this.logger.debug(error);
    }
  }

  /**
   * Use fresh reads for actions so file ids cannot come from rule evaluation's
   * cached episode list.
   */
  public async getEpisodes(
    seriesID: number,
    seasonNumber?: number,
    episodeNumbers?: number[],
    options?: { fresh?: boolean },
  ): Promise<SonarrEpisode[]> {
    try {
      const response = await this.fetchEpisodes(
        seriesID,
        seasonNumber,
        options?.fresh,
      );

      if (episodeNumbers !== undefined) {
        const validEpisodeNumbers =
          this.filterDefinedEpisodeNumbers(episodeNumbers);

        return validEpisodeNumbers.length
          ? response.filter((el) =>
              validEpisodeNumbers.includes(el.episodeNumber),
            )
          : [];
      }

      return response;
    } catch (error) {
      const errorMessage =
        error instanceof Error ? error.message : String(error);

      this.logger.warn(
        `Failed to retrieve show ${seriesID}'s episodes ${this.formatEpisodeLookup(episodeNumbers)}: ${errorMessage}`,
      );
      this.logger.debug(error);
      throw error;
    }
  }
  /**
   * The series' episode files, each carrying its `seasonNumber` and on-disk
   * `path`. Uncached, and the Sonarr counterpart of {@link RadarrApi.getMovieFiles}:
   * callers read it right before deleting those files, so a stale snapshot
   * would point at paths that have since moved. Returns undefined when the
   * listing itself failed, which callers must treat as "unknown", not "none".
   */
  public async getEpisodeFiles(
    seriesId: number,
  ): Promise<SonarrEpisodeFile[] | undefined> {
    return this.getWithoutCache<SonarrEpisodeFile[]>(
      `/episodefile?seriesId=${seriesId}`,
      { timeout: SLOW_INSTANCE_TIMEOUT_MS },
    );
  }

  public async getEpisodeFile(
    episodeFileId: number,
  ): Promise<SonarrEpisodeFile> {
    try {
      const response = await this.get<SonarrEpisodeFile>(
        `/episodefile/${episodeFileId}`,
      );

      return response;
    } catch (error) {
      this.logger.warn(`Failed to retrieve episode file id ${episodeFileId}`);
      this.logger.debug(error);
    }
  }

  public async getSeriesByTitle(title: string): Promise<SonarrSeries[]> {
    try {
      const response = await this.get<SonarrSeries[]>('/series/lookup', {
        params: {
          term: title,
        },
      });

      if (!response[0]) {
        this.logger.warn(`Series not found`);
      }

      return response;
    } catch (error) {
      this.logger.warn(`Error retrieving series by series title '${title}'`);
      this.logger.debug(error);
    }
  }

  // Intentionally uncached: this endpoint is read straight after mutations
  // (unmonitor + file deletes) by the empty-show cleanup, and also drives
  // rule evaluation - both need Sonarr's current truth, not a snapshot that
  // can be up to DEFAULT_TTL stale (see issue #2757 / #2891).
  // Returns `null` when Sonarr confirms the series isn't tracked (empty
  // response) and `undefined` when the lookup itself failed (transport, auth,
  // 5xx). Callers must keep these distinct: a confirmed miss is safe to fall
  // back from, a failure must fail closed so a transient Sonarr outage can't
  // silently change rule evaluation.
  public async getSeriesByTvdbId(
    id: number,
  ): Promise<SonarrSeries | null | undefined> {
    try {
      const response = await this.getWithoutCache<SonarrSeries[]>(
        `/series?tvdbId=${id}`,
        { timeout: SLOW_INSTANCE_TIMEOUT_MS },
      );

      // getWithoutCache swallows transport/auth/5xx into `undefined` (it never
      // throws), so the catch below can't see those failures. Distinguish them
      // here and fail closed (undefined), rather than letting the empty check
      // collapse a transient outage into `null` ("not tracked"). (#3125)
      if (response === undefined) {
        this.logger.warn(`Error retrieving show by tvdb ID ${id}`);
        return undefined;
      }

      if (!response[0]) {
        // Not an error: #3125 made "not tracked" a normal outcome, and an
        // exclusion tag fans out over every instance, so most answer this.
        this.logger.debug(`Could not retrieve show by tvdb ID ${id}`);
        return null;
      }

      return response[0];
    } catch (error) {
      this.logger.warn(`Error retrieving show by tvdb ID ${id}`);
      this.logger.debug(error);
      return undefined;
    }
  }

  public async updateSeries(series: SonarrSeries): Promise<boolean> {
    return this.runPut('series', JSON.stringify(series));
  }

  /**
   * Add or remove a single tag on a batch of series via the series editor.
   * `applyTags: 'add' | 'remove'` only - never 'replace', which would wipe every
   * other tag the user has on those series. Best-effort: returns false on failure
   * (callers treat tagging as non-fatal). No-ops on an empty id list. Sonarr tags
   * are series-level; there is no per-season tag.
   */
  public async setSeriesTags(
    seriesIds: number[],
    tagId: number,
    mode: 'add' | 'remove',
  ): Promise<boolean> {
    if (seriesIds.length === 0) {
      return true;
    }

    return this.runPut(
      'series/editor',
      JSON.stringify({ seriesIds, tags: [tagId], applyTags: mode }),
    );
  }

  public async searchSeries(seriesId: number): Promise<void> {
    this.logger.log(
      `Executing series search command for seriesId ${seriesId}.`,
    );

    try {
      await this.runCommand('SeriesSearch', { seriesId });
    } catch (error) {
      this.logger.log(
        `Something went wrong while executing Sonarr series search for series Id ${seriesId}`,
      );
      this.logger.debug(error);
    }
  }

  /**
   * The distinct torrent infohashes that produced this series' files, for a
   * whole-show delete. Derived from the same grab/import-filtered history as the
   * coverage path, so a torrent that only ever failed for this series isn't
   * removed.
   */
  public async getDownloadIdsForSeries(seriesId: number): Promise<string[]> {
    const history = await this.getSeriesDownloadHistory(seriesId);
    return [...new Set(history.map((item) => item.hash))];
  }

  /**
   * Per-torrent episode coverage from a series' Sonarr history: one item per
   * grab/import event, giving the torrent infohash and the episode it backed.
   * Used by season/episode deletes to remove only torrents whose every backed
   * episode is being deleted. Never throws (returns [] on failure).
   */
  public async getSeriesDownloadHistory(
    seriesId: number,
  ): Promise<DownloadHistoryItem[]> {
    const records = await this.getHistoryRecords(
      `/history/series?seriesId=${seriesId}`,
    );

    const items: DownloadHistoryItem[] = [];
    for (const record of records) {
      const hash = this.downloadProducingHash(record);
      if (hash) {
        items.push({ hash, episodeId: record.episodeId });
      }
    }

    return items;
  }

  public async deleteShow(
    seriesId: number | string,
    deleteFiles = true,
    importListExclusion = false,
  ): Promise<boolean> {
    this.logger.log(`Deleting show with ID ${seriesId} from Sonarr.`);
    try {
      return await this.runDelete(
        `series/${seriesId}?deleteFiles=${deleteFiles}&addImportListExclusion=${importListExclusion}`,
      );
    } catch (error) {
      this.logger.log(
        `Couldn't delete show by ID ${seriesId}. Does it exist in Sonarr?`,
      );
      this.logger.debug(error);
      return false;
    }
  }

  public async UnmonitorDeleteEpisodes(
    seriesId: number,
    seasonNumber: number,
    episodeIds: number[],
    deleteFiles = true,
    airDate?: string | Date,
  ): Promise<boolean> {
    // Without a season number the episode read below drops its season filter,
    // so an episode number would match - and delete - that episode in every
    // season of the show. Same widening as #3415, one scope down.
    if (!Number.isInteger(seasonNumber)) {
      this.logger.warn(
        `Couldn't remove/unmonitor episodes for series ID ${seriesId}: no valid season number was provided.`,
      );
      return false;
    }

    const validEpisodeIds = this.filterDefinedEpisodeNumbers(episodeIds);

    if (!validEpisodeIds.length && !airDate) {
      this.logger.warn(
        `Couldn't remove/unmonitor episodes for series ID ${seriesId}: no episode identifier was provided.`,
      );
      return false;
    }

    try {
      const episodes = await this.getEpisodes(
        seriesId,
        seasonNumber,
        undefined,
        {
          fresh: true,
        },
      );

      const matchedEpisodes = this.findEpisodesForAction(
        episodes,
        validEpisodeIds,
        airDate,
      );

      if (!matchedEpisodes.length) {
        this.logger.warn(
          `Couldn't remove/unmonitor episodes for series ID ${seriesId}: no matching episodes found for ${this.formatEpisodeLookup(validEpisodeIds, airDate)}.`,
        );
        return false;
      }

      // A file can hold several episodes. Deleting it leaves all of them
      // without it, so each is unmonitored, or Sonarr fetches the file again.
      const fileIds = new Set(
        matchedEpisodes.map((e) => e.episodeFileId).filter(Boolean),
      );
      const targets = deleteFiles
        ? episodes.filter(
            (e) => matchedEpisodes.includes(e) || fileIds.has(e.episodeFileId),
          )
        : matchedEpisodes;

      this.logger.log(
        `${!deleteFiles ? 'Unmonitoring' : 'Deleting'} ${
          targets.length
        } episode(s) from show with ID ${seriesId} from Sonarr.`,
      );

      // Every episode is unmonitored before any file goes, and a file goes
      // only once all of its episodes are confirmed: one still monitored
      // would fetch it again (#3228).
      let success = true;
      const keptFileIds = new Set<number>();
      const confirmedFileIds = new Set<number>();
      for (const e of targets) {
        const unmonitored = await this.unmonitorEpisode(e, deleteFiles);
        if (!unmonitored) {
          success = false;
          keptFileIds.add(e.episodeFileId);
        } else if (unmonitored.episodeFileId) {
          confirmedFileIds.add(unmonitored.episodeFileId);
        }
      }

      if (deleteFiles) {
        for (const fileId of confirmedFileIds) {
          if (!keptFileIds.has(fileId)) {
            success =
              (await this.runDelete(`episodefile/${fileId}`)) && success;
          }
        }
      }

      return success;
    } catch (error) {
      this.logger.warn(
        `Couldn't remove/unmonitor episodes: ${this.formatEpisodeLookup(validEpisodeIds, airDate)} for series ID: ${seriesId}`,
      );
      this.logger.debug(error);
      return false;
    }
  }

  /**
   * @param type the scope to act on: `all` seasons, only the seasons holding
   *   files (`existing`), or a single season number. Required - there is no
   *   whole-show default, since an unresolved season number reaching here as
   *   `undefined` matched no season branch below yet still fell into the
   *   "delete every episode file" arm of the delete loop (#3415).
   */
  public async unmonitorSeasons(
    seriesId: number | string,
    type: 'all' | number | 'existing',
    deleteFiles = true,
    forceExisting = false,
  ): Promise<SonarrSeries | undefined> {
    if (type !== 'all' && type !== 'existing' && !Number.isInteger(type)) {
      this.logger.warn(
        `Couldn't unmonitor/delete seasons for series ID ${seriesId}: '${type}' is not a valid season scope. No action was taken.`,
      );
      return undefined;
    }

    try {
      const data: SonarrSeries = (await this.axios.get(`series/${seriesId}`))
        .data;

      const episodes = await this.getEpisodes(+seriesId, undefined, undefined, {
        fresh: true,
      });
      if (!Array.isArray(episodes)) {
        this.logger.warn(
          `Could not list series ${seriesId}'s episodes; no action was taken.`,
        );
        return undefined;
      }
      let success = true;

      data.seasons = await Promise.all(
        data.seasons.map(async (s) => {
          if (type === 'all') {
            s.monitored = false;
          } else if (
            type === 'existing' ||
            (forceExisting && type === s.seasonNumber)
          ) {
            for (const e of episodes) {
              if (e.seasonNumber === s.seasonNumber && e.episodeFileId) {
                success = !!(await this.unmonitorEpisode(e, false)) && success;
              }
            }
          } else if (typeof type === 'number') {
            if (s.seasonNumber === type) {
              s.monitored = false;
            }
          }
          return s;
        }),
      );
      success = (await this.runPut(`series/`, JSON.stringify(data))) && success;

      // Skip the file deletes when an unmonitor failed: the content may still
      // be monitored and Sonarr would re-download it (#3228). The action
      // reports failure and is retried next run.
      let deletedFileCount = 0;
      if (deleteFiles && success) {
        const attemptedFileIds = new Set<number>();
        for (const e of episodes) {
          if (!e.episodeFileId) {
            continue;
          }
          if (typeof type === 'number' && e.seasonNumber !== type) {
            continue;
          }
          // A file can hold several episodes: delete it once.
          if (attemptedFileIds.has(e.episodeFileId)) {
            continue;
          }
          attemptedFileIds.add(e.episodeFileId);
          if (await this.runDelete(`episodefile/${e.episodeFileId}`)) {
            deletedFileCount++;
          } else {
            success = false;
          }
        }
      }

      if (!success) {
        return undefined;
      }

      this.logger.log(
        `Unmonitored ${
          typeof type === 'number' ? `season ${type}` : 'seasons'
        } from Sonarr show with ID ${seriesId}${
          !deleteFiles
            ? ''
            : deletedFileCount > 0
              ? ` and removed ${deletedFileCount} episode file(s)`
              : '; it had no episode files to remove'
        }`,
      );

      return data;
    } catch (error) {
      this.logger.log(
        `Couldn't unmonitor/delete seasons for series ID ${seriesId}. Does it exist in Sonarr?`,
      );
      this.logger.debug(error);
      return undefined;
    }
  }

  public async info(): Promise<SonarrInfo> {
    assertApiKey(this.axios.defaults.params?.apikey);
    return (
      await this.axios.get<SonarrInfo>('system/status', connectionTestConfig())
    ).data;
  }

  /**
   * Unmonitors the episode. Resolves to it, re-read when the PUT's outcome was
   * unknown, or to undefined when Sonarr may still be monitoring it.
   */
  private async unmonitorEpisode(
    episode: SonarrEpisode,
    deleteFiles: boolean,
  ): Promise<SonarrEpisode | undefined> {
    if (
      await this.runPut(
        `episode/${episode.id}`,
        JSON.stringify({ ...episode, monitored: false }),
      )
    ) {
      return episode;
    }

    // A slow PUT can time out client-side even though Sonarr applied it
    // (#3228): re-read the live state before deciding. Fail closed -
    // deleting a still-monitored episode's file would trigger a re-download.
    const live = await this.getWithoutCache<SonarrEpisode>(
      `/episode/${episode.id}`,
      { timeout: SLOW_INSTANCE_TIMEOUT_MS },
    );

    if (live?.monitored !== false) {
      this.logger.warn(
        `Could not confirm episode ${episode.id} was unmonitored${
          deleteFiles ? '; leaving its file in place' : ''
        }.`,
      );
      return undefined;
    }

    return live;
  }

  private normalizeAirDate(airDate?: string | Date): string | undefined {
    if (!airDate) {
      return undefined;
    }

    if (airDate instanceof Date) {
      return Number.isNaN(airDate.getTime())
        ? undefined
        : airDate.toISOString().split('T')[0];
    }

    return airDate.split('T')[0];
  }

  private formatEpisodeLookup(
    episodeIds?: number[],
    airDate?: string | Date,
  ): string {
    const validEpisodeIds = this.filterDefinedEpisodeNumbers(episodeIds);

    if (validEpisodeIds.length) {
      return validEpisodeIds.join(', ');
    }

    return this.normalizeAirDate(airDate) ?? '';
  }

  private async fetchEpisodes(
    seriesID: number,
    seasonNumber?: number,
    fresh = false,
  ): Promise<SonarrEpisode[]> {
    const path = `/episode?seriesId=${seriesID}${
      seasonNumber !== undefined ? `&seasonNumber=${seasonNumber}` : ''
    }`;

    return fresh
      ? this.getWithoutCache<SonarrEpisode[]>(path, {
          timeout: SLOW_INSTANCE_TIMEOUT_MS,
        })
      : this.get<SonarrEpisode[]>(path);
  }

  private findEpisodesForAction(
    episodes: SonarrEpisode[],
    episodeIds: number[],
    airDate?: string | Date,
  ): SonarrEpisode[] {
    if (episodeIds.length) {
      return episodes.filter((episode) =>
        episodeIds.includes(episode.episodeNumber),
      );
    }

    const normalizedAirDate = this.normalizeAirDate(airDate);

    return normalizedAirDate
      ? episodes.filter((episode) => episode.airDate === normalizedAirDate)
      : [];
  }

  private filterDefinedEpisodeNumbers(episodeIds?: number[]): number[] {
    return (
      episodeIds?.filter(
        (episodeId): episodeId is number => episodeId !== undefined,
      ) ?? []
    );
  }
}
