import { MediaServerType } from '@maintainerr/contracts'
import { useSettings } from '../api/settings'
import type { WatchStatsSource } from '../components/Common/MediaLibrarySortControl'

/** The statistics services a browsing view can be sorted by. */
export const useWatchStatsSortSources = (): WatchStatsSource[] => {
  const { data: settings } = useSettings()
  const sources: WatchStatsSource[] = []
  if (settings?.tracearr_url) {
    sources.push('tracearr')
  }
  // Streamystats only reads Jellyfin items.
  if (
    settings?.streamystats_url &&
    settings.media_server_type === MediaServerType.JELLYFIN
  ) {
    sources.push('streamystats')
  }
  return sources
}
