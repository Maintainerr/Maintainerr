import { ClipboardCopyIcon } from '@heroicons/react/solid'
import { Trans, useLingui } from '@lingui/react/macro'
import {
  summarizeMediaStorage,
  toLocalMediaPath,
  type MediaItem,
} from '@maintainerr/contracts'
import { useMediaStorageSummary } from '../../../../api/media-server'
import { copyToClipboard } from '../../../../utils/copyToClipboard'
import { formatBytes } from '../../../../utils/formatBytes'
import { SmallLoadingSpinner } from '../../LoadingSpinner'
import ServarrLinks from './ServarrLinks'

const termClassName = 'text-xs tracking-wide text-zinc-100/60 uppercase'

const MediaStoragePanel = ({ item }: { item: MediaItem | null }) => {
  const { t } = useLingui()
  const query = useMediaStorageSummary(item?.id ?? '')
  const hasEpisodes = item?.type === 'show' || item?.type === 'season'
  // A movie or episode carries its own files, so only the others are read.
  const summary =
    hasEpisodes || !item?.mediaSources
      ? query.data
      : summarizeMediaStorage([item])
  const paths = hasEpisodes
    ? [toLocalMediaPath(item.path)]
    : item?.mediaSources?.flatMap(
        (source) => source.files?.map((file) => file.path) ?? [],
      )

  const atLeast = (amount: string, exact: boolean) =>
    exact ? amount : t`At least ${{ amount }}`
  const size =
    summary?.sizeBytes == null
      ? t`Unknown`
      : atLeast(formatBytes(summary.sizeBytes), summary.complete)
  const fileCount =
    summary && (summary.fileCount || summary.allFilesListed)
      ? atLeast(String(summary.fileCount), summary.allFilesListed)
      : t`Unknown`

  return (
    <div className="mt-4 min-h-30 rounded-xl bg-zinc-900/70 p-3 text-sm">
      <div className="flex flex-wrap items-center gap-x-3">
        <p className="font-semibold text-white">
          <Trans>Files and Storage</Trans>
        </p>
        {/* There without links too, so those that arrive late move nothing. More
            than fit are swiped into view, as the tabs are. */}
        <div className="hide-scrollbar flex min-h-4 min-w-16 flex-1 justify-end-safe gap-3 overflow-x-auto">
          {item ? <ServarrLinks item={item} /> : null}
        </div>
      </div>
      <dl className="mt-2 mb-3 grid grid-cols-2 gap-3 font-medium text-zinc-100">
        <div>
          <dt className={termClassName}>
            <Trans>Size</Trans>
          </dt>
          <dd>
            {query.isFetching ? (
              <SmallLoadingSpinner className="h-5 w-5" />
            ) : hasEpisodes && !summary ? (
              <button
                type="button"
                className={`underline ${query.isError ? 'text-error-400' : 'text-maintainerr-600 hover:text-maintainerr'}`}
                onClick={() => void query.refetch()}
              >
                {query.isError ? (
                  <Trans>Failed, try again</Trans>
                ) : (
                  <Trans>Calculate</Trans>
                )}
              </button>
            ) : summary ? (
              size
            ) : (
              '-'
            )}
          </dd>
        </div>
        <div>
          <dt className={termClassName}>
            <Trans>Files</Trans>
          </dt>
          <dd>{summary ? fileCount : '-'}</dd>
        </div>
      </dl>
      <div className="space-y-2">
        {[...new Set(paths)].map((path) =>
          path ? (
            <div key={path} className="flex items-center gap-2 text-zinc-100">
              {/* On one line, so a long path does not make the panel higher. */}
              <p className="flex-1 truncate font-mono text-xs" title={path}>
                {path}
              </p>
              <button
                type="button"
                className="text-maintainerr-600 hover:text-maintainerr"
                onClick={() => void copyToClipboard(path)}
                title={t`Copy path to clipboard`}
                aria-label={t`Copy path to clipboard`}
              >
                <ClipboardCopyIcon className="h-4 w-4" />
              </button>
            </div>
          ) : null,
        )}
      </div>
    </div>
  )
}

export default MediaStoragePanel
