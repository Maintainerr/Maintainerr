import type { MediaItem } from '@maintainerr/contracts';
import type { IMediaServerService } from './media-server.interface';

/**
 * The items that hold the files of a show or season: its episodes, read one
 * season at a time. A movie or episode holds its own. Throws when a list
 * cannot be read, which must not pass for a smaller show.
 */
export const getItemsWithFiles = async (
  mediaServer: IMediaServerService,
  item: MediaItem,
): Promise<MediaItem[]> => {
  if (item.type !== 'show' && item.type !== 'season') return [item];

  const children = await mediaServer.getChildrenMetadata(
    item.id,
    item.type === 'show' ? 'season' : 'episode',
    true,
  );
  const items: MediaItem[] = [];
  for (const child of children) {
    items.push(...(await getItemsWithFiles(mediaServer, child)));
  }
  return items;
};
