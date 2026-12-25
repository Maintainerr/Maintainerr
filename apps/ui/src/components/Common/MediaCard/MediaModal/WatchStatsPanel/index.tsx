import { Plural, Trans, useLingui } from '@lingui/react/macro'
import type { MediaWatchStats } from '@maintainerr/contracts'
import { useState, type ReactNode } from 'react'
import { useWatchStats } from '../../../../../api/watchStats'
import BrandLink from '../../../BrandLink'
import { SmallLoadingSpinner } from '../../../LoadingSpinner'

export interface WatchStatsView extends Omit<MediaWatchStats, 'watchTime'> {
  /** Percent. Shown next to the total watch time when a service has it. */
  completion?: number
  watchTime?: number
  note?: ReactNode
}

interface WatchStatsPanelProps<T> {
  /** The service's name: a brand, so never translated. */
  name: string
  path: string
  /** For a service whose item link is known without its statistics. */
  url?: string
  toView: (data: T) => WatchStatsView
  /** Whether the service reports a completion, so the loading panel can lay
   * out the same totals. */
  hasCompletion?: boolean
}

// The app locale, not the browser's - the labels beside these dates follow
// the language picker, so the date format has to follow it too.
const formatDate = (value: string | null, locale: string): string => {
  if (!value) return '-'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return '-'
  return date.toLocaleDateString(locale)
}

const formatWatchTime = (seconds: number): string => {
  if (!seconds || seconds <= 0) return '0m'
  if (seconds < 60) return '<1m'
  const totalMinutes = Math.round(seconds / 60)
  if (totalMinutes < 60) return `${totalMinutes}m`
  const hours = Math.floor(totalMinutes / 60)
  const minutes = totalMinutes % 60
  return minutes === 0 ? `${hours}h` : `${hours}h ${minutes}m`
}

const termClassName = 'text-xs tracking-wide text-zinc-100/60 uppercase'

// Rows shown before the per-user table collapses behind a toggle.
const COLLAPSED_USER_ROWS = 5

const WatchStatsPanel = <T,>({
  name,
  path,
  url,
  toView,
  hasCompletion = false,
}: WatchStatsPanelProps<T>) => {
  const { i18n, t } = useLingui()
  const { data, isPending, isError } = useWatchStats<T>(path)
  const [showAllUsers, setShowAllUsers] = useState(false)
  const view = data ? toView(data) : undefined
  const href = url ?? view?.url
  const hasUserDates = view?.users.some((user) => user.lastWatched) ?? false
  const userCount = view?.users.length ?? 0

  const renderSummary = (
    summary: Pick<
      WatchStatsView,
      'plays' | 'watchTime' | 'completion' | 'lastWatched' | 'note'
    >,
  ) => (
    <>
      <dl
        className={
          summary.completion != null
            ? 'grid grid-cols-2 gap-3 sm:grid-cols-4'
            : 'grid grid-cols-3 gap-3'
        }
      >
        <div>
          <dt className={termClassName}>
            <Trans>Plays</Trans>
          </dt>
          <dd className="font-medium">{summary.plays}</dd>
        </div>
        <div>
          <dt className={termClassName}>
            <Trans>Watch time</Trans>
          </dt>
          <dd className="font-medium">
            {formatWatchTime(summary.watchTime ?? 0)}
          </dd>
        </div>
        {summary.completion != null ? (
          <div>
            <dt className={termClassName}>
              <Trans>Average Completion</Trans>
            </dt>
            <dd className="font-medium">{Math.round(summary.completion)}%</dd>
          </div>
        ) : null}
        <div>
          <dt className={termClassName}>
            <Trans>Last played</Trans>
          </dt>
          <dd className="font-medium">
            {formatDate(summary.lastWatched, i18n.locale)}
          </dd>
        </div>
      </dl>

      {/* One footnote block: the service's own note about this item first,
              then the note that applies to every service. */}
      <div className="space-y-1">
        {summary.note}
        {/* Tautulli (past its ignore interval), Tracearr and Streamystats
                all count a session as a play however far it got. */}
        <p className="text-xs text-zinc-100/60">
          <Trans>Includes recorded plays that were not completed.</Trans>
        </p>
      </div>
    </>
  )

  return (
    <div className="mt-4 min-h-30 rounded-xl bg-zinc-900/70 p-3">
      <div className="flex items-center justify-between">
        <p className="text-sm font-semibold text-white">{name}</p>
        {href ? (
          <BrandLink external href={href} className="text-xs no-underline">
            {t`Open on ${{ provider: name }}`} &rarr;
          </BrandLink>
        ) : null}
      </div>

      {isPending ? (
        // The totals of an item nobody played, kept invisible, hold the
        // loaded panel's height so the popup does not move when they arrive.
        <div className="relative mt-2 text-sm">
          <div className="invisible space-y-3" aria-hidden="true">
            {renderSummary({
              plays: 0,
              watchTime: 0,
              completion: hasCompletion ? 0 : undefined,
              lastWatched: null,
            })}
          </div>
          <div className="absolute inset-0 flex items-center">
            <SmallLoadingSpinner className="h-6 w-6" />
          </div>
        </div>
      ) : isError ? (
        <p className="mt-2 text-sm text-error-400">
          <Trans>Failed to load {name} data</Trans>
        </p>
      ) : !view ? (
        <p className="mt-2 text-sm text-zinc-100/80">
          <Trans>No watch history recorded yet.</Trans>
        </p>
      ) : (
        <div className="mt-2 space-y-3 text-sm text-zinc-100">
          {renderSummary(view)}

          {view.users.length > 0 ? (
            <div className="overflow-hidden rounded-lg border border-zinc-700/50">
              <table className="w-full text-left text-xs">
                <thead className="bg-zinc-800/60 text-zinc-100">
                  <tr>
                    <th className="px-2 py-1 font-medium">
                      <Trans>User</Trans>
                    </th>
                    <th className="px-2 py-1 text-right font-medium">
                      <Trans>Plays</Trans>
                    </th>
                    <th className="px-2 py-1 text-right font-medium">
                      <Trans>Watch time</Trans>
                    </th>
                    {hasUserDates ? (
                      <th className="px-2 py-1 text-right font-medium">
                        <Trans>Last played</Trans>
                      </th>
                    ) : null}
                  </tr>
                </thead>
                <tbody>
                  {(showAllUsers
                    ? view.users
                    : view.users.slice(0, COLLAPSED_USER_ROWS)
                  ).map((user, index) => (
                    <tr key={index} className="border-t border-zinc-700/50">
                      <td className="px-2 py-1 wrap-anywhere text-zinc-100">
                        {user.name}
                      </td>
                      <td className="px-2 py-1 text-right">{user.plays}</td>
                      <td className="px-2 py-1 text-right">
                        {formatWatchTime(user.watchTime)}
                      </td>
                      {hasUserDates ? (
                        <td className="px-2 py-1 text-right">
                          {formatDate(user.lastWatched, i18n.locale)}
                        </td>
                      ) : null}
                    </tr>
                  ))}
                </tbody>
              </table>
              {userCount > COLLAPSED_USER_ROWS ? (
                <button
                  type="button"
                  className="w-full border-t border-zinc-700/50 px-2 py-1 text-left text-xs text-zinc-100/80 underline hover:text-white"
                  aria-expanded={showAllUsers}
                  onClick={() => setShowAllUsers((value) => !value)}
                >
                  {showAllUsers ? (
                    <Trans>Show fewer users</Trans>
                  ) : (
                    <Plural value={userCount} other="Show all # users" />
                  )}
                </button>
              ) : null}
            </div>
          ) : null}
        </div>
      )}
    </div>
  )
}

export default WatchStatsPanel
