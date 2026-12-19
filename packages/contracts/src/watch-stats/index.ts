/**
 * Per-item watch statistics for the media modal, in one shape for every
 * statistics service that has no richer payload of its own.
 */
export interface MediaWatchStats {
  /** The item's page on the statistics service, when it has one. */
  url?: string
  plays: number
  /** Seconds. */
  watchTime: number
  /** ISO date-time. */
  lastWatched: string | null
  users: MediaWatchStatsUser[]
}

export interface MediaWatchStatsUser {
  name: string
  plays: number
  /** Seconds. */
  watchTime: number
  lastWatched: string | null
}

/**
 * Sorts by a statistics service's per-item totals. No media server can apply
 * them, so Maintainerr ranks the whole listing itself before paging it.
 */
export const watchStatsSortFields = [
  'tracearrPlays',
  'tracearrWatchTime',
  'streamystatsPlays',
  'streamystatsWatchTime',
] as const

export type WatchStatsSortField = (typeof watchStatsSortFields)[number]
