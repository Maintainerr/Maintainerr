import type { MediaItem, MediaSource } from '@maintainerr/contracts'
import { QueryClientProvider } from '@tanstack/react-query'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createTestQueryClient } from '../../../../test-utils/queryClient'
import { fireEvent, render, screen } from '../../../../test-utils/render'
import MediaStoragePanel from './MediaStoragePanel'

const getApiHandler = vi.fn()
const copyToClipboard = vi.fn()

vi.mock('../../../../utils/copyToClipboard', () => ({
  copyToClipboard: (value: string) => copyToClipboard(value),
}))

vi.mock('../../../../utils/ApiHandler', () => ({
  default: (url: string) => getApiHandler(url),
}))

const GB = 1024 ** 3

const item = (overrides: Partial<MediaItem> = {}): MediaItem => ({
  id: 'item',
  title: 'Sample',
  guid: 'item',
  type: 'movie',
  addedAt: new Date(0),
  providerIds: {},
  library: { id: 'library', title: 'Library' },
  mediaSources: [],
  ...overrides,
})

const source = (overrides: Partial<MediaSource>): MediaSource => ({
  id: 'source',
  duration: 0,
  ...overrides,
})

const renderPanel = (metadata: MediaItem | null) =>
  render(
    <QueryClientProvider client={createTestQueryClient()}>
      <MediaStoragePanel item={metadata} />
    </QueryClientProvider>,
  )

const valueOf = (term: string) =>
  screen.getByText(term).closest('div')?.querySelector('dd')?.textContent

describe('MediaStoragePanel', () => {
  beforeEach(() => {
    getApiHandler.mockReset()
    copyToClipboard.mockReset()
  })

  it('shows a movie its size and paths from the metadata, without a request', () => {
    renderPanel(
      item({
        mediaSources: [
          source({
            files: [{ path: '/movies/Sample/Sample.mkv', sizeBytes: GB }],
          }),
          source({
            id: '4k',
            files: [{ path: '/movies/Sample/Sample 4K.mkv', sizeBytes: GB }],
          }),
        ],
      }),
    )

    expect(valueOf('Size')).toBe('2.00 GB')
    expect(valueOf('Files')).toBe('2')
    fireEvent.click(screen.getAllByLabelText('Copy path to clipboard')[1])
    expect(copyToClipboard).toHaveBeenCalledWith('/movies/Sample/Sample 4K.mkv')
    expect(getApiHandler).not.toHaveBeenCalled()
  })

  // Jellyfin lists only the first file of a split movie, with its size alone.
  it('never shows the size of a split movie as exact', () => {
    renderPanel(
      item({
        partCount: 2,
        mediaSources: [
          source({
            files: [{ path: '/movies/Sample - part1.mp4', sizeBytes: GB }],
          }),
        ],
      }),
    )

    expect(valueOf('Size')).toBe('At least 1.00 GB')
    expect(valueOf('Files')).toBe('2')
  })

  it('reads an unreadable file list as unknown, not as no files', () => {
    renderPanel(item())

    expect(valueOf('Size')).toBe('Unknown')
    expect(valueOf('Files')).toBe('Unknown')
  })

  it('reads a show only once asked to', async () => {
    getApiHandler.mockResolvedValue({
      complete: true,
      sizeBytes: 3 * GB,
      fileCount: 12,
    })
    renderPanel(item({ type: 'show', path: '/tv/Sample Show' }))

    expect(screen.getByText('/tv/Sample Show')).toBeTruthy()
    expect(getApiHandler).not.toHaveBeenCalled()

    fireEvent.click(screen.getByRole('button', { name: 'Calculate' }))

    expect(await screen.findByText('3.00 GB')).toBeTruthy()
    expect(valueOf('Files')).toBe('12')
    expect(getApiHandler).toHaveBeenCalledWith(
      '/media-server/meta/item/storage',
    )
  })

  it('says when a show cannot be read, and reads it again', async () => {
    getApiHandler.mockRejectedValueOnce(new Error('unavailable'))
    renderPanel(item({ type: 'show' }))
    fireEvent.click(screen.getByRole('button', { name: 'Calculate' }))

    const retry = await screen.findByRole('button', {
      name: 'Failed, try again',
    })
    getApiHandler.mockResolvedValue({
      complete: true,
      sizeBytes: GB,
      fileCount: 1,
    })
    fireEvent.click(retry)

    expect(await screen.findByText('1.00 GB')).toBeTruthy()
  })

  it('never shows a folder reported as a URL', () => {
    renderPanel(
      item({ type: 'show', path: 'smb://user:secret@nas/tv/Sample Show' }),
    )

    expect(screen.queryByText(/secret/)).toBeNull()
    expect(screen.queryByLabelText('Copy path to clipboard')).toBeNull()
  })
})
