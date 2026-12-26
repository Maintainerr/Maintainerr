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
  /** Room for higher totals, so an unwatched item does not move the popup. */
  minHeight?: string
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

const COLLAPSED_USER_ROWS = 5

const WatchStatsPanel = <T,>({
  name,
  path,
  url,
  toView,
  minHeight = 'min-h-30',
}: WatchStatsPanelProps<T>) => {
  const { i18n, t } = useLingui()
  const { data, isPending, isError } = useWatchStats<T>(path)
  const [showAllUsers, setShowAllUsers] = useState(false)
  const view = data ? toView(data) : undefined
  const href = url ?? view?.url
  const users = view?.users ?? []
  const userCount = users.length
  const visibleUsers = showAllUsers
    ? users
    : users.slice(0, COLLAPSED_USER_ROWS)
  const hasUserDates = users.some((user) => user.lastWatched)

  return (
    <div className={`mt-4 ${minHeight} rounded-xl bg-zinc-900/70 p-3`}>
      <div className="flex items-center justify-between">
        <p className="text-sm font-semibold text-white">{name}</p>
        {href ? (
          <BrandLink external href={href} className="text-xs no-underline">
            {t`Open on ${{ provider: name }}`} &rarr;
          </BrandLink>
        ) : null}
      </div>

      {isPending ? (
        <div className="mt-3 flex h-16 items-center">
          <SmallLoadingSpinner className="h-6 w-6" />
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
          <dl
            className={`grid gap-3 ${view.completion != null ? 'grid-cols-2 sm:grid-cols-4' : 'grid-cols-3'}`}
          >
            <div>
              <dt className={termClassName}>
                <Trans>Plays</Trans>
              </dt>
              <dd className="font-medium">{view.plays}</dd>
            </div>
            <div>
              <dt className={termClassName}>
                <Trans>Watch time</Trans>
              </dt>
              <dd className="font-medium">
                {formatWatchTime(view.watchTime ?? 0)}
              </dd>
            </div>
            {view.completion != null ? (
              <div>
                <dt className={termClassName}>
                  <Trans>Avg. completion</Trans>
                </dt>
                <dd className="font-medium">{Math.round(view.completion)}%</dd>
              </div>
            ) : null}
            <div>
              <dt className={termClassName}>
                <Trans>Last played</Trans>
              </dt>
              <dd className="font-medium">
                {formatDate(view.lastWatched, i18n.locale)}
              </dd>
            </div>
          </dl>

          {view.note}

          {userCount > 0 ? (
            <div className="overflow-hidden rounded-lg border border-zinc-700/50">
              <table className="w-full text-left text-xs">
                <thead className="bg-zinc-800/60 text-zinc-100">
                  <tr>
                    <th className="px-1 py-1 font-medium max-sm:w-full sm:px-2">
                      <Trans>User</Trans>
                    </th>
                    <th className="px-1 py-1 text-right font-medium sm:px-2">
                      <Trans>Plays</Trans>
                    </th>
                    <th className="px-1 py-1 text-right font-medium sm:px-2">
                      <Trans>Watch time</Trans>
                    </th>
                    {hasUserDates ? (
                      <th className="px-1 py-1 text-right font-medium sm:px-2">
                        <Trans>Last played</Trans>
                      </th>
                    ) : null}
                  </tr>
                </thead>
                <tbody>
                  {visibleUsers.map((user, index) => (
                    <tr key={index} className="border-t border-zinc-700/50">
                      <td className="px-1 py-1 wrap-anywhere text-zinc-100 sm:px-2">
                        {user.name}
                      </td>
                      <td className="px-1 py-1 text-right sm:px-2">
                        {user.plays}
                      </td>
                      <td className="px-1 py-1 text-right whitespace-nowrap sm:px-2">
                        {formatWatchTime(user.watchTime)}
                      </td>
                      {hasUserDates ? (
                        <td className="px-1 py-1 text-right sm:px-2">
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
                  onClick={() => setShowAllUsers(!showAllUsers)}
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
