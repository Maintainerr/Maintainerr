import { ClipboardCopyIcon } from '@heroicons/react/solid'
import { Trans, useLingui } from '@lingui/react/macro'
import {
  summarizeMediaStorage,
  toLocalMediaPath,
  type MediaItem,
} from '@maintainerr/contracts'
import { useState } from 'react'
import { useMediaStorageSummary } from '../../../../api/media-server'
import { copyToClipboard } from '../../../../utils/copyToClipboard'
import { formatBytes } from '../../../../utils/formatBytes'
import { SmallLoadingSpinner } from '../../LoadingSpinner'

const termClassName = 'text-xs tracking-wide text-zinc-100/60 uppercase'

const CopyablePath = ({ path }: { path: string }) => {
  const { t } = useLingui()

  return (
    <div className="flex items-center gap-2">
      {/* One line, so a long path cannot change the panel's height: the
          tooltip shows it whole, and the button copies it whole. */}
      <p
        className="min-w-0 flex-1 truncate font-mono text-xs select-all"
        title={path}
      >
        {path}
      </p>
      <button
        type="button"
        className="shrink-0 text-maintainerr-600 hover:text-maintainerr"
        onClick={() => void copyToClipboard(path)}
        title={t`Copy path to clipboard`}
        aria-label={t`Copy path to clipboard`}
      >
        <ClipboardCopyIcon className="h-4 w-4" />
      </button>
    </div>
  )
}

// Each file once, as the summary counts them.
const filePaths = (item: MediaItem): string[] => [
  ...new Set(
    item.mediaSources.flatMap((source) =>
      (source.files ?? []).flatMap((file) => (file.path ? [file.path] : [])),
    ),
  ),
]

// The size and the paths of an item, taken from the metadata the popup
// already holds. A show's or season's total needs every season read, so it
// waits until asked for.
const MediaStoragePanel = ({ item: metadata }: { item: MediaItem | null }) => {
  const { t } = useLingui()
  // A partial payload must not take the popup down with it.
  const item = metadata && {
    ...metadata,
    mediaSources: metadata.mediaSources ?? [],
  }
  const aggregate = item?.type === 'show' || item?.type === 'season'
  const [requested, setRequested] = useState(false)
  const query = useMediaStorageSummary(item?.id ?? '', aggregate && requested)
  const summary = !item
    ? undefined
    : aggregate
      ? query.data
      : summarizeMediaStorage([item])
  const paths = !item
    ? []
    : aggregate
      ? [toLocalMediaPath(item.path)].flatMap((path) => (path ? [path] : []))
      : filePaths(item)

  const size =
    summary == null
      ? '-'
      : summary.sizeBytes == null
        ? t`Unknown`
        : summary.complete
          ? formatBytes(summary.sizeBytes)
          : t`At least ${{ size: formatBytes(summary.sizeBytes) }}`
  // No file read and none confirmed absent is an unknown count, not 0.
  const fileCount =
    summary == null
      ? '-'
      : summary.fileCount === 0 && !summary.complete
        ? t`Unknown`
        : summary.fileCount

  return (
    <div className="mt-4 min-h-30 rounded-xl bg-zinc-900/70 p-3">
      <p className="text-sm font-semibold text-white">
        <Trans>Files and Storage</Trans>
      </p>

      <div className="mt-2 space-y-3 text-sm text-zinc-100">
        <dl className="grid grid-cols-3 gap-3">
          <div>
            <dt className={termClassName}>
              <Trans>Size</Trans>
            </dt>
            <dd className="font-medium">
              {aggregate && !requested ? (
                <button
                  type="button"
                  className="text-maintainerr-600 underline hover:text-maintainerr"
                  onClick={() => setRequested(true)}
                >
                  <Trans>Calculate</Trans>
                </button>
              ) : query.isFetching ? (
                <SmallLoadingSpinner className="h-5 w-5" />
              ) : query.isError ? (
                <span className="text-error-400">
                  <Trans>Failed to read</Trans>
                </span>
              ) : (
                size
              )}
            </dd>
          </div>
          <div>
            <dt className={termClassName}>
              <Trans>Files</Trans>
            </dt>
            <dd className="font-medium">{fileCount}</dd>
          </div>
        </dl>

        {paths.map((path) => (
          <CopyablePath key={path} path={path} />
        ))}
      </div>
    </div>
  )
}

export default MediaStoragePanel
