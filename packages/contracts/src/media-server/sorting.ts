export const tracearrSortFields = [
  'tracearrPlays',
  'tracearrWatchTime',
] as const

export const mediaLibrarySortFields = [
  'title',
  'airDate',
  'addedAt',
  'rating',
  'watchCount',
  'manual',
  'excluded',
  'studio',
  ...tracearrSortFields,
] as const

export type MediaLibrarySortField = (typeof mediaLibrarySortFields)[number]

// No media server knows these, so Maintainerr sorts by them itself.
export const mediaLibraryStatusSortFields = [
  'manual',
  'excluded',
  ...tracearrSortFields,
] as const

export type MediaLibraryStatusSortField =
  (typeof mediaLibraryStatusSortFields)[number]

export const mediaSortOrders = ['asc', 'desc'] as const

export type MediaSortOrder = (typeof mediaSortOrders)[number]

export const collectionMediaSortFields = [
  ...mediaLibrarySortFields,
  'deleteSoonest',
] as const

export type CollectionMediaSortField =
  (typeof collectionMediaSortFields)[number]

export type MediaLibrarySortKey = `${MediaLibrarySortField}.${MediaSortOrder}`

export type MediaServerCollectionSort =
  `${CollectionMediaSortField}.${MediaSortOrder}`

export interface MediaLibrarySortParams {
  sort: MediaLibrarySortField
  sortOrder: MediaSortOrder
}

export interface CollectionMediaSortParams {
  sort: CollectionMediaSortField
  sortOrder: MediaSortOrder
}
