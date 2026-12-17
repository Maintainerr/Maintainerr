import { MediaItem, MediaLibrary } from '@maintainerr/contracts';
import { IMediaServerService } from '../../api/media-server/media-server.interface';
import { Exclusion } from '../entities/exclusion.entities';

/**
 * What an exclusion records about its item, to know the item again when the
 * media server gives it a new id (#4255). Jellyfin derives an id from the file
 * path, so an upgrade that renames the file gives the movie a new one.
 */
export type ExclusionIdentity = Pick<Exclusion, 'tmdbId' | 'tvdbId' | 'path'>;

export interface OrphanedExclusion {
  /** The id the server no longer listed. */
  mediaServerId: string;
  /** Every rule group's row on it, as stored when the run read them. */
  rows: Exclusion[];
  /** Listed items kept out for the excluded movie. */
  candidates: MediaItem[];
}

const firstId = (values: string[] | undefined): number | null => {
  for (const value of values ?? []) {
    const id = Number(value);
    if (Number.isInteger(id) && id > 0) {
      return id;
    }
  }
  return null;
};

export const readExclusionIdentity = (item: MediaItem): ExclusionIdentity => ({
  tmdbId: firstId(item.providerIds?.tmdb),
  tvdbId: firstId(item.providerIds?.tvdb),
  path: item.path ?? null,
});

interface MovieIds {
  tmdbId?: number | null;
  tvdbId?: number | null;
}

const compareIds = (
  exclusion: MovieIds,
  identity: MovieIds,
): { shares: boolean; contradicts: boolean } => {
  const pairs = [
    [exclusion.tmdbId, identity.tmdbId],
    [exclusion.tvdbId, identity.tvdbId],
  ].filter(([own, other]) => own != null && other != null);
  return {
    shares: pairs.some(([own, other]) => own === other),
    contradicts: pairs.some(([own, other]) => own !== other),
  };
};

/**
 * The ids already known are kept, and an item adds the ones missing only when
 * none of its ids differs: a server that lost one, or matched the file to
 * another movie, must not erase or blur what still tells the movie apart.
 */
export const mergeExclusionIdentity = (
  exclusion: Partial<ExclusionIdentity>,
  item: MediaItem,
): ExclusionIdentity => {
  const identity = readExclusionIdentity(item);
  const ids = compareIds(exclusion, identity).contradicts
    ? { tmdbId: null, tvdbId: null }
    : identity;
  return {
    tmdbId: exclusion.tmdbId ?? ids.tmdbId,
    tvdbId: exclusion.tvdbId ?? ids.tvdbId,
    path: identity.path ?? exclusion.path,
  };
};

/** Whether no two of the records give the movie an id that differs. */
export const namesOneMovie = (records: MovieIds[]): boolean =>
  !records.some((a, index) =>
    records.slice(index + 1).some((b) => compareIds(a, b).contradicts),
  );

/** `own`, with the gaps `other` fills. */
const withGapsFilled = (
  own: Partial<ExclusionIdentity>,
  other: Partial<ExclusionIdentity>,
): ExclusionIdentity => ({
  tmdbId: own.tmdbId ?? other.tmdbId ?? null,
  tvdbId: own.tvdbId ?? other.tvdbId ?? null,
  path: own.path ?? other.path ?? null,
});

/**
 * What the rows on one item know together, when they name one movie: every
 * id one of them knows, and the first path. Rows that name different movies
 * know nothing together, so no row outweighs another.
 */
export const combineExclusionIdentities = (
  rows: Partial<ExclusionIdentity>[],
): ExclusionIdentity =>
  (namesOneMovie(rows) ? rows : []).reduce<ExclusionIdentity>(
    (known, row) => withGapsFilled(known, row),
    { tmdbId: null, tvdbId: null, path: null },
  );

/**
 * Each row completed with what the rows on its item know together: one rule
 * group can know an id of the movie that another does not (#4255). Only to
 * judge the movie: a row stores only the ids its own item reported, so a
 * later listing of the item can still outweigh what another row knew.
 */
export const completeFromItemRows = (rows: Exclusion[]): Exclusion[] => {
  const onItem = new Map<string, Exclusion[]>();
  for (const row of rows) {
    onItem.set(row.mediaServerId, [
      ...(onItem.get(row.mediaServerId) ?? []),
      row,
    ]);
  }
  return rows.map((row) => ({
    ...row,
    ...withGapsFilled(
      row,
      combineExclusionIdentities(onItem.get(row.mediaServerId) ?? []),
    ),
  }));
};

/**
 * The movie rows of every scope on the items `scope` excludes: a rule group's
 * movie is judged on what all of its rows know, even when its own row is one
 * with no type, from before exclusions stored one.
 */
export const excludedMovieRows = (
  scope: Exclusion[],
  all: Exclusion[],
): Exclusion[] => {
  const items = new Set(scope.map(({ mediaServerId }) => mediaServerId));
  return all.filter(
    ({ type, mediaServerId }) => type === 'movie' && items.has(mediaServerId),
  );
};

export const sameIdentity = (
  a: ExclusionIdentity,
  b: ExclusionIdentity,
): boolean =>
  a.tmdbId === b.tmdbId && a.tvdbId === b.tvdbId && a.path === b.path;

/**
 * The library an item is in, when the server names one of its libraries.
 * Plex names the section. Jellyfin and Emby give the item's folder, which is
 * no library, so there a rule run records the library when it lists the item.
 */
export const libraryOfItem = (
  item: MediaItem,
  libraries: MediaLibrary[],
): string | null => {
  const id = item.library?.id;
  return id && libraries.some((library) => library.id === id) ? id : null;
};

/**
 * Whether a row can know its movie again. Only a movie is found again: an
 * upgrade changes its file, not its folder or its ids. An episode would also
 * need its show, season and number.
 */
export const isIdentifiedMovie = (exclusion: Exclusion): boolean =>
  exclusion.type === 'movie' &&
  Boolean(exclusion.path) &&
  (exclusion.tmdbId != null || exclusion.tvdbId != null);

/**
 * A row listed in another library is that library's run to move. Holding an
 * item for it is any run's: a copy there can share the folder, and its file.
 */
export const canReattachExclusion = (
  exclusion: Exclusion,
  libraryId: string,
): boolean =>
  isIdentifiedMovie(exclusion) &&
  (exclusion.libraryId == null || exclusion.libraryId === libraryId);

const folderOf = (path: string | null | undefined): string | undefined => {
  if (!path) {
    return undefined;
  }
  const normalized = path.split('\\').join('/');
  const end = normalized.lastIndexOf('/');
  return end > 0 ? normalized.slice(0, end) : undefined;
};

/**
 * Another item of the same type in the excluded movie's folder. The folder
 * keeps a copy of the movie in another library, which carries the same ids,
 * from passing for the copy that was replaced.
 */
const isInFolderOf = (exclusion: Exclusion, item: MediaItem): boolean => {
  const folder = folderOf(item.path);
  return (
    item.type === exclusion.type &&
    item.id !== exclusion.mediaServerId &&
    folder !== undefined &&
    folder === folderOf(exclusion.path)
  );
};

/**
 * Whether `item` may be the excluded movie under a new id: in its folder, and
 * no provider id says otherwise. An item the server has not identified yet
 * may be, so it is held rather than handled.
 */
export const mayBeExcludedMovie = (
  exclusion: Exclusion,
  item: MediaItem,
): boolean =>
  isInFolderOf(exclusion, item) &&
  !compareIds(exclusion, readExclusionIdentity(item)).contradicts;

/**
 * Whether `item` is kept out for the excluded movie: it may be the movie, or
 * it shares a provider id with it while another differs, so an *arr can still
 * find the movie through it.
 */
export const isHeldForExcludedMovie = (
  exclusion: Exclusion,
  item: MediaItem,
): boolean =>
  mayBeExcludedMovie(exclusion, item) ||
  (isInFolderOf(exclusion, item) &&
    compareIds(exclusion, readExclusionIdentity(item)).shares);

/** Whether two records name the same movie: a provider id they share. */
export const sharesProviderId = (a: MovieIds, b: MovieIds): boolean =>
  compareIds(a, b).shares;

/** Only a shared provider id says it is the movie, enough to move the row. */
export const isExcludedMovieUnderNewId = (
  exclusion: Exclusion,
  item: MediaItem,
): boolean =>
  mayBeExcludedMovie(exclusion, item) &&
  sharesProviderId(exclusion, readExclusionIdentity(item));

/**
 * Whether a gone movie's rows can move to `item`: nothing is excluded on it
 * yet, and the rows it may be, the moving ones among them, name one movie.
 */
export const isUncontested = (item: MediaItem, rows: Exclusion[]): boolean =>
  !rows.some((row) => row.mediaServerId === item.id) &&
  namesOneMovie([
    readExclusionIdentity(item),
    ...rows.filter((row) => mayBeExcludedMovie(row, item)),
  ]);

/**
 * Of `items`, the ones an excluded movie may be while its old id is not
 * confirmed present: what a rule run holds, whatever library manages the
 * collection, as a Jellyfin or Emby one can hold items of any library. The
 * old id is asked of the server, past the metadata cache, which can still
 * answer for an id the server has just dropped.
 */
export const findHeldItems = async (
  mediaServer: IMediaServerService,
  exclusions: Exclusion[],
  items: MediaItem[],
  onInconclusive: (error: unknown) => void,
): Promise<Set<string>> => {
  const identified = exclusions.filter(isIdentifiedMovie);
  const matches = new Map<string, Exclusion[]>();
  for (const item of items) {
    const rows = identified.filter((exclusion) =>
      isHeldForExcludedMovie(exclusion, item),
    );
    if (rows.length > 0) {
      matches.set(item.id, rows);
    }
  }

  const present = new Set<string>();
  for (const oldId of new Set(
    [...matches.values()].flat().map((row) => row.mediaServerId),
  )) {
    try {
      if (await mediaServer.itemExists(oldId)) {
        present.add(oldId);
      }
    } catch (error) {
      onInconclusive(error);
    }
  }

  return new Set(
    [...matches]
      .filter(([, rows]) => rows.some((row) => !present.has(row.mediaServerId)))
      .map(([id]) => id),
  );
};

/**
 * Follows a rule run through its library: the movie exclusions it lists,
 * whose identity it can complete, and the ones it never lists, with the items
 * each may be under a new id. It takes the rows `excludedMovieRows` gives, as
 * stored, and judges each on what the rows on its item know.
 */
export class OrphanedExclusionScan {
  private readonly byId = new Map<string, Exclusion[]>();
  private readonly byFolder = new Map<string, Exclusion[]>();
  private readonly known = new Map<Exclusion, Exclusion>();
  private readonly listed = new Map<Exclusion, MediaItem>();
  private readonly candidates = new Map<Exclusion, MediaItem[]>();

  constructor(exclusions: Exclusion[]) {
    const index = (
      map: Map<string, Exclusion[]>,
      key: string,
      row: Exclusion,
    ) => map.set(key, [...(map.get(key) ?? []), row]);

    const movies = exclusions.filter(({ type }) => type === 'movie');
    const completed = completeFromItemRows(movies);
    movies.forEach((exclusion, position) => {
      const known = completed[position];
      this.known.set(exclusion, known);
      index(this.byId, exclusion.mediaServerId, exclusion);
      const folder = folderOf(known.path);
      if (folder && isIdentifiedMovie(known)) {
        index(this.byFolder, folder, exclusion);
        this.candidates.set(exclusion, []);
      }
    });
  }

  observe(items: MediaItem[]): void {
    if (this.byId.size === 0) {
      return;
    }
    for (const item of items) {
      for (const exclusion of this.byId.get(item.id) ?? []) {
        this.listed.set(exclusion, item);
      }
      const folder = folderOf(item.path);
      for (const exclusion of (folder && this.byFolder.get(folder)) || []) {
        if (isHeldForExcludedMovie(this.known.get(exclusion), item)) {
          this.candidates.get(exclusion)?.push(item);
        }
      }
    }
  }

  /** Rows the run listed, as stored, with the item as listed now. */
  listings(): { exclusion: Exclusion; item: MediaItem }[] {
    return [...this.listed].map(([exclusion, item]) => ({ exclusion, item }));
  }

  /** The gone items with what each may be now, judged on all of its rows. */
  orphans(): OrphanedExclusion[] {
    const orphans: OrphanedExclusion[] = [];
    for (const [mediaServerId, rows] of this.byId) {
      if (rows.some((row) => this.listed.has(row))) {
        continue;
      }
      const candidates = new Map<string, MediaItem>();
      for (const row of rows) {
        for (const item of this.candidates.get(row) ?? []) {
          candidates.set(item.id, item);
        }
      }
      if (candidates.size > 0) {
        orphans.push({
          mediaServerId,
          rows,
          candidates: [...candidates.values()],
        });
      }
    }
    return orphans;
  }
}
