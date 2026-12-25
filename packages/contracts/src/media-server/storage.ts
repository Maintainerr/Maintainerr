import type { MediaItem } from './types'

/**
 * A path from the media server, unless it is a URL. Jellyfin and Emby report
 * the stream URL of a remote or .strm source there, and it can carry
 * credentials.
 */
export const toLocalMediaPath = (
  path: string | null | undefined,
): string | undefined => (path && !path.includes('://') ? path : undefined)

export interface MediaStorageSummary {
  /** Every file was read and reported a size. */
  complete: boolean
  /** Sum of the known sizes; null when none is known. */
  sizeBytes: number | null
  fileCount: number
}

const isUsableSize = (size: number | undefined): size is number =>
  size != null && Number.isFinite(size) && size >= 0

/**
 * The storage the files of these items take, each file counted once where two
 * episodes or two versions list it. Fail-closed: an item without media
 * sources, a file without a size or a part the server did not list makes the
 * summary incomplete rather than smaller.
 */
export const summarizeMediaStorage = (
  items: MediaItem[],
  readComplete = true,
): MediaStorageSummary => {
  const sizes = new Map<string, number | undefined>()
  let unlistedFiles = 0
  let complete = readComplete

  for (const item of items) {
    if (!item.mediaSources.length) {
      complete = false
      continue
    }
    for (const source of item.mediaSources) {
      const files = source.files?.length
        ? source.files
        : [{ sizeBytes: source.sizeBytes }]
      files.forEach((file, index) => {
        const key =
          file.path ?? `${item.id}:${source.id}:${file.id ?? String(index)}`
        if (sizes.has(key)) return
        const size = isUsableSize(file.sizeBytes) ? file.sizeBytes : undefined
        if (size === undefined) complete = false
        sizes.set(key, size)
      })
      if (source.partCount != null && source.partCount > files.length) {
        unlistedFiles += source.partCount - files.length
        complete = false
      }
    }
  }

  const known = [...sizes.values()].filter(isUsableSize)
  return {
    complete,
    // A complete read of no files is a real 0, not an unknown size.
    sizeBytes:
      known.length || complete
        ? known.reduce((sum, size) => sum + size, 0)
        : null,
    fileCount: sizes.size + unlistedFiles,
  }
}
