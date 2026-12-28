import { MediaServerType, type MediaLibrary } from '@maintainerr/contracts'
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from '../../test-utils/render'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { AxiosError, type AxiosResponse } from 'axios'
import { toast } from 'react-toastify'
import { SearchContextProvider } from '../../contexts/search-context'
import { useMediaServerType } from '../../hooks/useMediaServerType'
import { createDeferred } from '../../test-utils/createDeferred'
import GetApiHandler from '../../utils/ApiHandler'
import { getCollectionMediaSortConfig } from '../Common/MediaLibrarySortControl'
import type { MediaActionOutcome } from '../Common/MediaActionModal'
import Overview, { buildLibraryContentQuery } from './index'

vi.mock('../../utils/ApiHandler', () => ({
  default: vi.fn(),
}))

vi.mock('../../hooks/useMediaServerType', () => ({
  useMediaServerType: vi.fn(),
}))

let settings: { tracearr_url?: string; tracearr_api_key?: string } = {}

vi.mock('../../api/settings', () => ({
  useSettings: () => ({ data: settings }),
}))

// The shared modal has its own spec; this only hands back an outcome.
let submittedOutcome: MediaActionOutcome = {
  action: 'exclusion-add',
  succeededIds: [],
  failedIds: [],
}

vi.mock('../Common/MediaActionModal', () => ({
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

vi.mock('react-toastify', () => ({
  toast: { success: vi.fn(), error: vi.fn() },
}))

vi.mock('../Common/LibrarySwitcher', () => ({
  default: ({
    onLibraryChange,
    selectedLibraryId,
    shouldShowAllOption,
  }: {
    onLibraryChange: (libraryId: string) => void
    selectedLibraryId?: string
    shouldShowAllOption?: boolean
  }) =>
    shouldShowAllOption ? (
      <button
        aria-pressed={selectedLibraryId === 'all'}
        onClick={() => onLibraryChange('all')}
      >
        All libraries
      </button>
    ) : null,
}))

vi.mock('../Common/LoadingSpinner', () => ({
  default: () => <div data-testid="overview-bootstrap-spinner" />,
  SmallLoadingSpinner: () => <div data-testid="overview-refresh-spinner" />,
}))

vi.mock('./Content', () => ({
  default: ({
    data,
    fetchData,
    loading,
    selectionMode,
    selectedMediaIds,
    onToggleSelection,
  }: {
    data: Array<{ id: string; title: string }>
    fetchData: () => void
    loading: boolean
    selectionMode?: boolean
    selectedMediaIds?: ReadonlySet<string>
    onToggleSelection?: (mediaId: string, selected: boolean) => void
  }) => (
    <div>
      {loading ? <span data-testid="overview-content-loading" /> : null}
      <button data-testid="overview-fetch-more" onClick={() => fetchData()}>
        Fetch more
      </button>
      <div data-testid="overview-items">
        {data.map((item) => (
          <span key={item.id}>
            {item.title}
            <span data-testid={`overview-exclusion-${item.id}`}>
              {(item as { maintainerrExclusionType?: string })
                .maintainerrExclusionType ?? 'none'}
            </span>
            {selectionMode ? (
              <button
                data-testid={`overview-select-${item.id}`}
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
    </div>
  ),
}))

const buildMediaServerTypeResult = (
  mediaServerType: MediaServerType,
): ReturnType<typeof useMediaServerType> => ({
  mediaServerType,
  isLoading: false,
  isPlex: mediaServerType === MediaServerType.PLEX,
  isJellyfin: mediaServerType === MediaServerType.JELLYFIN,
  isEmby: mediaServerType === MediaServerType.EMBY,
  isMediaServerTypeSelected: true,
  isSetupComplete: true,
  isNotConfigured: false,
})

describe('Overview', () => {
  const getApiHandlerMock = vi.mocked(GetApiHandler)
  const useMediaServerTypeMock = vi.mocked(useMediaServerType)
  let libraries: MediaLibrary[] | undefined

  beforeEach(() => {
    libraries = undefined
    settings = {}
    getApiHandlerMock.mockReset()
    submittedOutcome = {
      action: 'exclusion-add',
      succeededIds: [],
      failedIds: [],
    }
    vi.mocked(toast.success).mockReset()
    vi.mocked(toast.error).mockReset()
    useMediaServerTypeMock.mockReturnValue(
      buildMediaServerTypeResult(MediaServerType.PLEX),
    )

    getApiHandlerMock.mockImplementation(async (path: string) => {
      if (path.startsWith('/media-server/overview/bootstrap?')) {
        return {
          libraries: libraries ?? [],
          selectedLibraryId: libraries?.[0]?.id,
          content: {
            totalSize: 0,
            items: [],
          },
        }
      }

      if (path.startsWith('/media-server/library/')) {
        return {
          totalSize: 0,
          items: [],
        }
      }

      throw new Error(`Unexpected API request: ${path}`)
    })
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('keeps failed bulk exclusions selected and reports the partial result', async () => {
    libraries = [
      {
        id: 'movies-library',
        title: 'Movies',
        type: 'movie',
      } as MediaLibrary,
    ]
    getApiHandlerMock.mockImplementation(async (path: string) => {
      if (path.startsWith('/media-server/overview/bootstrap?')) {
        return {
          libraries,
          selectedLibraryId: 'movies-library',
          content: {
            totalSize: 2,
            items: [
              { id: 'item-1', title: 'Item One', type: 'movie' },
              { id: 'item-2', title: 'Item Two', type: 'movie' },
            ],
          },
        }
      }
      throw new Error(`Unexpected API request: ${path}`)
    })
    submittedOutcome = {
      action: 'exclusion-add',
      succeededIds: ['item-1'],
      failedIds: ['item-2'],
    }

    render(
      <SearchContextProvider>
        <Overview />
      </SearchContextProvider>,
    )

    await waitFor(() => {
      expect(screen.getByText('Item One')).toBeTruthy()
    })
    fireEvent.click(screen.getByRole('button', { name: 'Select items' }))
    fireEvent.click(screen.getByTestId('overview-select-item-1'))
    fireEvent.click(screen.getByTestId('overview-select-item-2'))
    fireEvent.click(
      screen.getByRole('button', { name: 'Add/Exclude selected (2)' }),
    )
    fireEvent.click(screen.getByTestId('media-action-submit'))

    await waitFor(() => {
      expect(toast.error).toHaveBeenCalledWith(
        '1 item excluded everywhere. 1 item could not be excluded everywhere; the failed items stay selected.',
      )
    })
    expect(
      screen.getByRole('button', { name: 'Add/Exclude selected (1)' }),
    ).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Done selecting' })).toBeTruthy()
  })

  it('closes selection mode once a bulk exclusion leaves nothing selected', async () => {
    libraries = [
      { id: 'movies-library', title: 'Movies', type: 'movie' } as MediaLibrary,
    ]
    getApiHandlerMock.mockImplementation(async (path: string) => {
      if (path.startsWith('/media-server/overview/bootstrap?')) {
        return {
          libraries,
          selectedLibraryId: 'movies-library',
          content: {
            totalSize: 1,
            items: [{ id: 'item-1', title: 'Item One', type: 'movie' }],
          },
        }
      }
      throw new Error(`Unexpected API request: ${path}`)
    })
    submittedOutcome = {
      action: 'exclusion-add',
      succeededIds: ['item-1'],
      failedIds: [],
    }

    render(
      <SearchContextProvider>
        <Overview />
      </SearchContextProvider>,
    )

    await waitFor(() => {
      expect(screen.getByText('Item One')).toBeTruthy()
    })
    fireEvent.click(screen.getByRole('button', { name: 'Select items' }))
    fireEvent.click(screen.getByTestId('overview-select-item-1'))
    fireEvent.click(
      screen.getByRole('button', { name: 'Add/Exclude selected (1)' }),
    )
    fireEvent.click(screen.getByTestId('media-action-submit'))

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Select items' })).toBeTruthy()
    })
    expect(screen.queryByTestId('overview-select-item-1')).toBeNull()
  })

  it('reconciles visible child cards when their show is bulk excluded', async () => {
    libraries = [
      {
        id: 'shows-library',
        title: 'Shows',
        type: 'show',
      } as MediaLibrary,
    ]
    getApiHandlerMock.mockImplementation(async (path: string) => {
      if (path.startsWith('/media-server/overview/bootstrap?')) {
        return {
          libraries,
          selectedLibraryId: 'shows-library',
          content: {
            totalSize: 2,
            items: [
              { id: 'show-1', title: 'Sample Show', type: 'show' },
              {
                id: 'episode-1',
                title: 'Sample Episode',
                type: 'episode',
                grandparentId: 'show-1',
              },
            ],
          },
        }
      }
      throw new Error(`Unexpected API request: ${path}`)
    })
    submittedOutcome = {
      action: 'exclusion-add',
      succeededIds: ['show-1'],
      failedIds: [],
    }

    render(
      <SearchContextProvider>
        <Overview />
      </SearchContextProvider>,
    )

    await waitFor(() => {
      expect(screen.getByText('Sample Show')).toBeTruthy()
    })
    fireEvent.click(screen.getByRole('button', { name: 'Select items' }))
    fireEvent.click(screen.getByTestId('overview-select-show-1'))
    fireEvent.click(
      screen.getByRole('button', { name: 'Add/Exclude selected (1)' }),
    )
    fireEvent.click(screen.getByTestId('media-action-submit'))

    // the cascade covers the visible episode even though only the show id
    // was submitted
    await waitFor(() => {
      expect(
        screen.getByTestId('overview-exclusion-episode-1').textContent,
      ).toBe('global')
    })
    expect(screen.getByTestId('overview-exclusion-show-1').textContent).toBe(
      'global',
    )
  })

  it('clears selection and exits multi-select mode when done selecting', async () => {
    libraries = [
      {
        id: 'movies-library',
        title: 'Movies',
        type: 'movie',
      } as MediaLibrary,
    ]
    getApiHandlerMock.mockImplementation(async (path: string) => {
      if (path.startsWith('/media-server/overview/bootstrap?')) {
        return {
          libraries,
          selectedLibraryId: 'movies-library',
          content: {
            totalSize: 1,
            items: [{ id: 'item-1', title: 'Item One', type: 'movie' }],
          },
        }
      }
      throw new Error(`Unexpected API request: ${path}`)
    })

    render(
      <SearchContextProvider>
        <Overview />
      </SearchContextProvider>,
    )

    await waitFor(() => {
      expect(screen.getByText('Item One')).toBeTruthy()
    })
    fireEvent.click(screen.getByRole('button', { name: 'Select items' }))
    fireEvent.click(screen.getByTestId('overview-select-item-1'))
    expect(
      screen
        .getByRole('button', { name: 'Add/Exclude selected (1)' })
        .hasAttribute('disabled'),
    ).toBe(false)

    fireEvent.click(screen.getByRole('button', { name: 'Done selecting' }))

    expect(screen.getByRole('button', { name: 'Select items' })).toBeTruthy()
    expect(screen.queryByTestId('overview-select-item-1')).toBeNull()
    expect(
      screen
        .getByRole('button', { name: 'Add/Exclude selected' })
        .hasAttribute('disabled'),
    ).toBe(true)
  })

  it('exits the bootstrap spinner when no overview libraries are available', async () => {
    render(
      <SearchContextProvider>
        <Overview />
      </SearchContextProvider>,
    )

    await waitFor(() => {
      expect(getApiHandlerMock).toHaveBeenCalledTimes(1)
    })

    await waitFor(() => {
      expect(screen.queryByTestId('overview-bootstrap-spinner')).toBeNull()
    })
  })

  it('exposes both delete soonest and delete latest collection sort options', () => {
    const sortConfig = getCollectionMediaSortConfig('show', true)
    const deleteSoonestOptions = sortConfig.options.filter(
      (option) => option.sortParams?.sort === 'deleteSoonest',
    )

    expect(sortConfig.defaultValue).toBe('deleteSoonest.asc')
    expect(sortConfig.options[0]?.value).toBe('deleteSoonest.asc')
    expect(sortConfig.options[1]?.value).toBe('deleteSoonest.desc')
    expect(deleteSoonestOptions).toHaveLength(2)
    expect(deleteSoonestOptions[0]?.sortParams).toEqual({
      sort: 'deleteSoonest',
      sortOrder: 'asc',
    })
    expect(deleteSoonestOptions[1]?.sortParams).toEqual({
      sort: 'deleteSoonest',
      sortOrder: 'desc',
    })
    // The empty-string "no sort" fallback should not appear alongside the
    // explicit Delete Soonest/Latest options.
    expect(sortConfig.options.some((option) => option.value === '')).toBe(false)
  })

  it('keeps the selected library type in the query even without explicit sort params', () => {
    const url = new URL(
      `/media-server/library/shows-library/content?${buildLibraryContentQuery({
        page: 1,
        limit: 30,
        libraryType: 'show',
      })}`,
      'http://localhost',
    )

    expect(url.searchParams.get('type')).toBe('show')
    expect(url.searchParams.get('sort')).toBeNull()
    expect(url.searchParams.get('sortOrder')).toBeNull()
  })

  it.each([
    ['movie', 'Release Date Descending'],
    ['show', 'First Air Date Descending'],
  ])('shows a %s and a show library as one list', async (type, airDate) => {
    libraries = [
      { id: 'movies-library', title: 'Movies', type } as MediaLibrary,
      { id: 'shows-library', title: 'Shows', type: 'show' } as MediaLibrary,
    ]
    getApiHandlerMock.mockImplementation(async (path: string) => {
      if (path.startsWith('/media-server/overview/bootstrap?')) {
        return {
          libraries,
          selectedLibraryId: 'movies-library',
          content: {
            totalSize: 1,
            items: [{ id: 'movie', title: 'A Movie', type: 'movie' }],
          },
        }
      }
      if (path.startsWith('/media-server/library/all/content?')) {
        return {
          totalSize: 2,
          items: [
            { id: 'movie', title: 'A Movie', type: 'movie' },
            { id: 'show', title: 'A Show', type: 'show' },
          ],
        }
      }
      throw new Error(`Unexpected API request: ${path}`)
    })

    // Chosen the moment it is there, before the effects of that render ran.
    const seen = new MutationObserver(() => {
      const all = screen.queryByRole('button', { name: 'All libraries' })
      if (all) {
        seen.disconnect()
        fireEvent.click(all)
      }
    })
    seen.observe(document.body, { childList: true, subtree: true })

    render(
      <SearchContextProvider>
        <Overview />
      </SearchContextProvider>,
    )

    expect(await screen.findByText('A Show')).toBeTruthy()
    expect(screen.getByText('A Movie')).toBeTruthy()
    expect(screen.getByRole('button', { pressed: true })).toBeTruthy()
    expect(screen.getByRole('option', { name: airDate })).toBeTruthy()

    // It stays on them.
    fireEvent.change(screen.getByLabelText('Sort overview items'), {
      target: { value: 'rating.desc' },
    })
    await waitFor(() =>
      expect(getApiHandlerMock.mock.lastCall?.[0]).toMatch(
        /library\/all\/content\?.*sort=rating/,
      ),
    )
  })

  it('refetches overview content with explicit title ascending params when switching back', async () => {
    libraries = [
      {
        id: 'shows-library',
        title: 'Shows',
        type: 'show',
      } as MediaLibrary,
    ]

    render(
      <SearchContextProvider>
        <Overview />
      </SearchContextProvider>,
    )

    await waitFor(() => {
      expect(getApiHandlerMock).toHaveBeenCalledTimes(1)
    })

    fireEvent.change(screen.getByLabelText('Sort overview items'), {
      target: { value: 'title.desc' },
    })

    await waitFor(() => {
      expect(getApiHandlerMock).toHaveBeenCalledTimes(2)
    })

    expect(getApiHandlerMock.mock.calls[1]?.[0]).toContain(
      'sort=title&sortOrder=desc',
    )

    fireEvent.change(screen.getByLabelText('Sort overview items'), {
      target: { value: 'title.asc' },
    })

    await waitFor(() => {
      expect(getApiHandlerMock).toHaveBeenCalledTimes(3)
    })

    expect(getApiHandlerMock.mock.calls[2]?.[0]).toContain(
      'sort=title&sortOrder=asc',
    )
  })

  describe('sorted by Tracearr', () => {
    const show = (id: string) => ({ id, title: `Show ${id}` })
    const shownTitles = () =>
      [...screen.getByTestId('overview-items').children].map(
        (row) => row.firstChild?.textContent,
      )
    const chooseSort = async (
      sort: string,
      answer: (path: string) => Promise<unknown>,
    ) => {
      libraries = [
        { id: 'shows-library', title: 'Shows', type: 'show' } as MediaLibrary,
      ]
      settings = { tracearr_url: 'http://t', tracearr_api_key: 'key' }
      const inTitleOrder = { totalSize: 3, items: ['A', 'B', 'C'].map(show) }
      getApiHandlerMock.mockImplementation(async (path: string) =>
        path.startsWith('/media-server/overview/bootstrap?')
          ? {
              libraries,
              selectedLibraryId: 'shows-library',
              content: inTitleOrder,
            }
          : path.includes('sort=tracearr')
            ? answer(path)
            : inTitleOrder,
      )
      render(
        <SearchContextProvider>
          <Overview />
        </SearchContextProvider>,
      )
      await screen.findByText('Show A')
      fireEvent.change(screen.getByLabelText('Sort overview items'), {
        target: { value: sort },
      })
    }

    it.each([
      ['Most Played (Tracearr)', 'tracearrPlays', 'desc'],
      ['Least Played (Tracearr)', 'tracearrPlays', 'asc'],
      ['Most Watch Time (Tracearr)', 'tracearrWatchTime', 'desc'],
      ['Least Watch Time (Tracearr)', 'tracearrWatchTime', 'asc'],
    ])(
      'shows the order the server gives for %s',
      async (label, sort, order) => {
        await chooseSort(`${sort}.${order}`, async (path) => ({
          totalSize: 3,
          items: (path.includes(`sort=${sort}&sortOrder=${order}`)
            ? ['B', 'C', 'A']
            : []
          ).map(show),
        }))

        await waitFor(() =>
          expect(shownTitles()).toEqual(['Show B', 'Show C', 'Show A']),
        )
        expect(
          screen.getByRole<HTMLOptionElement>('option', { name: label })
            .selected,
        ).toBe(true)
      },
    )

    it('says so and goes back to the title order without a history', async () => {
      let fail: (error: unknown) => void
      await chooseSort(
        'tracearrPlays.desc',
        () => new Promise((_, reject) => (fail = reject)),
      )
      fireEvent.click(screen.getByRole('button', { name: 'Select items' }))
      fireEvent.click(screen.getByTestId('overview-select-A'))
      fireEvent.click(
        screen.getByRole('button', { name: 'Add/Exclude selected (1)' }),
      )
      expect(screen.getByTestId('media-action-submit')).toBeTruthy()

      await act(async () =>
        fail(
          new AxiosError('', undefined, undefined, undefined, {
            status: 502,
          } as AxiosResponse),
        ),
      )

      await waitFor(() => expect(toast.error).toHaveBeenCalledTimes(1))
      await waitFor(() =>
        expect(getApiHandlerMock.mock.lastCall?.[0]).toContain(
          'sort=title&sortOrder=asc',
        ),
      )
      expect(
        screen.getByLabelText<HTMLSelectElement>('Sort overview items').value,
      ).toBe('title.asc')
      // The dialog would go on for no item at all.
      expect(screen.queryByTestId('media-action-submit')).toBeNull()
    })

    // The start page cannot sort: it is what finds the library.
    it.each([
      ['Tracearr has no key', 'shows-library', { tracearr_url: 'http://t' }],
      ['Tracearr has no URL', 'shows-library', { tracearr_api_key: 'key' }],
      [
        'there is no library',
        undefined,
        { tracearr_url: 'http://t', tracearr_api_key: 'key' },
      ],
    ])('is not offered while %s', async (_, libraryId, stored) => {
      settings = stored
      libraries = libraryId
        ? [{ id: libraryId, title: 'Shows', type: 'show' } as MediaLibrary]
        : []
      render(
        <SearchContextProvider>
          <Overview />
        </SearchContextProvider>,
      )
      await waitFor(() => expect(getApiHandlerMock).toHaveBeenCalledTimes(1))

      expect(screen.queryByRole('option', { name: /Tracearr/ })).toBeNull()
    })
  })

  it('clears selected items when changing the overview sort', async () => {
    libraries = [
      {
        id: 'shows-library',
        title: 'Shows',
        type: 'show',
      } as MediaLibrary,
    ]
    getApiHandlerMock.mockImplementation(async (path: string) => {
      if (path.startsWith('/media-server/overview/bootstrap?')) {
        return {
          libraries,
          selectedLibraryId: 'shows-library',
          content: {
            totalSize: 1,
            items: [{ id: 'item-1', title: 'Item One', type: 'show' }],
          },
        }
      }
      if (path.startsWith('/media-server/library/shows-library/content?')) {
        return {
          totalSize: 1,
          items: [{ id: 'item-2', title: 'Item Two', type: 'show' }],
        }
      }
      throw new Error(`Unexpected API request: ${path}`)
    })

    render(
      <SearchContextProvider>
        <Overview />
      </SearchContextProvider>,
    )

    await waitFor(() => {
      expect(screen.getByText('Item One')).toBeTruthy()
    })
    fireEvent.click(screen.getByRole('button', { name: 'Select items' }))
    fireEvent.click(screen.getByTestId('overview-select-item-1'))
    expect(
      screen
        .getByRole('button', { name: 'Add/Exclude selected (1)' })
        .hasAttribute('disabled'),
    ).toBe(false)

    fireEvent.change(screen.getByLabelText('Sort overview items'), {
      target: { value: 'title.desc' },
    })

    await waitFor(() => {
      expect(screen.getByText('Item Two')).toBeTruthy()
    })
    expect(
      screen
        .getByRole('button', { name: 'Add/Exclude selected' })
        .hasAttribute('disabled'),
    ).toBe(true)
  })

  describe('when the first request of a new sort fails', () => {
    let requestedOrders: (string | null)[]

    beforeEach(async () => {
      requestedOrders = []
      getApiHandlerMock.mockImplementation(async (path: string) => {
        if (path.startsWith('/media-server/overview/bootstrap?')) {
          return {
            libraries: [{ id: 'shows-library', title: 'Shows', type: 'show' }],
            selectedLibraryId: 'shows-library',
            content: {
              totalSize: 31,
              items: [{ id: 'item-1', title: 'Item One', type: 'show' }],
            },
          }
        }
        requestedOrders.push(new URLSearchParams(path).get('sortOrder'))
        if (requestedOrders.length === 1) {
          throw new Error('Bad gateway')
        }
        return {
          totalSize: 31,
          items: [{ id: 'item-2', title: 'Item Two', type: 'show' }],
        }
      })

      render(
        <SearchContextProvider>
          <Overview />
        </SearchContextProvider>,
      )
      await screen.findByText('Item One')

      vi.useFakeTimers()
      fireEvent.change(screen.getByLabelText('Sort overview items'), {
        target: { value: 'title.desc' },
      })
      await act(() => vi.advanceTimersByTimeAsync(4_999))
    })

    // The next request used to follow at once, and added the new order's first
    // items below the old cards.
    it('asks for it again after a pause and shows it alone', async () => {
      // What the grid does as soon as it is not loading.
      fireEvent.click(screen.getByTestId('overview-fetch-more'))
      expect(requestedOrders).toEqual(['desc'])

      await act(() => vi.advanceTimersByTimeAsync(1))
      expect(requestedOrders).toEqual(['desc', 'desc'])
      expect(screen.getByText('Item Two')).toBeTruthy()
      expect(screen.queryByText('Item One')).toBeNull()
    })

    it('does not go back to it once another sort is chosen', async () => {
      fireEvent.change(screen.getByLabelText('Sort overview items'), {
        target: { value: 'title.asc' },
      })

      await act(() => vi.advanceTimersByTimeAsync(1))
      expect(requestedOrders).toEqual(['desc', 'asc'])
    })
  })

  // It used to free the page for a second request, and both were added.
  it('does not ask twice for a page when a replaced bootstrap answers late', async () => {
    const replaced = createDeferred<object>()
    const bootstrap = {
      libraries: [{ id: 'movies-library', title: 'Movies', type: 'movie' }],
      selectedLibraryId: 'movies-library',
      content: {
        totalSize: 31,
        items: [{ id: 'item-1', title: 'Item One', type: 'movie' }],
      },
    }
    getApiHandlerMock
      .mockReturnValueOnce(replaced.promise)
      .mockResolvedValueOnce(bootstrap)
      .mockReturnValue(createDeferred().promise)

    render(
      <SearchContextProvider>
        <Overview />
      </SearchContextProvider>,
    )
    fireEvent.change(screen.getByLabelText('Sort overview items'), {
      target: { value: 'title.desc' },
    })
    await screen.findByText('Item One')
    fireEvent.click(screen.getByTestId('overview-fetch-more'))

    await act(async () => replaced.resolve(bootstrap))
    fireEvent.click(screen.getByTestId('overview-fetch-more'))

    expect(getApiHandlerMock).toHaveBeenCalledTimes(3)
  })

  it('preserves the loaded page count when refreshing sorted overview content', async () => {
    libraries = [
      {
        id: 'shows-library',
        title: 'Shows',
        type: 'show',
      } as MediaLibrary,
    ]

    getApiHandlerMock.mockImplementation(async (path: string) => {
      if (path.startsWith('/media-server/overview/bootstrap?')) {
        return {
          libraries,
          selectedLibraryId: 'shows-library',
          content: {
            totalSize: 91,
            items: Array.from({ length: 30 }, (_, index) => ({
              id: `boot-${index + 1}`,
              title: `Boot Item ${index + 1}`,
              type: 'show',
            })),
          },
        }
      }

      if (
        path.includes('sort=title&sortOrder=desc') &&
        path.startsWith('/media-server/library/shows-library/content?')
      ) {
        if (path.includes('page=1')) {
          expect(path).toContain('limit=60')

          return {
            totalSize: 91,
            items: Array.from({ length: 60 }, (_, index) => ({
              id: `sorted-${index + 1}`,
              title: `Sorted Item ${index + 1}`,
              type: 'show',
            })),
          }
        }

        expect(path).toContain('page=3')
        expect(path).toContain('limit=30')

        return {
          totalSize: 91,
          items: [{ id: 'sorted-tail', title: 'Sorted Tail', type: 'show' }],
        }
      }

      if (path.startsWith('/media-server/library/shows-library/content?')) {
        expect(path).toContain('page=2')

        return {
          totalSize: 91,
          items: Array.from({ length: 30 }, (_, index) => ({
            id: `page-2-${index + 1}`,
            title: `Page 2 Item ${index + 1}`,
            type: 'show',
          })),
        }
      }

      throw new Error(`Unexpected API request: ${path}`)
    })

    render(
      <SearchContextProvider>
        <Overview />
      </SearchContextProvider>,
    )

    await waitFor(() => {
      expect(screen.getByText('Boot Item 1')).toBeTruthy()
    })

    fireEvent.click(screen.getByTestId('overview-fetch-more'))

    await waitFor(() => {
      expect(screen.getByText('Page 2 Item 1')).toBeTruthy()
    })

    fireEvent.change(screen.getByLabelText('Sort overview items'), {
      target: { value: 'title.desc' },
    })

    await waitFor(() => {
      expect(getApiHandlerMock).toHaveBeenCalledTimes(3)
    })

    expect(getApiHandlerMock.mock.calls[2]?.[0]).toContain('page=1')
    expect(getApiHandlerMock.mock.calls[2]?.[0]).toContain('limit=60')
    expect(getApiHandlerMock.mock.calls[2]?.[0]).toContain(
      'sort=title&sortOrder=desc',
    )

    await waitFor(() => {
      expect(screen.getByText('Sorted Item 60')).toBeTruthy()
    })

    fireEvent.click(screen.getByTestId('overview-fetch-more'))

    await waitFor(() => {
      expect(getApiHandlerMock).toHaveBeenCalledTimes(4)
    })

    expect(getApiHandlerMock.mock.calls[3]?.[0]).toContain('page=3')
    expect(getApiHandlerMock.mock.calls[3]?.[0]).toContain('limit=30')

    await waitFor(() => {
      expect(screen.getByText('Sorted Tail')).toBeTruthy()
    })
  })
})
