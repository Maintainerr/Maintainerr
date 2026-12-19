import type {
  MediaStorageDetails,
  MediaStorageFile,
} from '@maintainerr/contracts'
import { QueryClientProvider } from '@tanstack/react-query'
import { fireEvent } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createTestQueryClient } from '../../../../test-utils/queryClient'
import { render, screen } from '../../../../test-utils/render'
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

const file = (overrides: Partial<MediaStorageFile>): MediaStorageFile => ({
  itemId: 'item',
  title: 'Sample Movie',
  sourceId: 'source',
  path: '/media/movies/Sample Movie/Sample Movie.mkv',
  sizeBytes: 2 * GB,
  ...overrides,
})

const renderPanel = (details: MediaStorageDetails) => {
  getApiHandler.mockResolvedValue(details)
  return render(
    <QueryClientProvider client={createTestQueryClient()}>
      <MediaStoragePanel itemId="item" />
    </QueryClientProvider>,
  )
}

describe('MediaStoragePanel', () => {
  beforeEach(() => {
    getApiHandler.mockReset()
    copyToClipboard.mockReset()
  })

  it('shows a movie its full file paths and the exact total', async () => {
    renderPanel({
      itemType: 'movie',
      complete: true,
      sizeBytes: 2 * GB,
      files: [
        file({ sizeBytes: GB }),
        file({ path: '/media/movies/Sample Movie/4K.mkv', sizeBytes: GB }),
      ],
    })

    expect(
      await screen.findByText('/media/movies/Sample Movie/Sample Movie.mkv'),
    ).toBeTruthy()
    expect(screen.getByText('/media/movies/Sample Movie/4K.mkv')).toBeTruthy()
    expect(screen.getByText('2.00 GB')).toBeTruthy()
    expect(getApiHandler).toHaveBeenCalledWith(
      '/media-server/meta/item/storage',
    )
  })

  it('never shows a partial total as exact', async () => {
    renderPanel({
      itemType: 'movie',
      complete: false,
      sizeBytes: 2 * GB,
      files: [
        file({}),
        file({ path: '/media/other.mkv', sizeBytes: undefined }),
      ],
    })

    expect(await screen.findByText('At least 2.00 GB')).toBeTruthy()
    expect(screen.getByText(/total may be incomplete/)).toBeTruthy()
  })

  it('groups a show by season and lists file names once a season opens', async () => {
    renderPanel({
      itemType: 'show',
      complete: true,
      sizeBytes: 3 * GB,
      folder: '/media/tv/Sample Series',
      files: [
        file({
          itemId: 'e1',
          title: 'Pilot',
          episodeNumber: 1,
          seasonId: 's1',
          seasonTitle: 'Season 1',
          path: '/media/tv/Sample Series/Season 1/E01.mkv',
          sizeBytes: GB,
        }),
        file({
          itemId: 'e2',
          title: 'Second',
          episodeNumber: 2,
          seasonId: 's1',
          seasonTitle: 'Season 1',
          path: '/media/tv/Sample Series/Season 1/E02.mkv',
          sizeBytes: GB,
        }),
        file({
          itemId: 'e3',
          title: 'Special',
          episodeNumber: 1,
          seasonId: 's0',
          seasonTitle: 'Specials',
          path: '/media/tv/Sample Series/Specials/S01.mkv',
          sizeBytes: GB,
        }),
      ],
    })

    expect(await screen.findByText('/media/tv/Sample Series')).toBeTruthy()
    expect(screen.getByText(/2 files · 2.00 GB/)).toBeTruthy()
    expect(screen.queryByText('E01.mkv')).toBeNull()

    fireEvent.click(screen.getByText('Season 1'))

    expect(await screen.findByText('E01.mkv')).toBeTruthy()
    expect(screen.getByText('E02.mkv')).toBeTruthy()
    expect(screen.queryByText('S01.mkv')).toBeNull()
  })

  it('names a season by its number, or "Other episodes" without one', async () => {
    renderPanel({
      itemType: 'show',
      complete: true,
      sizeBytes: 2 * GB,
      files: [
        file({ itemId: 'e1', seasonId: 's2', seasonNumber: 2 }),
        file({ itemId: 'e2', path: '/media/tv/Loose/E99.mkv' }),
      ],
    })

    expect(await screen.findByText('Season 2')).toBeTruthy()
    expect(screen.getByText('Other episodes')).toBeTruthy()
  })

  it('copies the full path where only the file name is shown', async () => {
    renderPanel({
      itemType: 'season',
      complete: true,
      sizeBytes: GB,
      files: [
        file({
          seasonId: 's1',
          seasonTitle: 'Season 1',
          path: '/media/tv/Sample Series/Season 1/E01.mkv',
        }),
      ],
    })

    fireEvent.click(await screen.findByText('Season 1'))
    await screen.findByText('E01.mkv')
    fireEvent.click(
      screen.getByRole('button', { name: 'Copy path to clipboard' }),
    )

    expect(copyToClipboard).toHaveBeenCalledWith(
      '/media/tv/Sample Series/Season 1/E01.mkv',
    )
  })
})
