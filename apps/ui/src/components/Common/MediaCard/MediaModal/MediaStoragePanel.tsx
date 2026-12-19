import { ClipboardCopyIcon } from '@heroicons/react/solid'
import { Plural, Trans, useLingui } from '@lingui/react/macro'
import type { MediaStorageFile } from '@maintainerr/contracts'
import { useState } from 'react'
import { useMediaStorageDetails } from '../../../../api/media-server'
import { copyToClipboard } from '../../../../utils/copyToClipboard'
import { formatBytes } from '../../../../utils/formatBytes'
import { SmallLoadingSpinner } from '../../LoadingSpinner'

const termClassName = 'text-xs tracking-wide text-zinc-100/60 uppercase'

const fileName = (path: string): string =>
  path.slice(Math.max(path.lastIndexOf('/'), path.lastIndexOf('\\')) + 1) ||
  path

const sumSizes = (files: MediaStorageFile[]): number | null => {
  const sizes = files.flatMap((file) =>
    file.sizeBytes != null ? [file.sizeBytes] : [],
  )
  return sizes.length ? sizes.reduce((sum, size) => sum + size, 0) : null
}

// Copies the full path, also where only the file name is shown.
const CopyablePath = ({ path, label }: { path: string; label: string }) => {
  const { t } = useLingui()

  return (
    <div className="flex items-start gap-2">
      <p
        className="min-w-0 flex-1 font-mono text-xs break-all select-all"
        title={path}
      >
        {label}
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

// Within a season the episode heads the row and its folder is implied, so the
// file name is enough. A movie or a single episode lists its full paths.
const FileRow = ({
  file,
  inSeason,
}: {
  file: MediaStorageFile
  inSeason: boolean
}) => {
  const { t } = useLingui()
  const details = [
    file.sizeBytes != null ? formatBytes(file.sizeBytes) : t`Unknown`,
    file.videoResolution,
    file.videoCodec,
    file.audioCodec,
    file.container,
  ].filter(Boolean)

  return (
    <li className="py-2 first:pt-0 last:pb-0">
      {inSeason ? (
        <p className="font-medium">
          {file.episodeNumber != null ? (
            <span className="mr-2 text-zinc-100/60 tabular-nums">
              {String(file.episodeNumber).padStart(2, '0')}
            </span>
          ) : null}
          {file.title}
        </p>
      ) : null}
      {file.path ? (
        <CopyablePath
          path={file.path}
          label={inSeason ? fileName(file.path) : file.path}
        />
      ) : null}
      <p className="text-xs text-zinc-100/60">{details.join(' · ')}</p>
    </li>
  )
}

const SeasonGroup = ({ files }: { files: MediaStorageFile[] }) => {
  // Rendered once opened: a long-running show can list thousands of files.
  const [open, setOpen] = useState(false)
  const { seasonTitle, seasonNumber } = files[0]
  const fileCount = files.length
  const size = sumSizes(files)

  return (
    <details
      className="rounded-lg border border-zinc-700/50"
      onToggle={(event) => setOpen(event.currentTarget.open)}
    >
      <summary className="cursor-pointer px-3 py-2">
        <span className="font-medium">
          {seasonTitle ||
            (seasonNumber != null ? (
              <Trans>Season {seasonNumber}</Trans>
            ) : (
              <Trans>Other episodes</Trans>
            ))}
        </span>
        <span className="ml-3 text-xs text-zinc-100/60">
          <Plural value={fileCount} one="# file" other="# files" />
          {size != null ? ` · ${formatBytes(size)}` : null}
        </span>
      </summary>
      {open ? (
        <ul className="divide-y divide-zinc-700/50 border-t border-zinc-700/50 p-3">
          {files.map((file, index) => (
            <FileRow key={index} file={file} inSeason />
          ))}
        </ul>
      ) : null}
    </details>
  )
}

const groupBySeason = (files: MediaStorageFile[]): MediaStorageFile[][] => {
  const seasons = new Map<string, MediaStorageFile[]>()
  for (const file of files) {
    const key = file.seasonId ?? ''
    const season = seasons.get(key)
    if (season) season.push(file)
    else seasons.set(key, [file])
  }
  return [...seasons.values()]
}

const MediaStoragePanel = ({ itemId }: { itemId: string }) => {
  const { t } = useLingui()
  const { data, isPending, isError } = useMediaStorageDetails(itemId)
  const total =
    data?.sizeBytes == null
      ? t`Unknown`
      : data.complete
        ? formatBytes(data.sizeBytes)
        : t`At least ${{ size: formatBytes(data.sizeBytes) }}`
  const grouped = data?.itemType === 'show' || data?.itemType === 'season'

  return (
    <div className="mt-4 min-h-30 rounded-xl bg-zinc-900/70 p-3">
      <p className="text-sm font-semibold text-white">
        <Trans>Files and Storage</Trans>
      </p>

      {isPending ? (
        <div className="mt-3 flex h-16 items-center">
          <SmallLoadingSpinner className="h-6 w-6" />
        </div>
      ) : isError ? (
        <p className="mt-2 text-sm text-error-400">
          <Trans>Failed to load file information</Trans>
        </p>
      ) : (
        <div className="mt-2 space-y-3 text-sm text-zinc-100">
          <dl className="grid grid-cols-3 gap-3">
            <div>
              <dt className={termClassName}>
                <Trans>Size</Trans>
              </dt>
              <dd className="font-medium">{total}</dd>
            </div>
            <div>
              <dt className={termClassName}>
                <Trans>Files</Trans>
              </dt>
              <dd className="font-medium">{data.files.length}</dd>
            </div>
          </dl>

          {data.folder ? (
            <CopyablePath path={data.folder} label={data.folder} />
          ) : null}

          {!data.complete ? (
            <p className="text-xs text-zinc-100/60">
              <Trans>
                Some file information could not be read, so the total may be
                incomplete.
              </Trans>
            </p>
          ) : null}

          {data.files.length === 0 ? null : grouped ? (
            <div className="space-y-2">
              {groupBySeason(data.files).map((files) => (
                <SeasonGroup key={files[0].seasonId ?? ''} files={files} />
              ))}
            </div>
          ) : (
            <ul className="divide-y divide-zinc-700/50">
              {data.files.map((file, index) => (
                <FileRow key={index} file={file} inSeason={false} />
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  )
}

export default MediaStoragePanel
