import { MediaItem } from '@maintainerr/contracts';
import { Exclusion } from '../entities/exclusion.entities';

/** A movie's TMDB id and file as its media server reports them. */
export const readMovieIdentity = (
  item: MediaItem,
): Pick<Exclusion, 'tmdbId' | 'path'> => {
  if (item.type !== 'movie') {
    return { tmdbId: null, path: null };
  }

  const tmdbId = item.providerIds?.tmdb
    ?.map(Number)
    .find((id) => Number.isInteger(id) && id > 0);
  return { tmdbId: tmdbId ?? null, path: item.path ?? null };
};

export const folderOf = (
  path: string | null | undefined,
): string | undefined => {
  if (!path) {
    return undefined;
  }

  const end = Math.max(path.lastIndexOf('/'), path.lastIndexOf('\\'));
  return end >= 0 ? path.slice(0, end) : undefined;
};

/** Whether a rule run can find the excluded movie again under another id. */
export const hasMovieIdentity = (
  exclusion: Pick<Exclusion, 'tmdbId' | 'path'>,
): boolean =>
  exclusion.tmdbId != null && folderOf(exclusion.path) !== undefined;

/** The excluded movie under another id: its TMDB id, in its folder. The folder
 * keeps a copy of the movie in another library out. */
export const isMovedMovie = (
  exclusion: Exclusion,
  item: MediaItem,
): boolean => {
  const { tmdbId, path } = readMovieIdentity(item);
  const folder = folderOf(path);

  return (
    tmdbId !== null &&
    tmdbId === exclusion.tmdbId &&
    folder !== undefined &&
    folder === folderOf(exclusion.path)
  );
};
