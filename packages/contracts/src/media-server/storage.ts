import type { MediaItem } from './types'

/**
 * Jellyfin and Emby give the stream URL of a remote or .strm source as its
 * path, and that URL can carry credentials.
 */
export const toLocalMediaPath = (
  path: string | null | undefined,
): string | undefined => (path && !path.includes('://') ? path : undefined)

export interface MediaStorageSummary {
  /** False when a size or a file is missing: `sizeBytes` is a minimum then. */
  complete: boolean
  /** Null when no size is known. */
  sizeBytes: number | null
  fileCount: number
}

/** Adds up the files of these items. A file two episodes share counts once. */
export const summarizeMediaStorage = (
  items: MediaItem[],
): MediaStorageSummary => {
  const sizes = new Map<string, number | undefined>()
  let unlisted = 0
  let complete = true

  for (const item of items) {
    const files = item.mediaSources.flatMap((source) => source.files ?? [])
    files.forEach((file, index) =>
      sizes.set(file.path ?? `${item.id}:${String(index)}`, file.sizeBytes),
    )
    unlisted += Math.max(0, (item.partCount ?? 1) - 1)
    complete &&= files.length > 0
  }

  const known = [...sizes.values()].filter((size) => size != null)
  complete &&= unlisted === 0 && known.length === sizes.size
  return {
    complete,
    sizeBytes:
      known.length > 0 || complete
        ? known.reduce((sum, size) => sum + size, 0)
        : null,
    fileCount: sizes.size + unlisted,
  }
}
