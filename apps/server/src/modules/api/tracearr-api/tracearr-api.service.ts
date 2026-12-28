import {
  BasicResponseDto,
  MediaItem,
  MediaWatchStats,
  MINIMUM_TRACEARR_VERSION,
  stripTrailingSlashes,
  TracearrServer,
  TracearrHistoryItem,
  TracearrItemHistoryRow,
  tracearrItemHistoryPageSchema,
  tracearrHistoryPageSchema,
  tracearrMediaChildrenSchema,
  tracearrMediaSchema,
  tracearrRecentlyAddedPageSchema,
  TracearrServersResponse,
  tracearrServersResponseSchema,
  tracearrUsersPageSchema,
} from '@maintainerr/contracts';
import { BadGatewayException, Injectable } from '@nestjs/common';
import { isAxiosError } from 'axios';
import { assertApiKey, connectionTestConfig } from '../lib/connectionTest';
import { SettingsDataService } from '../../settings/settings-data.service';
import { resolveDescendants } from '../media-server/context-action.util';
import { MediaServerFactory } from '../media-server/media-server.factory';
import {
  formatConnectionFailureMessage,
  logConnectionTestError,
} from '../../../utils/connection-error';
import {
  MaintainerrLogger,
  MaintainerrLoggerFactory,
} from '../../logging/logs.service';
import cacheManager from '../lib/cache';
import {
  TRACEARR_CACHE_ID,
  TRACEARR_HISTORY_CACHE_KEY,
  TRACEARR_HISTORY_MAX_RECORDS,
  TRACEARR_ITEM_HISTORY_MAX_PAGES,
  TRACEARR_ITEM_SERVER_RETRY_MS,
  TRACEARR_PAGE_SIZE,
  TRACEARR_SERVER_MATCH_THRESHOLD,
  TRACEARR_SERVER_PROBE_MINIMUM,
  TRACEARR_SERVER_PROBE_SIZE,
  TRACEARR_SORT_HISTORY_MAX_AGE_MS,
} from './tracearr-api.constants';
import { TracearrApi } from './helpers/tracearr-api.helper';

// Tracearr truncates the media server's added date to milliseconds, so the two
// only agree to the second.
const sameSecond = (left: Date | undefined, right: number): boolean =>
  left != null &&
  !Number.isNaN(right) &&
  Math.floor(left.getTime() / 1000) === Math.floor(right / 1000);

/**
 * The plays of a show that belong to this show, or to this season of it.
 * Undefined when the item cannot be placed: a season is told apart by its show
 * and its number, and one without either must not read as unwatched. Tracearr
 * does not get the number of every play on Jellyfin; the season's id then does.
 */
export const keepPlaysOfShowOrSeason = <
  T extends Pick<
    TracearrHistoryItem,
    'grandparent_rating_key' | 'season_number'
  > &
    Partial<Pick<TracearrHistoryItem, 'parent_rating_key'>>,
>(
  plays: T[],
  item: MediaItem,
): T[] | undefined => {
  const showRatingKey = item.type === 'show' ? item.id : item.parentId;
  if (!showRatingKey || (item.type === 'season' && item.index === undefined)) {
    return undefined;
  }

  return plays.filter(
    (play) =>
      play.grandparent_rating_key === showRatingKey &&
      (item.type === 'show' ||
        (play.season_number === null
          ? play.parent_rating_key === item.id
          : play.season_number === item.index)),
  );
};

const MOVIE_ID_PROVIDERS = ['imdb', 'tmdb', 'tvdb'] as const;

const movieTitleKey = (title: string): string => `title:${title.toLowerCase()}`;

type MovieIdProvider = (typeof MOVIE_ID_PROVIDERS)[number];

const getMovieIds = (
  read: (provider: MovieIdProvider) => (string | number | null | undefined)[],
): string[] =>
  MOVIE_ID_PROVIDERS.flatMap((provider) =>
    read(provider)
      .map((id) => (provider === 'imdb' ? id : Number(id)))
      .filter(Boolean)
      .map((id) => `${provider}:${id}`),
  );

const getPlayedIds = (plays: TracearrHistoryItem[]): string[] =>
  getMovieIds((provider) => plays.map((play) => play[`${provider}_id`]));

const hasProviderOf = (ids: string[], otherId: string): boolean =>
  ids.some((id) => id.split(':', 1)[0] === otherId.split(':', 1)[0]);

/** Only when a provider names both, and no provider gives both the same id. */
const isOtherMovie = (ids: string[], otherIds: string[]): boolean =>
  otherIds.some((id) => hasProviderOf(ids, id)) &&
  !otherIds.some((id) => ids.includes(id));

/**
 * The media server's ids, and for a provider it has none for, the ids on the
 * movie's own plays that were not recorded as another movie's.
 */
const getCurrentIds = (
  movie: MediaItem,
  ownPlays: TracearrHistoryItem[],
): string[] => {
  const listedIds = getMovieIds(
    (provider) => movie.providerIds?.[provider] ?? [],
  );
  const addedIds = ownPlays
    .map((play) => getPlayedIds([play]))
    .filter((playedIds) => !isOtherMovie(listedIds, playedIds))
    .flat()
    .filter((id) => !hasProviderOf(listedIds, id));

  return [...new Set([...listedIds, ...addedIds])];
};

/**
 * A play of each other copy of this movie. Matched by provider id, or by title
 * unless their ids differ, as a play can predate Tracearr knowing them: reason
 * to doubt a value, never to count the play.
 */
export const findPlaysOfOtherCopies = (
  historyIndex: TracearrHistoryIndex,
  movie: MediaItem,
): TracearrHistoryItem[] => {
  const ids = getCurrentIds(
    movie,
    historyIndex.rowsByRatingKey.get(movie.id) ?? [],
  );
  const playByCopy = new Map(
    [...ids, movieTitleKey(movie.title)]
      .flatMap((key) => historyIndex.rowsByMovie.get(key) ?? [])
      .map((play) => [play.rating_key ?? play.id, play]),
  );
  playByCopy.delete(movie.id);

  return [...playByCopy.values()].filter(
    (play) =>
      !isOtherMovie(
        ids,
        getPlayedIds(
          historyIndex.rowsByRatingKey.get(play.rating_key ?? '') ?? [play],
        ),
      ),
  );
};

/** Undefined when the item cannot be placed, see keepPlaysOfShowOrSeason. */
export const getPlaysOfItem = (
  historyIndex: TracearrHistoryIndex,
  item: MediaItem,
): TracearrHistoryItem[] | undefined => {
  if (item.type === 'movie' || item.type === 'episode') {
    return historyIndex.rowsByRatingKey.get(item.id) ?? [];
  }

  const showRatingKey = item.type === 'show' ? item.id : item.parentId;
  return keepPlaysOfShowOrSeason(
    historyIndex.rowsByShowRatingKey.get(showRatingKey ?? '') ?? [],
    item,
  );
};

/** Plays that may be of this season: Tracearr knows neither number nor id. */
export const getPlaysWithoutSeason = (
  historyIndex: TracearrHistoryIndex,
  item: MediaItem,
): TracearrHistoryItem[] =>
  item.type === 'season'
    ? (historyIndex.rowsByShowRatingKey.get(item.parentId ?? '') ?? []).filter(
        (play) =>
          play.season_number === null && play.parent_rating_key === null,
      )
    : [];

export const isBeforeHistoryCoverage = (
  item: MediaItem,
  historyIndex: TracearrHistoryIndex,
): boolean => !(item.addedAt?.getTime() >= historyIndex.earliestStartedAt);

export interface TracearrHistoryIndex {
  rowsById: Map<string, TracearrHistoryItem>;
  rowsByRatingKey: Map<string, TracearrHistoryItem[]>;
  rowsByShowRatingKey: Map<string, TracearrHistoryItem[]>;
  /** By each provider id, as `tmdb:603`, and by title. */
  rowsByMovie: Map<string, TracearrHistoryItem[]>;
  earliestStartedAt: number;
  unfinishedChainIds: Set<string>;
}

/**
 * The items with their totals, and the played copies of each unplayed movie.
 * An item without a play only gets a total under the rule getter's conditions;
 * without them it may have been played.
 */
const countPlays = (
  historyIndex: TracearrHistoryIndex,
  items: MediaItem[],
): {
  counted: MediaItem[];
  playedCopies: Map<string, (string | null)[]>;
} => {
  const playedCopies = new Map<string, (string | null)[]>();
  const counted = items.map((item) => {
    const plays = getPlaysOfItem(historyIndex, item);
    if (
      !plays ||
      getPlaysWithoutSeason(historyIndex, item).length > 0 ||
      (plays.length === 0 && isBeforeHistoryCoverage(item, historyIndex))
    ) {
      return item;
    }
    if (plays.length === 0 && item.type === 'movie') {
      playedCopies.set(
        item.id,
        findPlaysOfOtherCopies(historyIndex, item).map(
          (play) => play.rating_key,
        ),
      );
    }

    return {
      ...item,
      tracearrPlays: plays.length,
      tracearrWatchTimeMs: plays.reduce(
        (total, play) => total + (play.duration_ms ?? 0),
        0,
      ),
    };
  });
  return { counted, playedCopies };
};

interface TracearrSortRead {
  readAt: number;
  stop: AbortController;
  index: Promise<TracearrHistoryIndex | undefined>;
}

@Injectable()
export class TracearrApiService {
  api: TracearrApi | undefined;
  private activeHistoryIndex: TracearrHistoryIndex | undefined;
  private activeUsernamesByTracearrUserId: Map<string, string[]> | undefined;
  private episodeIdsByItemId = new Map<string, Promise<string[]>>();
  private resolvedServerId: string | undefined;
  private itemServer:
    { serverId: Promise<string | undefined>; retryAt: number } | undefined;
  private historyGeneration = 0;
  private sweepPromise: Promise<void> | undefined;
  private sortRead: TracearrSortRead | undefined;

  constructor(
    private readonly settings: SettingsDataService,
    private readonly mediaServerFactory: MediaServerFactory,
    private readonly logger: MaintainerrLogger,
    private readonly loggerFactory: MaintainerrLoggerFactory,
  ) {
    logger.setContext(TracearrApiService.name);
  }

  public init(): void {
    this.api = undefined;
    this.invalidateHistory();
    cacheManager.getCache(TRACEARR_CACHE_ID)?.data.flushAll();

    if (!this.settings.tracearr_url || !this.settings.tracearr_api_key) {
      return;
    }

    this.api = new TracearrApi(
      {
        url: this.settings.tracearr_url,
        apiKey: this.settings.tracearr_api_key,
      },
      this.loggerFactory.createLogger(),
    );
  }

  public getHistoryIndex(): TracearrHistoryIndex | undefined {
    return this.activeHistoryIndex;
  }

  public getUsernamesByTracearrUserId(): Map<string, string[]> | undefined {
    return this.activeUsernamesByTracearrUserId;
  }

  public invalidateHistory(): void {
    this.activeHistoryIndex = undefined;
    this.activeUsernamesByTracearrUserId = undefined;
    this.episodeIdsByItemId.clear();
    this.resolvedServerId = undefined;
    this.itemServer = undefined;
    this.stopSortRead();
    // A sweep already in flight resolves after this, so mark its results stale
    // rather than let them repopulate what was just discarded.
    this.historyGeneration += 1;
    cacheManager
      .getCache(TRACEARR_CACHE_ID)
      ?.data.del(TRACEARR_HISTORY_CACHE_KEY);
  }

  public async getEpisodeIds(
    libItem: MediaItem,
  ): Promise<string[] | undefined> {
    if (libItem.type !== 'show' && libItem.type !== 'season') {
      return undefined;
    }

    const existing = this.episodeIdsByItemId.get(libItem.id);
    if (existing !== undefined) {
      return await existing;
    }

    const episodeIds = this.fetchEpisodeIds(libItem);
    this.episodeIdsByItemId.set(libItem.id, episodeIds);

    try {
      return await episodeIds;
    } catch (error) {
      this.episodeIdsByItemId.delete(libItem.id);
      throw error;
    }
  }

  public async prefetchHistory(): Promise<void> {
    if (this.sweepPromise !== undefined) {
      return this.sweepPromise;
    }

    this.sweepPromise = this.prefetchHistoryInternal().finally(() => {
      this.sweepPromise = undefined;
    });
    return this.sweepPromise;
  }

  /**
   * The items with their plays and watch time, counted as in the media popup,
   * to sort by them.
   */
  public async withPlayTotals(items: MediaItem[]): Promise<MediaItem[]> {
    // Nothing here holds the history while the media server is asked: a rule
    // run that starts meanwhile needs the room.
    const { counted, playedCopies } = countPlays(
      await this.getHistoryForSort(),
      items,
    );
    const mediaServer = await this.mediaServerFactory.getService();
    const present = await mediaServer.getMetadataBatch(
      [...playedCopies.values()].flat().filter((id) => id !== null),
    );
    const presentIds = new Set(
      present.filter(({ trashed }) => !trashed).map(({ id }) => id),
    );

    // A movie of which a played copy is gone may be that copy under a new id
    // (#4344), so it has no total.
    return counted.map((item, index) =>
      playedCopies.get(item.id)?.some((id) => !presentIds.has(id))
        ? items[index]
        : item,
    );
  }

  /**
   * The history the rules read last or, where they have none, one that is read
   * for sorting. The rules never see that one, and it gives way as soon as they
   * read their own: two do not fit in the memory of a small server.
   */
  private async getHistoryForSort(): Promise<TracearrHistoryIndex> {
    const historyIndex =
      (await this.getHistoryOfRules()) ??
      (await this.getOwnHistoryOfSorts()) ??
      // A rule run that stopped that read has its own by now.
      (await this.getHistoryOfRules());
    if (!historyIndex) {
      throw new BadGatewayException('Tracearr has no play history to sort by');
    }
    return historyIndex;
  }

  private async getHistoryOfRules(): Promise<TracearrHistoryIndex | undefined> {
    while (this.sweepPromise !== undefined) {
      await this.sweepPromise;
    }
    return this.activeHistoryIndex;
  }

  /** Shared by all sorts for a day. */
  private getOwnHistoryOfSorts():
    Promise<TracearrHistoryIndex | undefined> | undefined {
    if (this.sweepPromise !== undefined) {
      return undefined;
    }

    const oldest = Date.now() - TRACEARR_SORT_HISTORY_MAX_AGE_MS;
    if (!this.sortRead || this.sortRead.readAt < oldest) {
      const stop = new AbortController();
      const sortRead: TracearrSortRead = {
        readAt: Date.now(),
        stop,
        index: this.readHistoryForSort(stop.signal),
      };
      this.sortRead = sortRead;
      void sortRead.index.then((historyIndex) => {
        if (!historyIndex && this.sortRead === sortRead) {
          this.sortRead = undefined;
        }
      });
    }
    return this.sortRead.index;
  }

  private stopSortRead(): void {
    this.sortRead?.stop.abort();
    this.sortRead = undefined;
  }

  /** Confirms the server like the rule sweep, but keeps what it finds to itself. */
  private async readHistoryForSort(
    signal: AbortSignal,
  ): Promise<TracearrHistoryIndex | undefined> {
    try {
      const params = {
        url: this.settings.tracearr_url,
        apiKey: this.settings.tracearr_api_key,
      };
      const serverId =
        this.settings.tracearr_server_id ||
        this.resolvedServerId ||
        (await this.resolveServerId(params));
      signal.throwIfAborted();
      if (!serverId || !(await this.serverSharesLibrary(params, serverId))) {
        return undefined;
      }
      signal.throwIfAborted();

      const historyIndex = await this.refreshHistoryIndex(
        this.historyGeneration,
        { serverId, signal },
      );
      return historyIndex?.rowsByRatingKey.size ? historyIndex : undefined;
    } catch (error) {
      this.logger.debug(error);
      return undefined;
    }
  }

  /**
   * Per-user totals for one item, from its own plays on the bound server. Null
   * when Tracearr has none, undefined when that could not be read.
   *
   * Read from /history by rating key rather than from Tracearr's per-title
   * statistics: those follow its own media identity, which can merge two items
   * of one server and credit an unwatched one with the other's plays.
   */
  public async getItemStats(
    itemId: string,
  ): Promise<MediaWatchStats | null | undefined> {
    try {
      const serverId = await this.getItemServerId();
      const mediaServer = await this.mediaServerFactory.getService();
      const item = await mediaServer.getMetadata(itemId);
      if (!serverId || !item) {
        return undefined;
      }

      const history = await this.fetchItemHistory(item, serverId);
      if (!history) {
        return undefined;
      }
      const { mediaId, rows } = history;
      if (rows.length === 0) {
        return null;
      }

      const users = new Map<string, MediaWatchStats['users'][number]>();
      for (const row of rows) {
        const user = users.get(row.user.id) ?? {
          name: row.user.username ?? 'Unknown',
          plays: 0,
          watchTime: 0,
          lastWatched: null,
        };
        const playedAt = row.stopped_at ?? row.started_at;
        user.plays += 1;
        user.watchTime += Math.round((row.duration_ms ?? 0) / 1000);
        if (!user.lastWatched || playedAt > user.lastWatched) {
          user.lastWatched = playedAt;
        }
        users.set(row.user.id, user);
      }

      const stats = [...users.values()].sort(
        (left, right) => right.plays - left.plays,
      );
      return {
        url: mediaId
          ? `${stripTrailingSlashes(this.settings.tracearr_url)}/media/${mediaId}`
          : undefined,
        plays: rows.length,
        watchTime: stats.reduce((total, user) => total + user.watchTime, 0),
        lastWatched:
          stats
            .map((user) => user.lastWatched)
            .sort()
            .at(-1) ?? null,
        users: stats,
      };
    } catch (error) {
      this.logger.log("Couldn't fetch Tracearr item stats");
      this.logger.debug(error);
      return undefined;
    }
  }

  /**
   * History filters on a play's own rating key, which answers a movie or an
   * episode directly. A show has to be found by provider id first, so one
   * Tracearr cannot place that way reads as unwatched, and its plays are then
   * narrowed to the ones this very show, or season, carries. A season is read
   * by its own id from the show's children, not through every play of the show.
   */
  private async fetchItemHistory(
    item: MediaItem,
    serverId: string,
  ): Promise<
    { mediaId: string | null; rows: TracearrItemHistoryRow[] } | undefined
  > {
    const isLeaf = item.type === 'movie' || item.type === 'episode';
    const showMediaId = isLeaf ? null : await this.resolveShowMediaId(item);
    if (!isLeaf && !showMediaId) {
      return { mediaId: null, rows: [] };
    }
    if (item.type === 'season' && item.index === undefined) {
      return undefined;
    }
    const scopeMediaId =
      item.type === 'season'
        ? await this.resolveSeasonMediaId(showMediaId, item.index)
        : showMediaId;
    if (!isLeaf && !scopeMediaId) {
      return { mediaId: showMediaId, rows: [] };
    }
    const scope = isLeaf ? { rating_key: item.id } : { media_id: scopeMediaId };

    const rows: TracearrItemHistoryRow[] = [];
    let cursor: string | undefined;
    for (let page = 0; page < TRACEARR_ITEM_HISTORY_MAX_PAGES; page += 1) {
      const response = await this.api.getRawWithoutCache<unknown>('/history', {
        params: {
          ...scope,
          server_id: serverId,
          pageSize: TRACEARR_PAGE_SIZE,
          ...(cursor ? { cursor } : {}),
        },
      });
      const parsed = tracearrItemHistoryPageSchema.parse(response.data);
      const plays = isLeaf
        ? parsed.data
        : keepPlaysOfShowOrSeason(parsed.data, item);
      if (!plays) {
        return undefined;
      }
      rows.push(...plays);

      cursor = parsed.meta.nextCursor ?? undefined;
      if (!cursor) {
        // A movie or an episode is only known by the id its own plays carry.
        return { mediaId: showMediaId ?? rows[0]?.media_id ?? null, rows };
      }
    }

    // A partial total would read as a fact, so past the cap there is none.
    return undefined;
  }

  private async resolveShowMediaId(item: MediaItem): Promise<string | null> {
    const mediaServer = await this.mediaServerFactory.getService();
    const show =
      item.type === 'season' && item.parentId
        ? await mediaServer.getMetadata(item.parentId)
        : item;

    for (const provider of ['tvdb', 'tmdb', 'imdb'] as const) {
      for (const id of show?.providerIds[provider] ?? []) {
        const raw = await this.getOrNull(`/media/show:${provider}:${id}`);
        if (raw) {
          return tracearrMediaSchema.parse(raw).id;
        }
      }
    }

    return null;
  }

  private async resolveSeasonMediaId(
    showMediaId: string,
    seasonNumber: number | null,
  ): Promise<string | null> {
    const raw = await this.getOrNull(`/media/${showMediaId}/children`);
    if (!raw) {
      return null;
    }

    return (
      tracearrMediaChildrenSchema
        .parse(raw)
        .data.find((child) => child.season_number === seasonNumber)?.id ?? null
    );
  }

  /** Null on a 404, which is how Tracearr answers an item it does not know. */
  private async getOrNull(path: string): Promise<unknown> {
    try {
      return (await this.api.getRawWithoutCache<unknown>(path)).data;
    } catch (error) {
      if (isAxiosError(error) && error.response?.status === 404) {
        return null;
      }
      throw error;
    }
  }

  public async getServers(
    params: ConstructorParameters<typeof TracearrApi>[0],
  ): Promise<TracearrServer[] | undefined> {
    const api = new TracearrApi(params, this.loggerFactory.createLogger());

    try {
      const { data } = await this.fetchServers(api);
      // Only the media server Maintainerr manages shares its rating keys, and
      // offering the others yields rules that silently match nothing.
      const mediaServerType = this.settings.media_server_type;
      const sameType = data
        .filter(
          (server) =>
            !mediaServerType || server.server_type === mediaServerType,
        )
        .map((server) => ({ id: server.server_id, name: server.server_name }));
      return await this.keepServersSharingLibrary(params, sameType);
    } catch (error) {
      this.logger.warn('Could not load Tracearr servers.');
      this.logger.debug(error);
      return undefined;
    }
  }

  /** True when nothing is bound: there is no stale selection to catch. */
  public async savedServerTracksMediaServer(): Promise<boolean | undefined> {
    const url = this.settings.tracearr_url;
    const apiKey = this.settings.tracearr_api_key;
    const serverId = this.settings.tracearr_server_id;
    if (!url || !apiKey || !serverId) {
      return true;
    }

    return this.serverSharesLibrary({ url, apiKey }, serverId);
  }

  /**
   * Confirms a Tracearr server is the one Maintainerr manages by taking its own
   * recently added items and resolving their rating keys against the media
   * server. A key alone proves nothing, since every Plex server numbers its
   * items from the same small range, so the title has to agree too.
   *
   * Returns undefined only when too little could be checked to judge, which is
   * deliberately not the same as "wrong server": an unreadable library must not
   * lock anyone out, while a foreign one must not be accepted.
   */
  public async serverSharesLibrary(
    params: ConstructorParameters<typeof TracearrApi>[0],
    serverId: string,
  ): Promise<boolean | undefined> {
    const api = new TracearrApi(params, this.loggerFactory.createLogger());
    const raw = await api.getWithoutCache<unknown>('/recently-added', {
      params: { server_id: serverId, pageSize: TRACEARR_SERVER_PROBE_SIZE },
    });
    const parsed = tracearrRecentlyAddedPageSchema.safeParse(raw);
    if (!parsed.success || parsed.data.data.length === 0) {
      return undefined;
    }

    const mediaServer = await this.mediaServerFactory.getService();
    let matches = 0;
    let contradictions = 0;
    for (const item of parsed.data.data) {
      if (!item.rating_key) {
        continue;
      }

      const metadata = await mediaServer.getMetadata(item.rating_key);
      if (metadata !== undefined) {
        // Titles like "Season 1" repeat across every library, and Plex and Emby
        // both number items from the same small range, so a title alone proves
        // nothing. The added date is the second signal: every server reports
        // one for every item, unlike year, which is missing on most rows.
        // Tracearr stores it at millisecond precision, so compare by second.
        const localAddedAt = metadata.addedAt?.getTime();
        const remoteAddedAt = Date.parse(item.added_at);
        const datesComparable =
          localAddedAt !== undefined &&
          !Number.isNaN(localAddedAt) &&
          !Number.isNaN(remoteAddedAt);

        if (metadata.title !== item.title) {
          contradictions += 1;
        } else if (!datesComparable) {
          // Every mapper leaves a missing added date as an invalid Date, so
          // it proves nothing either way. All three request the field, so
          // reaching this needs the server to omit it.
          continue;
        } else if (sameSecond(metadata.addedAt, remoteAddedAt)) {
          matches += 1;
          if (matches >= TRACEARR_SERVER_MATCH_THRESHOLD) {
            return true;
          }
        } else {
          // Same title, different moment: a different copy on a different
          // server, which argues against this one rather than proving nothing.
          contradictions += 1;
        }
        continue;
      }

      // getMetadata cannot tell an absent item from a failed read, so it must
      // not decide this on its own. itemExists answers false only when the
      // server says the item is gone, and throws otherwise, which keeps a
      // timeout or a 5xx from condemning the right server.
      try {
        if (!(await mediaServer.itemExists(item.rating_key))) {
          contradictions += 1;
        }
      } catch {
        return undefined;
      }
    }

    // Jellyfin ids are per-server GUIDs, so a foreign server's items are absent
    // rather than merely different. Absence and disagreement both count against
    // the server, but only once enough items agree on it.
    if (matches === 0 && contradictions >= TRACEARR_SERVER_PROBE_MINIMUM) {
      return false;
    }

    return undefined;
  }

  /**
   * Narrows several same-type candidates to those whose items resolve on the
   * managed library, which is the only thing that separates two servers of one
   * type. Falls back to the whole list when that confirms none, so an
   * unreadable library leaves something to choose from rather than nothing.
   */
  private async keepServersSharingLibrary(
    params: ConstructorParameters<typeof TracearrApi>[0],
    servers: TracearrServer[],
  ): Promise<TracearrServer[]> {
    if (servers.length < 2) {
      return servers;
    }

    const confirmed: TracearrServer[] = [];
    for (const server of servers) {
      if (await this.serverSharesLibrary(params, server.id)) {
        confirmed.push(server);
      }
    }

    return confirmed.length > 0 ? confirmed : servers;
  }

  /**
   * Resolves the one Tracearr server whose media server Maintainerr manages.
   * Undefined when Tracearr has no such server, or when more than one survives,
   * since either way there is nothing safe to bind to on its own.
   */
  public async resolveServerId(
    params: ConstructorParameters<typeof TracearrApi>[0],
  ): Promise<string | undefined> {
    const servers = await this.getServers(params);
    return servers?.length === 1 ? servers[0].id : undefined;
  }

  public async testConnection(
    params: ConstructorParameters<typeof TracearrApi>[0],
  ): Promise<BasicResponseDto> {
    const api = new TracearrApi(params, this.loggerFactory.createLogger());

    try {
      assertApiKey(params.apiKey);
      const { tracearr_version } = await this.fetchServers(api);

      return {
        status: 'OK',
        code: 1,
        message: tracearr_version,
      };
    } catch (error) {
      logConnectionTestError(this.logger, 'Tracearr', error);
      return {
        status: 'NOK',
        code: 0,
        message: formatConnectionFailureMessage(
          error,
          'Failed to connect to Tracearr. Verify URL, API key, and that the service is running.',
        ),
      };
    }
  }

  /**
   * The stored server id is only a cache. A media server switch clears it, and
   * an unchanged settings form cannot be re-saved, so the matching server is
   * resolved here rather than making the user reconfigure.
   */
  private async resolveActiveServerId(): Promise<string | undefined> {
    if (!this.api) {
      return undefined;
    }
    if (this.settings.tracearr_server_id) {
      this.resolvedServerId = this.settings.tracearr_server_id;
      return this.resolvedServerId;
    }
    if (this.resolvedServerId) {
      return this.resolvedServerId;
    }

    const generation = this.historyGeneration;
    const resolved = await this.resolveServerId({
      url: this.settings.tracearr_url,
      apiKey: this.settings.tracearr_api_key,
    });
    if (generation !== this.historyGeneration) {
      return undefined;
    }

    this.resolvedServerId = resolved;
    return this.resolvedServerId;
  }

  /**
   * The bound server, confirmed to track the managed media server the way the
   * rule sweep confirms it: Plex rating keys repeat across servers, so an
   * unconfirmed one can answer with another server's plays. A confirmed server
   * is kept until the settings change and an unconfirmed one for a minute; only
   * a lookup that throws is not kept.
   */
  private getItemServerId(): Promise<string | undefined> {
    if (this.itemServer && Date.now() < this.itemServer.retryAt) {
      return this.itemServer.serverId;
    }

    const entry = {
      serverId: this.confirmItemServerId(),
      retryAt: Number.POSITIVE_INFINITY,
    };
    this.itemServer = entry;
    entry.serverId.then(
      (serverId) => {
        if (!serverId) {
          entry.retryAt = Date.now() + TRACEARR_ITEM_SERVER_RETRY_MS;
        }
      },
      () => {
        if (this.itemServer === entry) {
          this.itemServer = undefined;
        }
      },
    );
    return entry.serverId;
  }

  private async confirmItemServerId(): Promise<string | undefined> {
    const serverId = await this.resolveActiveServerId();
    if (!serverId) {
      return undefined;
    }

    const sharesLibrary = await this.serverSharesLibrary(
      {
        url: this.settings.tracearr_url,
        apiKey: this.settings.tracearr_api_key,
      },
      serverId,
    );
    return sharesLibrary ? serverId : undefined;
  }

  private async prefetchHistoryInternal(): Promise<void> {
    const generation = this.historyGeneration;
    this.stopSortRead();
    this.activeHistoryIndex = undefined;
    this.activeUsernamesByTracearrUserId = undefined;
    this.episodeIdsByItemId.clear();

    const serverId = await this.resolveActiveServerId();
    if (!serverId) {
      this.logger.warn(
        'Tracearr has no server matching the configured media server. Tracearr rule values are unavailable for this run.',
      );
      return;
    }

    // A binding survives whatever the media server did since it was chosen, and
    // the wrong one's history reads as "watched nothing" for every item it does
    // not cover rather than as a failure. Unconfirmed is not good enough to
    // read history by.
    const sharesLibrary = await this.serverSharesLibrary(
      {
        url: this.settings.tracearr_url,
        apiKey: this.settings.tracearr_api_key,
      },
      serverId,
    );
    if (!sharesLibrary) {
      this.logger.warn(
        sharesLibrary === false
          ? 'The selected Tracearr server tracks a different media server than the one Maintainerr manages. Pick the right server in Tracearr settings. Tracearr rule values are unavailable for this run.'
          : 'The selected Tracearr server could not be confirmed to track the media server Maintainerr manages. Tracearr rule values are unavailable for this run.',
      );
      return;
    }

    const historyIndex = await this.refreshHistoryIndex(generation);
    if (!historyIndex) {
      this.logger.warn(
        'Tracearr history sweep did not complete. Tracearr rule values are unavailable for this run.',
      );
      return;
    }

    if (historyIndex.rowsByRatingKey.size === 0) {
      this.logger.warn(
        'Tracearr history contains no usable rating keys. Tracearr rule values are unavailable until history is recorded.',
      );
      return;
    }

    if (generation !== this.historyGeneration) {
      return;
    }

    this.activeHistoryIndex = historyIndex;
    this.logger.log(
      `Tracearr history starts at ${new Date(historyIndex.earliestStartedAt).toISOString()}. Earlier unobserved media is skipped.`,
    );
    const usernames = await this.fetchUsernamesByTracearrUserId();
    if (!usernames) {
      this.logger.warn(
        'Tracearr media-server user lookup did not complete. Tracearr username rule values are unavailable for this run.',
      );
      return;
    }

    if (generation !== this.historyGeneration) {
      return;
    }

    this.activeUsernamesByTracearrUserId = usernames;
  }

  /**
   * Tracearr's public history only returns a play once one of its segments ran
   * for 2 minutes or more, so every Tracearr rule property counts sustained
   * plays only.
   */
  private async refreshHistoryIndex(
    generation: number,
    forSort?: { serverId: string; signal: AbortSignal },
  ): Promise<TracearrHistoryIndex | undefined> {
    const api = this.api;
    const serverId = forSort?.serverId ?? this.resolvedServerId;
    const mediaServerType = this.settings.media_server_type;
    if (!api || !serverId) {
      return undefined;
    }

    const cache = cacheManager.getCache(TRACEARR_CACHE_ID)?.data;
    const previous = cache?.get<TracearrHistoryIndex>(
      TRACEARR_HISTORY_CACHE_KEY,
    );
    const rowsById = new Map(previous?.rowsById);
    const unresolvedUnfinishedChainIds = new Set(previous?.unfinishedChainIds);
    const cursors = new Set<string>();
    let cursor: string | undefined;
    let reachedKnownHistory = false;

    while (!reachedKnownHistory || unresolvedUnfinishedChainIds.size > 0) {
      const raw = await api.getWithoutCache<unknown>('/history', {
        params: {
          server_id: serverId,
          pageSize: TRACEARR_PAGE_SIZE,
          ...(cursor ? { cursor } : {}),
        },
        signal: forSort?.signal,
      });
      const parsed = tracearrHistoryPageSchema.safeParse(raw);
      if (!parsed.success) {
        if (raw !== undefined) {
          this.logger.warn(
            'Tracearr history payload did not match the public API schema.',
          );
          this.logger.debug(parsed.error);
        }
        return undefined;
      }

      for (const row of parsed.data.data) {
        unresolvedUnfinishedChainIds.delete(row.id);
        if (row.server_id !== serverId) {
          this.logger.warn(
            'Tracearr history response included a row for a different server.',
          );
          return undefined;
        }

        // Rating keys only exist within one media server, so a mismatched
        // selection matches nothing at all rather than matching partially.
        if (mediaServerType && row.server_type !== mediaServerType) {
          this.logger.warn(
            `The selected Tracearr server is ${row.server_type}, but Maintainerr is configured for ${mediaServerType}. Select the Tracearr server for the media server Maintainerr manages.`,
          );
          return undefined;
        }

        if (previous?.rowsById.has(row.id)) {
          reachedKnownHistory = true;
        }
        rowsById.set(row.id, row);
      }

      if (rowsById.size > TRACEARR_HISTORY_MAX_RECORDS) {
        this.logger.warn(
          `Tracearr history passed ${TRACEARR_HISTORY_MAX_RECORDS} records - rule values are unavailable for this run.`,
        );
        return undefined;
      }

      const nextCursor = parsed.data.meta.nextCursor;
      if (
        !nextCursor ||
        (reachedKnownHistory && unresolvedUnfinishedChainIds.size === 0)
      ) {
        break;
      }
      if (cursors.has(nextCursor)) {
        this.logger.warn('Tracearr history cursor repeated before completion.');
        return undefined;
      }
      cursors.add(nextCursor);
      cursor = nextCursor;
    }

    if (unresolvedUnfinishedChainIds.size > 0) {
      this.logger.warn(
        `Tracearr did not return ${unresolvedUnfinishedChainIds.size} unfinished history chain(s). Dropping them from the snapshot.`,
      );
      for (const chainId of unresolvedUnfinishedChainIds) {
        rowsById.delete(chainId);
      }
    }

    const index = this.createHistoryIndex(rowsById);
    // Not from a sort: a rule run resumes at the newest play stored here, and
    // would miss an older one that Tracearr reports after the sort.
    if (generation === this.historyGeneration && !forSort) {
      cache?.set(TRACEARR_HISTORY_CACHE_KEY, index);
    }
    return index;
  }

  private createHistoryIndex(
    rowsById: Map<string, TracearrHistoryItem>,
  ): TracearrHistoryIndex {
    const rowsByRatingKey = new Map<string, TracearrHistoryItem[]>();
    const rowsByShowRatingKey = new Map<string, TracearrHistoryItem[]>();
    const rowsByMovie = new Map<string, TracearrHistoryItem[]>();
    const unfinishedChainIds = new Set<string>();
    let earliestStartedAt = Number.POSITIVE_INFINITY;

    for (const row of rowsById.values()) {
      earliestStartedAt = Math.min(
        earliestStartedAt,
        new Date(row.started_at).getTime(),
      );
      if (row.stopped_at == null) {
        unfinishedChainIds.add(row.id);
      }
      if (row.rating_key) {
        const rows = rowsByRatingKey.get(row.rating_key) ?? [];
        rows.push(row);
        rowsByRatingKey.set(row.rating_key, rows);
      }

      if (row.grandparent_rating_key) {
        const rows = rowsByShowRatingKey.get(row.grandparent_rating_key) ?? [];
        rows.push(row);
        rowsByShowRatingKey.set(row.grandparent_rating_key, rows);
      }

      if (row.media_type === 'movie') {
        const keys = getPlayedIds([row]);
        if (row.media_title) {
          keys.push(movieTitleKey(row.media_title));
        }
        for (const key of keys) {
          const rows = rowsByMovie.get(key) ?? [];
          rows.push(row);
          rowsByMovie.set(key, rows);
        }
      }
    }

    return {
      rowsById,
      rowsByRatingKey,
      rowsByShowRatingKey,
      rowsByMovie,
      earliestStartedAt,
      unfinishedChainIds,
    };
  }

  private async fetchServers(
    api: TracearrApi,
  ): Promise<TracearrServersResponse> {
    const response = await api
      .getRawWithoutCache<unknown>('/servers', connectionTestConfig())
      .catch((error: unknown) => {
        // An older Tracearr answers 404: /servers arrived in 2.7.0.
        if (isAxiosError(error) && error.response?.status === 404) {
          throw new Error(
            `Tracearr ${MINIMUM_TRACEARR_VERSION} or later is required. Update Tracearr, or verify the URL points to it.`,
          );
        }
        throw error;
      });
    const parsed = tracearrServersResponseSchema.safeParse(response.data);
    if (!parsed.success) {
      throw new Error(
        'Unexpected response from Tracearr. Verify the URL points to Tracearr.',
      );
    }
    return parsed.data;
  }

  private async fetchUsernamesByTracearrUserId(): Promise<
    Map<string, string[]> | undefined
  > {
    const api = this.api;
    const serverId = this.resolvedServerId;
    if (!api || !serverId) {
      return undefined;
    }

    const mediaServer = await this.mediaServerFactory.getService();
    const mediaUsers = await mediaServer.getUsers();
    if (mediaUsers.length === 0) {
      return undefined;
    }

    const usernamesByAccountId = new Map(
      mediaUsers.map((user) => [user.id, user.name]),
    );
    const usernamesByTracearrUserId = new Map<string, string[]>();
    const cursors = new Set<string>();
    let cursor: string | undefined;

    for (;;) {
      const raw = await api.getWithoutCache<unknown>('/users', {
        params: {
          pageSize: TRACEARR_PAGE_SIZE,
          ...(cursor ? { cursor } : {}),
        },
      });
      const parsed = tracearrUsersPageSchema.safeParse(raw);
      if (!parsed.success) {
        if (raw !== undefined) {
          this.logger.warn(
            'Tracearr users payload did not match the public API schema.',
          );
          this.logger.debug(parsed.error);
        }
        return undefined;
      }

      for (const user of parsed.data.data) {
        // Mapped whether or not they appear in the swept history: absence has
        // to mean "Tracearr has no such user" so the per-user properties can
        // skip rather than read an unknown user as "watched nothing" (#3387
        // fails closed). One name per account: Tracearr's `username` IS the
        // media server's - it re-reads it on every user sync, from plex.tv on
        // Plex (the spelling the rule editor offers) and from the server's
        // user list on Jellyfin and Emby. The live account list only fills in
        // when Tracearr answered no name at all.
        const usernames = [
          ...new Set(
            user.accounts
              .filter(
                (account) =>
                  account.server_id === serverId && !account.removed_at,
              )
              .map(
                (account) =>
                  account.username ??
                  usernamesByAccountId.get(account.external_user_id),
              )
              .filter((username): username is string => Boolean(username)),
          ),
        ];
        if (usernames.length > 0) {
          usernamesByTracearrUserId.set(user.id, usernames);
        }
      }

      const nextCursor = parsed.data.meta.nextCursor;
      if (!nextCursor) {
        return usernamesByTracearrUserId;
      }
      if (cursors.has(nextCursor)) {
        this.logger.warn('Tracearr users cursor repeated before completion.');
        return undefined;
      }
      cursors.add(nextCursor);
      cursor = nextCursor;
    }
  }

  /** Every episode under a show or season; callers guarantee the type. */
  private async fetchEpisodeIds(libItem: MediaItem): Promise<string[]> {
    const mediaServer = await this.mediaServerFactory.getService();
    const descendants = await resolveDescendants(libItem, (parentId, type) =>
      mediaServer.getChildrenMetadata(parentId, type, true),
    );
    return (
      descendants
        .filter((item) => item.type === 'episode')
        // Jellyfin also lists the specials that aired during a season.
        .filter(
          (item) =>
            libItem.type === 'show' ||
            item.parentIndex !== 0 ||
            libItem.index === 0,
        )
        .map((item) => item.id)
    );
  }
}
