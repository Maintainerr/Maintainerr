import { AxiosError, type AxiosResponse } from 'axios'
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from '../../../../test-utils/render'
import { toast } from 'react-toastify'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { type ISettings, useSettings } from '../../../../api/settings'
import { useMediaServerType } from '../../../../hooks/useMediaServerType'
import { buildQuerySuccessResult } from '../../../../test-utils/queryResults'
import GetApiHandler from '../../../../utils/ApiHandler'
import type { ICollection } from '../..'
import type { MediaActionOutcome } from '../../../Common/MediaActionModal'
import CollectionExclusions from './index'

vi.mock('../../../../api/settings', () => ({ useSettings: vi.fn() }))

vi.mock('../../../../utils/ApiHandler', () => ({
  default: vi.fn(),
}))

// The shared modal has its own spec; this only hands back an outcome.
let submittedOutcome: MediaActionOutcome = {
  action: 'exclusion-remove',
  succeededIds: [],
  failedIds: [],
}

vi.mock('../../../Common/MediaActionModal', () => ({
  default: ({
    onSubmitted,
  }: {
    onSubmitted: (outcome: MediaActionOutcome) => void
  }) => (
    <button
      data-testid="media-action-submit"
      onClick={() => onSubmitted(submittedOutcome)}
    >
      Submit
    </button>
  ),
}))

vi.mock('../../../../hooks/useMediaServerType', () => ({
  useMediaServerType: vi.fn(),
}))

vi.mock('react-toastify', () => ({
  toast: { success: vi.fn(), error: vi.fn() },
}))

vi.mock('../../../Overview/Content', () => ({
  default: ({
    data,
    selectionMode,
    selectedMediaIds,
    onToggleSelection,
  }: {
    data: Array<{ id: string; title: string }>
    selectionMode?: boolean
    selectedMediaIds?: ReadonlySet<string>
    onToggleSelection?: (mediaId: string, selected: boolean) => void
  }) => (
    <div data-testid="exclusion-items">
      {data.map((item) => (
        <span key={item.id}>
          {item.title}
          {selectionMode ? (
            <button
              data-testid={`select-${item.id}`}
              onClick={() =>
                onToggleSelection?.(item.id, !selectedMediaIds?.has(item.id))
              }
            >
              Select
            </button>
          ) : null}
        </span>
      ))}
    </div>
  ),
}))

const collection = {
  id: 42,
  libraryId: 'library-1',
  title: 'Test Collection',
  type: 'movie',
} as ICollection

const buildExclusion = (
  id: number,
  mediaServerId: string,
  ruleGroupId: number | null,
) => ({
  id,
  mediaServerId,
  ruleGroupId,
  parent: 0,
  type: 0,
  mediaData: {
    id: mediaServerId,
    title: `Item ${mediaServerId}`,
    type: 'movie' as const,
    guid: `guid-${mediaServerId}`,
    addedAt: new Date('2026-04-20T00:00:00.000Z'),
    providerIds: {},
    mediaSources: [],
    library: { id: 'library-1', title: 'Test Library' },
  },
})

describe('CollectionExclusions bulk removal', () => {
  const getApiHandlerMock = vi.mocked(GetApiHandler)

  beforeEach(() => {
    getApiHandlerMock.mockReset()
    vi.mocked(useSettings).mockReturnValue(
      buildQuerySuccessResult({} as ISettings),
    )
    submittedOutcome = {
      action: 'exclusion-remove',
      succeededIds: [],
      failedIds: [],
    }
    vi.mocked(toast.success).mockReset()
    vi.mocked(toast.error).mockReset()
    vi.mocked(useMediaServerType).mockReturnValue({
      mediaServerType: undefined,
    } as unknown as ReturnType<typeof useMediaServerType>)
    getApiHandlerMock.mockImplementation(async (path: string) => ({
      totalSize: 2,
      items: path.includes('/content/1?')
        ? [
            buildExclusion(11, 'movie-1', 5),
            buildExclusion(12, 'movie-2', null),
          ]
        : [],
    }))
  })

  const openDialog = (mediaServerIds: string[]) => {
    fireEvent.click(screen.getByRole('button', { name: 'Select items' }))
    for (const mediaServerId of mediaServerIds) {
      fireEvent.click(screen.getByTestId(`select-${mediaServerId}`))
    }
    fireEvent.click(
      screen.getByRole('button', {
        name: `Add/Exclude selected (${mediaServerIds.length})`,
      }),
    )
  }

  const renderAndSelect = async (mediaServerIds: string[]) => {
    render(<CollectionExclusions collection={collection} />)

    await waitFor(() => expect(screen.getByText('Item movie-1')).toBeTruthy())

    openDialog(mediaServerIds)
  }

  // As on the media tab: the default kept the sort chosen before it (#2586).
  it('goes back to the default order after another sort', async () => {
    getApiHandlerMock.mockImplementation(async (path: string) => ({
      totalSize: 1,
      items: path.includes('/content/1?')
        ? [
            buildExclusion(
              11,
              path.includes('sort=') ? 'by-title' : 'latest',
              5,
            ),
          ]
        : [],
    }))
    render(<CollectionExclusions collection={collection} />)
    await screen.findByText('Item latest')
    // Not without a Tracearr to ask.
    expect(screen.queryByRole('option', { name: /Tracearr/ })).toBeNull()

    const sort = screen.getByRole('combobox')
    fireEvent.change(sort, { target: { value: 'title.desc' } })
    await screen.findByText('Item by-title')
    fireEvent.change(sort, { target: { value: '' } })

    expect(await screen.findByText('Item latest')).toBeTruthy()
  })

  it('lists them in the order Tracearr gives, and as before without a history', async () => {
    vi.mocked(useSettings).mockReturnValue(
      buildQuerySuccessResult({
        tracearr_url: 'http://tracearr.local',
        tracearr_api_key: 'key',
      } as ISettings),
    )
    let fail: (error: unknown) => void
    getApiHandlerMock.mockImplementation(async (path: string) => {
      const ranked = path.includes('sort=tracearrPlays&sortOrder=asc')
      return path.includes('/content/1?')
        ? {
            totalSize: ranked ? 60 : 2,
            items: (ranked ? ['b', 'a'] : ['a', 'b']).map((id, index) =>
              buildExclusion(index, id, 5),
            ),
          }
        : new Promise((_, reject) => (fail = reject))
    })
    const shown = () =>
      [...screen.getByTestId('exclusion-items').children].map(
        (item) => item.firstChild?.textContent,
      )
    render(<CollectionExclusions collection={collection} />)
    await waitFor(() => expect(shown()).toEqual(['Item a', 'Item b']))

    const sort = screen.getByRole<HTMLSelectElement>('combobox')
    fireEvent.change(sort, { target: { value: 'tracearrPlays.asc' } })
    await waitFor(() => expect(shown()).toEqual(['Item b', 'Item a']))
    openDialog(['b'])
    expect(screen.getByTestId('media-action-submit')).toBeTruthy()

    await act(async () =>
      fail(
        new AxiosError('', undefined, undefined, undefined, {
          status: 502,
        } as AxiosResponse),
      ),
    )

    await waitFor(() => expect(shown()).toEqual(['Item a', 'Item b']))
    expect(sort.value).toBe('')
    expect(screen.queryByTestId('media-action-submit')).toBeNull()
  })

  // #4255: an exclusion whose movie is gone comes without media data.
  it('lists an exclusion whose item is gone by its file, and removes it', async () => {
    getApiHandlerMock.mockImplementation(async (path: string) => ({
      totalSize: 1,
      items: path.includes('/content/1?')
        ? [
            {
              id: 13,
              mediaServerId: 'gone-1',
              ruleGroupId: 5,
              parent: 0,
              type: 'movie',
              path: '/movies/Sample Movie (2020)/Sample Movie (2020).mkv',
            },
          ]
        : [],
    }))
    submittedOutcome = {
      action: 'exclusion-remove',
      succeededIds: ['gone-1'],
      failedIds: [],
    }
    const title = 'Sample Movie (2020).mkv'

    render(<CollectionExclusions collection={collection} />)

    await waitFor(() => expect(screen.getByText(title)).toBeTruthy())
    fireEvent.click(screen.getByRole('button', { name: 'Select items' }))
    fireEvent.click(screen.getByTestId('select-gone-1'))
    fireEvent.click(
      screen.getByRole('button', { name: 'Add/Exclude selected (1)' }),
    )
    fireEvent.click(screen.getByTestId('media-action-submit'))

    await waitFor(() => expect(screen.queryByText(title)).toBeNull())
  })

  it('keeps the cards an un-exclude aimed at another collection left alone', async () => {
    submittedOutcome = {
      action: 'exclusion-remove',
      collectionId: 7,
      succeededIds: ['movie-1'],
      failedIds: [],
    }

    await renderAndSelect(['movie-1'])
    fireEvent.click(screen.getByTestId('media-action-submit'))

    await waitFor(() =>
      expect(toast.success).toHaveBeenCalledWith('1 item un-excluded.'),
    )
    expect(screen.getByText('Item movie-1')).toBeTruthy()
  })

  it('keeps the cards an action left excluded', async () => {
    submittedOutcome = {
      action: 'collection-add',
      succeededIds: ['movie-1'],
      failedIds: [],
    }

    await renderAndSelect(['movie-1'])
    fireEvent.click(screen.getByTestId('media-action-submit'))

    await waitFor(() =>
      expect(toast.success).toHaveBeenCalledWith('1 item added.'),
    )
    expect(screen.getByText('Item movie-1')).toBeTruthy()
  })

  it('keeps a failed removal on screen and selected', async () => {
    submittedOutcome = {
      action: 'exclusion-remove',
      succeededIds: ['movie-1'],
      failedIds: ['movie-2'],
    }

    await renderAndSelect(['movie-1', 'movie-2'])
    fireEvent.click(screen.getByTestId('media-action-submit'))

    await waitFor(() => expect(screen.queryByText('Item movie-1')).toBeNull())
    expect(screen.getByText('Item movie-2')).toBeTruthy()
    expect(
      screen.getByRole('button', { name: 'Add/Exclude selected (1)' }),
    ).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Done selecting' })).toBeTruthy()
    expect(toast.error).toHaveBeenCalledWith(
      '1 item un-excluded. 1 item could not be un-excluded; the failed items stay selected.',
    )
  })
})
