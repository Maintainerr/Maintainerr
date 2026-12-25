import { plural } from '@lingui/core/macro'
import type { StreamystatsItemDetails } from '@maintainerr/contracts'
import WatchStatsPanel, { type WatchStatsView } from '../WatchStatsPanel'

interface StreamystatsStatsPanelProps {
  itemId: string
  itemUrl: string
}

const toView = (data: StreamystatsItemDetails): WatchStatsView => {
  // Named locals so the counts reach the catalog as readable placeholders.
  // Streamystats counts an episode once it has any play session, and a season
  // once any of its episodes does, so neither means finished.
  const watchedEpisodes = data.episodeStats?.watchedEpisodes
  const totalEpisodes = data.episodeStats?.totalEpisodes ?? 0
  const watchedSeasons = data.episodeStats?.watchedSeasons
  const totalSeasons = data.episodeStats?.totalSeasons ?? 0

  return {
    plays: data.totalViews,
    watchTime: data.totalWatchTime,
    completion: data.completionRate,
    lastWatched: data.lastWatched,
    note: data.episodeStats ? (
      <p className="text-xs text-zinc-100/60">
        {plural(totalEpisodes, {
          one: `${watchedEpisodes}/# episode played`,
          other: `${watchedEpisodes}/# episodes played`,
        })}{' '}
        &middot;{' '}
        {plural(totalSeasons, {
          one: `${watchedSeasons}/# season started`,
          other: `${watchedSeasons}/# seasons started`,
        })}
      </p>
    ) : undefined,
    users: data.usersWatched.map((row) => ({
      name: row.user.name ?? row.user.id,
      plays: row.watchCount,
      watchTime: row.totalWatchTime,
      lastWatched: row.lastWatched,
    })),
  }
}

const StreamystatsStatsPanel = ({
  itemId,
  itemUrl,
}: StreamystatsStatsPanelProps) => (
  <WatchStatsPanel
    name="Streamystats"
    path={`/streamystats/items/${itemId}`}
    url={itemUrl}
    toView={toView}
    minHeight="min-h-45 sm:min-h-33"
  />
)

export default StreamystatsStatsPanel
