import { AxiosError, type AxiosResponse } from 'axios'
import type { ReactElement } from 'react'
import { act, fireEvent, render, screen, waitFor } from '../test-utils/render'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { toast } from 'react-toastify'
import { type ISettings, useSettings } from '../api/settings'
import { ServarrAction } from '@maintainerr/contracts'
import type { ICollection } from '../components/Collection'
import type { MediaActionOutcome } from '../components/Common/MediaActionModal'
import { useMediaServerType } from '../hooks/useMediaServerType'
import { buildQuerySuccessResult } from '../test-utils/queryResults'
import GetApiHandler, { PostApiHandler } from '../utils/ApiHandler'
import CollectionMediaPage, {
  mapCollectionMediaItemsToMediaData,
} from './CollectionMediaPage'

const outletContext = {
  collection: {
    id: 42,
    libraryId: 'library-1',
    title: 'Test Collection',
    type: 'movie',
    arrAction: ServarrAction.DELETE,
  } as ICollection,
  canTestMedia: true,
  openMediaTestModal: vi.fn(),
}

vi.mock('../api/settings', () => ({ useSettings: vi.fn() }))

vi.mock('../utils/ApiHandler', () => ({
  default: vi.fn(),
  PostApiHandler: vi.fn(),
}))

vi.mock('@tanstack/react-query', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@tanstack/react-query')>()),
  useQueryClient: () => ({ invalidateQueries: vi.fn() }),
}))

// The shared modal has its own spec; this only hands back an outcome.
let submittedOutcome: MediaActionOutcome = {
  action: 'exclusion-add',
  succeededIds: [],
  failedIds: [],
}

let answerAction: (outcome: MediaActionOutcome) => void

vi.mock('../components/Common/MediaActionModal', () => ({
  default: ({
    onSubmitted,
  }: {
    onSubmitted: (outcome: MediaActionOutcome) => void
  }) => {
    answerAction = onSubmitted
    return (
      <button
        data-testid="media-action-submit"
        onClick={() => onSubmitted(submittedOutcome)}
      >
        Submit
      </button>
    )
  },
}))

vi.mock('../hooks/useMediaServerType', () => ({
  useMediaServerType: vi.fn(),
}))

vi.mock('react-toastify', () => ({
  toast: { success: vi.fn(), error: vi.fn() },
}))

vi.mock('react-router-dom', () => ({
  useOutletContext: () => outletContext,
  useParams: () => ({ id: '42' }),
}))

vi.mock('../components/Overview/Content', () => ({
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
    <div data-testid="collection-media-items">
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

const buildMediaItem = (id: string) => ({
  id,
  collectionId: 42,
  mediaServerId: id,
  addDate: new Date('2026-04-20T00:00:00.000Z'),
  isManual: false,
  collection: {} as never,
  mediaData: {
    id,
    title: `Item ${id}`,
    type: 'movie' as const,
    guid: `guid-${id}`,
    addedAt: new Date('2026-04-20T00:00:00.000Z'),
    providerIds: {},
    mediaSources: [],
    library: { id: 'library-1', title: 'Test Library' },
  },
})

describe('CollectionMediaPage', () => {
  it('maps manual state without mutating the original media data objects', () => {
    const sharedMediaData = {
      id: 'episode-1',
      title: 'Episode 1',
      type: 'episode' as const,
      guid: 'test-guid-1',
      addedAt: new Date('2026-04-20T00:00:00.000Z'),
      providerIds: {},
      mediaSources: [],
      library: { id: 'lib-1', title: 'Test Library' },
      maintainerrIsManual: false,
    }

    const result = mapCollectionMediaItemsToMediaData([
      {
        id: 1,
        collectionId: 7,
        mediaServerId: 'episode-1',
        addDate: new Date('2026-04-20T00:00:00.000Z'),
        isManual: true,
        collection: {} as never,
        mediaData: sharedMediaData,
      },
      {
        id: 2,
        collectionId: 7,
        mediaServerId: 'episode-2',
        addDate: new Date('2026-04-20T00:00:00.000Z'),
        isManual: false,
        collection: {} as never,
        mediaData: sharedMediaData,
      },
    ])

    expect(result[0].maintainerrIsManual).toBe(true)
    expect(result[1].maintainerrIsManual).toBe(false)
    expect(sharedMediaData.maintainerrIsManual).toBe(false)
    expect(result[0]).not.toBe(sharedMediaData)
    expect(result[1]).not.toBe(sharedMediaData)
  })

  describe('bulk exclusion', () => {
    const getApiHandlerMock = vi.mocked(GetApiHandler)

    beforeEach(() => {
      getApiHandlerMock.mockReset()
      submittedOutcome = {
        action: 'exclusion-add',
        succeededIds: [],
        failedIds: [],
      }
      vi.mocked(toast.success).mockReset()
      vi.mocked(toast.error).mockReset()
      vi.mocked(useSettings).mockReturnValue(
        buildQuerySuccessResult({} as ISettings),
      )
      vi.mocked(useMediaServerType).mockReturnValue({
        mediaServerType: undefined,
      } as unknown as ReturnType<typeof useMediaServerType>)
      getApiHandlerMock.mockImplementation(async (path: string) => ({
        totalSize: 2,
        items: path.includes('/content/1?')
          ? [buildMediaItem('movie-1'), buildMediaItem('movie-2')]
          : [],
      }))
    })

    const openDialog = (ids: string[]) => {
      fireEvent.click(screen.getByRole('button', { name: 'Select items' }))
      for (const id of ids) {
        fireEvent.click(screen.getByTestId(`select-${id}`))
      }
      fireEvent.click(
        screen.getByRole('button', {
          name: `Add/Exclude selected (${ids.length})`,
        }),
      )
    }

    const selectAndSubmit = async (ids: string[]) => {
      render(<CollectionMediaPage />)

      await waitFor(() => expect(screen.getByText('Item movie-1')).toBeTruthy())

      openDialog(ids)
      fireEvent.click(screen.getByTestId('media-action-submit'))
    }

    // The default sorts nothing by itself, which kept the sort before it (#2586).
    it('goes back to the default order after another sort', async () => {
      getApiHandlerMock.mockImplementation(async (path: string) => ({
        totalSize: 1,
        items: path.includes('/content/1?')
          ? [buildMediaItem(path.includes('sort=') ? 'by-title' : 'latest')]
          : [],
      }))
      render(<CollectionMediaPage />)
      await screen.findByText('Item latest')
      // Not without a Tracearr to ask.
      expect(screen.queryByRole('option', { name: /Tracearr/ })).toBeNull()

      const sort = screen.getByRole('combobox')
      fireEvent.change(sort, { target: { value: 'title.desc' } })
      await screen.findByText('Item by-title')
      fireEvent.change(sort, { target: { value: '' } })

      expect(await screen.findByText('Item latest')).toBeTruthy()
    })

    describe('sorted by Tracearr', () => {
      const MOST_PLAYED = 'tracearrPlays.desc'
      const failure = (status: number) =>
        new AxiosError('', undefined, undefined, undefined, {
          status,
        } as AxiosResponse)
      const noHistory = () => failure(502)
      const offered = () =>
        screen
          .queryAllByRole<HTMLOptionElement>('option', { name: /Tracearr/ })
          .map((option) => option.value)
      const shown = () =>
        [...screen.getByTestId('collection-media-items').children].map(
          (item) => item.textContent,
        )
      const choose = (value: string) =>
        fireEvent.change(screen.getByRole('combobox'), { target: { value } })
      const chosen = () => screen.getByRole<HTMLSelectElement>('combobox').value
      // The default order is a, b; by plays it is b, a.
      const answer = (byPlays: (path: string) => Promise<unknown>) =>
        getApiHandlerMock.mockImplementation(async (path: string) =>
          path.includes('sort=tracearrPlays&sortOrder=desc')
            ? await byPlays(path)
            : { totalSize: 2, items: ['a', 'b'].map(buildMediaItem) },
        )
      const ranked = async () => ({
        totalSize: 2,
        items: ['b', 'a'].map(buildMediaItem),
      })

      let rerender: (ui: ReactElement) => void

      beforeEach(async () => {
        vi.mocked(useSettings).mockReturnValue(
          buildQuerySuccessResult({
            tracearr_url: 'http://tracearr.local',
            tracearr_api_key: 'key',
          } as ISettings),
        )
        answer(ranked)
        rerender = render(<CollectionMediaPage />).rerender
        await waitFor(() => expect(shown()).toEqual(['Item a', 'Item b']))
      })

      it('shows the order it gives', async () => {
        choose(MOST_PLAYED)

        await waitFor(() => expect(shown()).toEqual(['Item b', 'Item a']))
        expect(chosen()).toBe(MOST_PLAYED)
      })

      it('goes back to the default order without a history', async () => {
        answer(() => Promise.reject(noHistory()))
        choose(MOST_PLAYED)

        await waitFor(() => expect(toast.error).toHaveBeenCalledTimes(1))
        await waitFor(() => expect(shown()).toEqual(['Item a', 'Item b']))
        expect(chosen()).toBe('')
      })

      it.each([
        ['in another sort without a history', 'title.asc', 502],
        ['when the server fails in another way', MOST_PLAYED, 500],
      ])('stays %s', async (_, sort, status) => {
        getApiHandlerMock.mockRejectedValueOnce(failure(status))
        choose(sort)
        await waitFor(() => expect(getApiHandlerMock).toHaveBeenCalledTimes(2))
        await act(async () => {})

        expect(toast.error).not.toHaveBeenCalled()
        expect(chosen()).toBe(sort)
      })

      // Its next page would come in the default order otherwise.
      it('stays in it when Tracearr is removed meanwhile', async () => {
        choose(MOST_PLAYED)
        await waitFor(() => expect(shown()).toEqual(['Item b', 'Item a']))

        vi.mocked(useSettings).mockReturnValue(
          buildQuerySuccessResult({} as ISettings),
        )
        rerender(<CollectionMediaPage />)

        expect(chosen()).toBe(MOST_PLAYED)
        expect(offered()).toEqual([MOST_PLAYED])
        choose('')
        expect(offered()).toEqual([])
      })

      // The dialog would go on for no item at all.
      it('closes an open dialog when it goes back after a later page', async () => {
        let fail: (error: unknown) => void
        answer(async (path) =>
          path.includes('/content/1?')
            ? { ...(await ranked()), totalSize: 60 }
            : new Promise((_, reject) => (fail = reject)),
        )
        choose(MOST_PLAYED)
        await waitFor(() => expect(shown()).toEqual(['Item b', 'Item a']))
        openDialog(['b'])
        expect(screen.getByTestId('media-action-submit')).toBeTruthy()

        await act(async () => fail(noHistory()))

        await waitFor(() => expect(chosen()).toBe(''))
        expect(screen.queryByTestId('media-action-submit')).toBeNull()

        // Its action may still be under way: that outcome takes the selection
        // back, so a dialog opened since must not go on with it.
        const answerEarlier = answerAction
        openDialog(['a'])
        act(() => answerEarlier({ ...submittedOutcome, failedIds: ['b'] }))
        expect(screen.queryByTestId('media-action-submit')).toBeNull()
      })

      it('stays when a request from before the last choice fails', async () => {
        let fail: (error: unknown) => void
        answer(() => new Promise((_, reject) => (fail = reject)))
        choose(MOST_PLAYED)
        await waitFor(() => expect(getApiHandlerMock).toHaveBeenCalledTimes(2))
        choose('title.asc')
        answer(ranked)
        choose(MOST_PLAYED)
        await waitFor(() => expect(shown()).toEqual(['Item b', 'Item a']))

        await act(async () => fail(noHistory()))

        expect(toast.error).not.toHaveBeenCalled()
        expect(chosen()).toBe(MOST_PLAYED)
        expect(shown()).toEqual(['Item b', 'Item a'])
      })
    })

    // The item leaves this collection, and the grid holds its own state, so
    // nothing refetches it away.
    it('drops the cards a removal from every collection took out', async () => {
      submittedOutcome = {
        action: 'collection-remove',
        succeededIds: ['movie-1'],
        failedIds: [],
      }

      await selectAndSubmit(['movie-1'])

      await waitFor(() => expect(screen.queryByText('Item movie-1')).toBeNull())
      expect(screen.getByText('Item movie-2')).toBeTruthy()
      expect(toast.success).toHaveBeenCalledWith(
        '1 item removed from every collection.',
      )
    })

    it('keeps the cards an action aimed at another collection left alone', async () => {
      submittedOutcome = {
        action: 'exclusion-add',
        collectionId: 7,
        succeededIds: ['movie-1'],
        failedIds: [],
      }

      await selectAndSubmit(['movie-1'])

      await waitFor(() =>
        expect(toast.success).toHaveBeenCalledWith('1 item excluded.'),
      )
      expect(screen.getByText('Item movie-1')).toBeTruthy()
    })

    it('keeps the cards an action left in the collection', async () => {
      submittedOutcome = {
        action: 'exclusion-remove',
        succeededIds: ['movie-1'],
        failedIds: [],
      }

      await selectAndSubmit(['movie-1'])

      await waitFor(() =>
        expect(toast.success).toHaveBeenCalledWith('1 item un-excluded.'),
      )
      expect(screen.getByText('Item movie-1')).toBeTruthy()
    })

    it('keeps a failed item on screen and selected', async () => {
      submittedOutcome = {
        action: 'exclusion-add',
        collectionId: 42,
        succeededIds: ['movie-1'],
        failedIds: ['movie-2'],
        failureReasons: ["Failed - not in this collection's library"],
      }

      await selectAndSubmit(['movie-1', 'movie-2'])

      await waitFor(() => expect(screen.queryByText('Item movie-1')).toBeNull())
      expect(screen.getByText('Item movie-2')).toBeTruthy()
      expect(
        screen.getByRole('button', { name: 'Add/Exclude selected (1)' }),
      ).toBeTruthy()
      expect(
        screen.getByRole('button', { name: 'Done selecting' }),
      ).toBeTruthy()
      // The server says why per item; a bare count leaves the user guessing.
      expect(toast.error).toHaveBeenCalledWith(
        "1 item excluded. 1 item could not be excluded (not in this collection's library); the failed items stay selected.",
      )
    })

    describe('Trigger Rule Action', () => {
      const postMock = vi.mocked(PostApiHandler)
      const trigger = (name: string) => screen.getByRole('button', { name })

      beforeEach(() => {
        postMock.mockReset()
      })
      afterEach(() => {
        outletContext.collection.arrAction = ServarrAction.DELETE
      })

      it('runs only once confirmed, and keeps what failed selected', async () => {
        postMock.mockImplementation(async (_path, body) => {
          if ((body as { mediaId: string }).mediaId === 'movie-1') {
            throw new AxiosError('', undefined, undefined, undefined, {
              status: 409,
              data: { message: 'already running' },
            } as AxiosResponse)
          }
        })
        render(<CollectionMediaPage />)
        await screen.findByText('Item movie-1')
        expect(trigger('Trigger Rule Action')).toHaveProperty('disabled', true)

        fireEvent.click(trigger('Select items'))
        fireEvent.click(screen.getByTestId('select-movie-1'))
        fireEvent.click(screen.getByTestId('select-movie-2'))
        fireEvent.click(trigger('Trigger Rule Action (2)'))
        expect(screen.getByText('Delete this movie')).toBeTruthy()
        expect(postMock).not.toHaveBeenCalled()

        fireEvent.click(trigger('Trigger now'))

        // The first one's failure does not keep the second from its action.
        await waitFor(() =>
          expect(screen.queryByText('Item movie-2')).toBeNull(),
        )
        expect(postMock.mock.calls).toEqual(
          ['movie-1', 'movie-2'].map((mediaId) => [
            '/collections/media/handle',
            { collectionId: 42, mediaId },
          ]),
        )
        expect(screen.getByText('Item movie-1')).toBeTruthy()
        expect(trigger('Trigger Rule Action (1)')).toBeTruthy()
        expect(screen.queryByText('Trigger now')).toBeNull()
        expect(toast.error).toHaveBeenCalledWith(
          '1 item handled. 1 item could not be handled (already running); the failed items stay selected.',
        )
      })

      it('is not offered for a collection that does nothing', async () => {
        outletContext.collection.arrAction = ServarrAction.DO_NOTHING
        render(<CollectionMediaPage />)
        await screen.findByText('Item movie-1')

        expect(
          screen.queryByRole('button', { name: 'Trigger Rule Action' }),
        ).toBeNull()
      })
    })
  })
})
