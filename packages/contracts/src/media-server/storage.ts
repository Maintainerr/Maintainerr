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
  /** False when a version came without its files: `fileCount` is a minimum. */
  allFilesListed: boolean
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
  let allFilesListed = true

  for (const { id, mediaSources, partCount } of items) {
    const files = mediaSources.flatMap((source) => source.files ?? [])
    files.forEach((file, index) => {
      const key = file.path ?? `${id}:${String(index)}`
      sizes.set(key, sizes.get(key) ?? file.sizeBytes)
    })
    unlisted += Math.max(0, (partCount ?? 1) - 1)
    allFilesListed &&=
      mediaSources.length > 0 &&
      mediaSources.every((source) => source.files?.length)
  }

  const known = [...sizes.values()].filter((size) => size != null)
  const complete =
    allFilesListed && unlisted === 0 && known.length === sizes.size
  return {
    complete,
    allFilesListed,
    sizeBytes:
      known.length > 0 || complete
        ? known.reduce((sum, size) => sum + size, 0)
        : null,
    fileCount: sizes.size + unlisted,
  }
}
