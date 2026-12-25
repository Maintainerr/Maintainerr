import {
  summarizeMediaStorage,
  type MediaItem,
  type MediaStorageSummary,
} from '@maintainerr/contracts';
import type { IMediaServerService } from './media-server.interface';

/**
 * The storage a show's or season's episodes take, for the media details. It
 * reads one season at a time, so it is for a single item a user asked about,
 * never for a library listing or a rule run. A movie or episode summarizes its
 * own files.
 *
 * Fail-closed: an unread item or season makes the result incomplete rather
 * than smaller.
 */
export const getMediaStorageSummary = async (
  mediaServer: IMediaServerService,
  itemId: string,
): Promise<MediaStorageSummary> => {
  let item: MediaItem | undefined;
  try {
    item = await mediaServer.getMetadata(itemId);
  } catch {
    item = undefined;
  }
  if (!item) {
    return { complete: false, sizeBytes: null, fileCount: 0 };
  }
  if (item.type !== 'show' && item.type !== 'season') {
    return summarizeMediaStorage([item]);
  }

  let readComplete = true;
  // Strict reads: a failed list must not read as a season without episodes.
  const readChildren = async (
    parent: MediaItem,
    childType: 'season' | 'episode',
  ): Promise<MediaItem[]> => {
    try {
      return await mediaServer.getChildrenMetadata(parent.id, childType, true);
    } catch {
      readComplete = false;
      return [];
    }
  };

  const seasons =
    item.type === 'show' ? await readChildren(item, 'season') : [item];
  const episodes: MediaItem[] = [];
  for (const season of seasons) {
    episodes.push(...(await readChildren(season, 'episode')));
  }
  return summarizeMediaStorage(episodes, readComplete);
};
