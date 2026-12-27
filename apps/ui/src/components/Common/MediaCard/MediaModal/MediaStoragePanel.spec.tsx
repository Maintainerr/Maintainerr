import type { MediaItem, MediaSource } from '@maintainerr/contracts'
import { QueryClientProvider } from '@tanstack/react-query'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createTestQueryClient } from '../../../../test-utils/queryClient'
import {
  fireEvent,
  render,
  screen,
  waitFor,
} from '../../../../test-utils/render'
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

const renderPanel = (
  metadata: MediaItem | null,
  queryClient = createTestQueryClient(),
) =>
  render(
    <QueryClientProvider client={queryClient}>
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
    expect(getApiHandler).not.toHaveBeenCalledWith(
      expect.stringContaining('/storage'),
    )
  })

  const version = (name: string) =>
    source({ files: [{ path: `/movies/${name}.mp4`, sizeBytes: GB }] })

  // Jellyfin and Emby list only the first file of a split movie.
  it.each<[string, Partial<MediaItem>, string, string]>([
    [
      'split into two parts, beside a second version',
      { partCount: 2, mediaSources: [version('part1'), version('4K')] },
      'At least 2.00 GB',
      '3',
    ],
    [
      'with a version that came without its files',
      { mediaSources: [version('HD'), source({})] },
      'At least 1.00 GB',
      'At least 1',
    ],
    ['without any file', {}, 'Unknown', 'Unknown'],
  ])('shows no exact number for a movie %s', (_case, movie, size, files) => {
    renderPanel(item(movie))

    expect(valueOf('Size')).toBe(size)
    expect(valueOf('Files')).toBe(files)
  })

  it('reads a show only once asked to', async () => {
    getApiHandler.mockImplementation(async (path: string) =>
      path.endsWith('/storage')
        ? {
            complete: true,
            allFilesListed: true,
            sizeBytes: 3 * GB,
            fileCount: 12,
          }
        : [],
    )
    renderPanel(item({ type: 'show', path: '/tv/Sample Show' }))

    expect(screen.getByText('/tv/Sample Show')).toBeTruthy()
    expect(getApiHandler).not.toHaveBeenCalledWith(
      expect.stringContaining('/storage'),
    )

    fireEvent.click(screen.getByRole('button', { name: 'Calculate' }))

    expect(await screen.findByText('3.00 GB')).toBeTruthy()
    expect(valueOf('Files')).toBe('12')
    expect(getApiHandler).toHaveBeenCalledWith(
      '/media-server/meta/item/storage',
    )
  })

  it('says when a show cannot be read, and reads it again', async () => {
    getApiHandler.mockImplementation(async (path: string) => {
      if (path.endsWith('/storage')) throw new Error('unavailable')
      return []
    })
    renderPanel(item({ type: 'show' }))
    fireEvent.click(screen.getByRole('button', { name: 'Calculate' }))

    const retry = await screen.findByRole('button', {
      name: 'Failed, try again',
    })
    getApiHandler.mockResolvedValue({
      complete: true,
      allFilesListed: true,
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

  describe('links to Radarr and Sonarr', () => {
    const shownLinks = () =>
      screen
        .queryAllByRole('link')
        .map((link) => [link.textContent, link.getAttribute('href')])
    const answer = (answers: Record<string, unknown>) =>
      getApiHandler.mockImplementation(async (path: string) => answers[path])

    it('links a movie to its page in each Radarr that has it', async () => {
      answer({
        '/servarr/radarr/links/item': [
          { serverId: 1, serverName: 'HD', url: 'http://hd.local/movie/77' },
          { serverId: 2, serverName: '4K', url: 'http://4k.local/movie/77' },
        ],
      })
      renderPanel(item())

      await waitFor(() =>
        expect(shownLinks()).toEqual([
          ['HD →', 'http://hd.local/movie/77'],
          ['4K →', 'http://4k.local/movie/77'],
        ]),
      )
    })

    it.each([
      ['show', { id: '7' }],
      ['season', { id: '8', parentId: '7' }],
      ['episode', { id: '9', parentId: '8', grandparentId: '7' }],
    ] as const)('links a %s to its show in Sonarr', async (type, ids) => {
      const url = 'http://tv.local/series/sample-series'
      answer({
        '/servarr/sonarr/links/7': [{ serverId: 1, serverName: 'TV', url }],
      })
      renderPanel(item({ type, ...ids }))

      await waitFor(() => expect(shownLinks()).toEqual([['Open on TV →', url]]))
    })

    it('keeps the focus on a link when another server comes before it', async () => {
      const queryClient = createTestQueryClient()
      const hd = { serverId: 1, serverName: 'HD', url: 'http://hd.local/1' }
      const uhd = { serverId: 2, serverName: '4K', url: 'http://4k.local/1' }
      answer({ '/servarr/radarr/links/item': [uhd] })
      renderPanel(item(), queryClient)
      const link = await screen.findByRole('link', { name: 'Open on 4K →' })
      link.focus()

      answer({ '/servarr/radarr/links/item': [hd, uhd] })
      await queryClient.invalidateQueries()

      await waitFor(() => expect(shownLinks()).toHaveLength(2))
      expect(document.activeElement?.textContent).toBe('4K →')
    })

    // A server can be edited or deleted between two openings.
    it('shows no link of an earlier opening while it asks again', async () => {
      const queryClient = createTestQueryClient()
      answer({
        '/servarr/radarr/links/item': [
          { serverId: 1, serverName: 'HD', url: 'http://hd.local/movie/77' },
        ],
      })
      const first = renderPanel(item(), queryClient)
      await waitFor(() => expect(shownLinks()).toHaveLength(1))
      vi.useFakeTimers()
      first.unmount()
      vi.advanceTimersByTime(1)
      vi.useRealTimers()

      getApiHandler.mockReturnValue(new Promise(() => {}))
      renderPanel(item(), queryClient)

      expect(shownLinks()).toEqual([])
    })
  })
})
