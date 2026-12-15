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
  exclusion: Exclusion;
  /** Listed items the excluded movie may be under a new id. */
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

/**
 * The ids already known are kept: a server that lost one, or matched the file
 * to another movie, must not erase what still tells the movie apart.
 */
export const mergeExclusionIdentity = (
  exclusion: ExclusionIdentity,
  item: MediaItem,
): ExclusionIdentity => {
  const identity = readExclusionIdentity(item);
  return {
    tmdbId: exclusion.tmdbId ?? identity.tmdbId,
    tvdbId: exclusion.tvdbId ?? identity.tvdbId,
    path: identity.path ?? exclusion.path,
  };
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
 * Only a movie is found again: an upgrade changes its file, not its folder or
 * its ids. An episode would also need its show, season and number. A row
 * listed in another library belongs to that library's run.
 */
export const canReattachExclusion = (
  exclusion: Exclusion,
  libraryId: string,
): boolean =>
  exclusion.type === 'movie' &&
  Boolean(exclusion.path) &&
  (exclusion.tmdbId != null || exclusion.tvdbId != null) &&
  (exclusion.libraryId == null || exclusion.libraryId === libraryId);

const folderOf = (path: string | null | undefined): string | undefined => {
  if (!path) {
    return undefined;
  }
  const normalized = path.split('\\').join('/');
  const end = normalized.lastIndexOf('/');
  return end > 0 ? normalized.slice(0, end) : undefined;
};

const compareIds = (
  exclusion: ExclusionIdentity,
  identity: ExclusionIdentity,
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
 * Whether `item` may be the excluded movie under a new id: the same type in
 * the same folder, and no provider id says otherwise. An item the server has
 * not identified yet may be, so it is held rather than handled. The folder
 * keeps a copy of the movie in another library, which carries the same ids,
 * from passing for the copy that was replaced.
 */
export const mayBeExcludedMovie = (
  exclusion: Exclusion,
  item: MediaItem,
): boolean => {
  if (item.type !== exclusion.type || item.id === exclusion.mediaServerId) {
    return false;
  }
  const identity = readExclusionIdentity(item);
  const folder = folderOf(identity.path);
  return (
    folder !== undefined &&
    folder === folderOf(exclusion.path) &&
    !compareIds(exclusion, identity).contradicts
  );
};

/** Ids that name the excluded movie: one shared, none contradicting. */
export const sharesProviderIds = (
  exclusion: ExclusionIdentity,
  ids: Pick<ExclusionIdentity, 'tmdbId' | 'tvdbId'>,
): boolean => {
  const { shares, contradicts } = compareIds(exclusion, { ...ids, path: null });
  return shares && !contradicts;
};

/** Only a shared provider id says it is the movie, enough to move the row. */
export const isExcludedMovieUnderNewId = (
  exclusion: Exclusion,
  item: MediaItem,
): boolean =>
  mayBeExcludedMovie(exclusion, item) &&
  compareIds(exclusion, readExclusionIdentity(item)).shares;

/**
 * Of `items`, the ones an excluded movie may be while its old id is not
 * confirmed present: what a rule run holds. The old id is asked of the
 * server, past the metadata cache, which can still answer for an id the
 * server has just dropped.
 */
export const findHeldItems = async (
  mediaServer: IMediaServerService,
  exclusions: Exclusion[],
  items: MediaItem[],
  libraryId: string,
  onInconclusive: (error: unknown) => void,
): Promise<Set<string>> => {
  const reattachable = exclusions.filter((exclusion) =>
    canReattachExclusion(exclusion, libraryId),
  );
  const matches = new Map<string, Exclusion[]>();
  for (const item of items) {
    const rows = reattachable.filter((exclusion) =>
      mayBeExcludedMovie(exclusion, item),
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
 * each may be under a new id.
 */
export class OrphanedExclusionScan {
  private readonly byId = new Map<string, Exclusion[]>();
  private readonly byFolder = new Map<string, Exclusion[]>();
  private readonly listed = new Map<Exclusion, MediaItem>();
  private readonly candidates = new Map<Exclusion, MediaItem[]>();

  constructor(exclusions: Exclusion[], libraryId: string) {
    const index = (
      map: Map<string, Exclusion[]>,
      key: string,
      row: Exclusion,
    ) => map.set(key, [...(map.get(key) ?? []), row]);

    for (const exclusion of exclusions) {
      if (exclusion.type !== 'movie') {
        continue;
      }
      index(this.byId, exclusion.mediaServerId, exclusion);
      const folder = folderOf(exclusion.path);
      if (folder && canReattachExclusion(exclusion, libraryId)) {
        index(this.byFolder, folder, exclusion);
        this.candidates.set(exclusion, []);
      }
    }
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
        if (mayBeExcludedMovie(exclusion, item)) {
          this.candidates.get(exclusion)?.push(item);
        }
      }
    }
  }

  /** Rows the run listed, with the item as listed now. */
  listings(): { exclusion: Exclusion; item: MediaItem }[] {
    return [...this.listed].map(([exclusion, item]) => ({ exclusion, item }));
  }

  orphans(): OrphanedExclusion[] {
    return [...this.candidates]
      .filter(
        ([exclusion, items]) => !this.listed.has(exclusion) && items.length > 0,
      )
      .map(([exclusion, candidates]) => ({ exclusion, candidates }));
  }
}
