import { MediaItem, MediaItemType } from '@maintainerr/contracts';
import { MaintainerrLogger } from '../../logging/logs.service';
import { IMediaServerService } from './media-server.interface';

const batchSize = 250;
const warnThreshold = 5000;
// ~2KB per MediaItem in V8 heap. 15,000 items ≈ 60MB with sort copy overhead.
const hardCap = 15000;

/**
 * Every item of a library, in title order, for a sort the media server cannot
 * apply itself: Maintainerr has to rank the whole library before paging it.
 */
export const readWholeLibrary = async (
  mediaServer: IMediaServerService,
  libraryId: string,
  type: MediaItemType | undefined,
  sortKey: string,
  logger: MaintainerrLogger,
): Promise<MediaItem[]> => {
  const allItems: MediaItem[] = [];
  const seenIds = new Set<string>();
  let nextOffset = 0;
  let totalSize = 0;

  while (nextOffset === 0 || allItems.length < totalSize) {
    const result = await mediaServer.getLibraryContents(libraryId, {
      offset: nextOffset,
      limit: batchSize,
      type,
      sort: 'title',
      sortOrder: 'asc',
    });

    totalSize = result.totalSize;

    if (nextOffset === 0 && totalSize > warnThreshold) {
      logger.warn(
        `Library request for ${libraryId} sorted by ${sortKey} requires fetching ${totalSize} items before paging.`,
      );
    }

    if (!result.items.length) {
      // A grouped library can answer a whole window with rows of a kind the
      // query did not ask for, which the adapter drops (#3550), so an empty
      // page mid-library is not the end of it. Skip that window and keep
      // walking; only a page at or past the end stops the loop.
      if (nextOffset + batchSize >= totalSize) {
        break;
      }
      nextOffset += batchSize;
      continue;
    }

    // Adapters drop rows of a kind the query did not ask for (#3550), so a
    // page can come back short. Resuming where the rows ended never skips
    // items; the overlap that costs is dropped here.
    for (const item of result.items) {
      if (!seenIds.has(item.id)) {
        seenIds.add(item.id);
        allItems.push(item);
      }
    }
    nextOffset += result.items.length;

    if (allItems.length >= hardCap) {
      logger.warn(
        `Library request for ${libraryId} sorted by ${sortKey} hit the ${hardCap} item cap (library has ${totalSize} items). Results will be partial.`,
      );
      break;
    }
  }

  return allItems;
};
