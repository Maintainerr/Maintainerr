import type {
  MediaItem,
  MediaStorageDetails,
  MediaStorageFile,
} from '@maintainerr/contracts';
import type { IMediaServerService } from './media-server.interface';

/** Caps the response for a show with an unusually long episode list. */
const MAX_STORAGE_FILES = 10_000;

/**
 * A media source's path, unless it is a URL. Jellyfin and Emby report the
 * stream URL of a remote or .strm source there, and it can carry credentials.
 */
export const toLocalMediaPath = (
  path: string | null | undefined,
): string | undefined => (path && !path.includes('://') ? path : undefined);

const isUsableSize = (size: number | undefined): size is number =>
  size != null && Number.isFinite(size) && size >= 0;

/**
 * The files of one item and the storage they take, for the media details.
 * A show or season is read episode by episode, so this is for a single item a
 * user opened, never for a library listing or a rule run.
 *
 * Fail-closed: an unread season, a missing size or an item without media
 * sources makes the result incomplete rather than smaller.
 */
export const getMediaStorageDetails = async (
  mediaServer: IMediaServerService,
  itemId: string,
): Promise<MediaStorageDetails> => {
  let item: MediaItem | undefined;
  try {
    item = await mediaServer.getMetadata(itemId);
  } catch {
    item = undefined;
  }
  if (!item) {
    return { complete: false, sizeBytes: null, files: [] };
  }

  const files = new Map<string, MediaStorageFile>();
  const read = { complete: true };

  const addFiles = (media: MediaItem, season?: MediaItem): void => {
    if (!media.mediaSources.length) {
      read.complete = false;
      return;
    }
    for (const source of media.mediaSources) {
      const parts = source.files?.length
        ? source.files
        : [{ sizeBytes: source.sizeBytes }];
      parts.forEach((part, index) => {
        // A file two episodes share, or two versions list, counts once.
        const key = part.path ?? `${media.id}:${source.id}:${part.id ?? index}`;
        if (files.has(key)) return;
        if (files.size >= MAX_STORAGE_FILES) {
          read.complete = false;
          return;
        }
        const size = isUsableSize(part.sizeBytes) ? part.sizeBytes : undefined;
        if (size === undefined) read.complete = false;
        files.set(key, {
          id: part.id,
          path: part.path,
          sizeBytes: size,
          itemId: media.id,
          title: media.title,
          sourceId: source.id,
          episodeNumber: media.type === 'episode' ? media.index : undefined,
          seasonId: season?.id,
          seasonNumber: season?.index,
          seasonTitle: season?.title || undefined,
          videoResolution: source.videoResolution,
          videoCodec: source.videoCodec,
          audioCodec: source.audioCodec,
          container: source.container,
        });
      });
    }
  };

  // Strict reads: a failed list must not read as a season without episodes.
  const readChildren = async (
    parent: MediaItem,
    childType: 'season' | 'episode',
  ): Promise<MediaItem[] | undefined> => {
    try {
      return await mediaServer.getChildrenMetadata(parent.id, childType, true);
    } catch {
      read.complete = false;
      return undefined;
    }
  };

  // One season at a time, like the collection size sweep, so a long-running
  // show does not open a request per season at once.
  if (item.type === 'show' || item.type === 'season') {
    const seasons =
      item.type === 'show'
        ? ((await readChildren(item, 'season')) ?? [])
        : [item];
    for (const season of seasons) {
      for (const episode of (await readChildren(season, 'episode')) ?? []) {
        addFiles(episode, season);
      }
    }
  } else {
    addFiles(item);
  }

  const sizes = [...files.values()]
    .map((file) => file.sizeBytes)
    .filter(isUsableSize);
  return {
    itemType: item.type,
    complete: read.complete,
    // A complete read of no files is a real 0, not an unknown size.
    sizeBytes:
      sizes.length || read.complete
        ? sizes.reduce((sum, size) => sum + size, 0)
        : null,
    folder:
      item.type === 'show' || item.type === 'season' ? item.path : undefined,
    files: [...files.values()],
  };
};
