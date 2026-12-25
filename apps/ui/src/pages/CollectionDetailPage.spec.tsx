import {
  ECollectionLogType,
  MaintainerrEvent,
  ServarrAction,
} from '@maintainerr/contracts'
import { QueryClientProvider } from '@tanstack/react-query'
import { Link, MemoryRouter, Route, Routes } from 'react-router-dom'
import { expect, it, vi } from 'vitest'
import { createTestQueryClient } from '../test-utils/queryClient'
import { act, fireEvent, render, screen, waitFor } from '../test-utils/render'
import GetApiHandler, { PostApiHandler } from '../utils/ApiHandler'
import { logClientError } from '../utils/ClientLogger'
import CollectionDetailPage from './CollectionDetailPage'
import CollectionInfoPage from './CollectionInfoPage'
import CollectionMediaPage from './CollectionMediaPage'

vi.mock('../utils/ApiHandler', () => ({
  default: vi.fn(),
  PostApiHandler: vi.fn(),
}))

vi.mock('../utils/ClientLogger', () => ({ logClientError: vi.fn() }))

vi.mock('../contexts/taskstatus-context', () => ({
  useTaskStatusContext: () => ({ collectionHandlerRunning: false }),
}))

const listeners = new Map<string, (event: { time: number }) => unknown>()
let runs = 0
const endRun = () => {
  const event = { time: ++runs }
  return act(() =>
    Promise.all([...listeners.values()].map((listen) => listen(event))),
  )
}
vi.mock('../contexts/events-context', async () => {
  const { useId, useState } =
    await vi.importActual<typeof import('react')>('react')
  return {
    useEvent: (type: MaintainerrEvent, listener?: (event: object) => void) => {
      const [lastEvent, setLastEvent] = useState<object>()
      const id = useId()
      if (type === MaintainerrEvent.CollectionHandler_Finished) {
        listeners.set(id, (event) => {
          setLastEvent(event)
          return listener?.(event)
        })
      }
      return lastEvent
    },
  }
})

vi.mock('../components/Overview/Content', () => ({
  default: ({ data }: { data: Array<{ id: string; title: string }> }) =>
    data.map((item) => <p key={item.id}>{item.title}</p>),
}))

it('lists the items of the collection a link leads to', async () => {
  vi.mocked(GetApiHandler).mockImplementation(async (path: string) => {
    const id = path.split('/')[3]
    if (!path.includes('/content/')) {
      return { id: Number(id), title: `Collection ${id}`, type: 'movie' }
    }
    const item = { id: `movie-${id}`, title: `Movie in ${id}` }
    return {
      totalSize: 1,
      items: path.includes('/content/1?')
        ? [{ mediaServerId: item.id, mediaData: item }]
        : [],
    }
  })

  render(
    <QueryClientProvider client={createTestQueryClient()}>
      <MemoryRouter initialEntries={['/collections/1']}>
        <Link to="/collections/1">To 1</Link>
        <Link to="/collections/2">To 2</Link>
        <Routes>
          <Route path="/collections/:id" element={<CollectionDetailPage />}>
            <Route index element={<CollectionMediaPage />} />
          </Route>
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  )

  await screen.findByText('Movie in 1')
  fireEvent.click(screen.getByText('To 2'))
  await screen.findByText('Movie in 2')
  fireEvent.click(screen.getByText('To 1'))

  await screen.findByText('Movie in 1')
  expect(screen.queryByText('Movie in 2')).toBeNull()
})

// The first page of a list has the item, the second none.
const page = (path: string, item: object) => ({
  totalSize: 1,
  items: path.includes('/content/1?') ? [item] : [],
})

const openCollection = (path: string, answer: (path: string) => unknown) => {
  listeners.clear()
  vi.mocked(GetApiHandler).mockImplementation(async (path: string) =>
    path === '/collections/collection/1'
      ? {
          id: 1,
          title: 'Collection 1',
          type: 'movie',
          isActive: true,
          arrAction: ServarrAction.DELETE,
          deleteAfterDays: 30,
        }
      : answer(path),
  )
  const queries = { retryDelay: 0 }
  render(
    <QueryClientProvider
      client={createTestQueryClient({ defaultOptions: { queries } })}
    >
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="/collections/:id" element={<CollectionDetailPage />}>
            <Route index element={<CollectionMediaPage />} />
            <Route path="info" element={<CollectionInfoPage />} />
          </Route>
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

it('handles the collection, and starts its list over only after a run that took an item off it', async () => {
  let members = ['1', '2']
  let title = 'First answer'
  openCollection('/collections/1', (path) =>
    path === '/collections/media?collectionId=1'
      ? members.map((mediaServerId) => ({ mediaServerId }))
      : page(path, { mediaServerId: '1', mediaData: { id: '1', title } }),
  )
  await screen.findByText('First answer')

  fireEvent.click(screen.getByRole('button', { name: 'Handle Collection' }))
  expect(PostApiHandler).toHaveBeenCalledWith('/collections/1/handle', {})

  fireEvent.change(screen.getByLabelText('Sort collection items'), {
    target: { value: 'title.desc' },
  })
  fireEvent.click(screen.getByRole('button', { name: 'Select items' }))
  await screen.findByText('First answer')

  title = 'Second answer'
  await endRun()
  expect(screen.getByText('First answer')).toBeTruthy()
  expect(screen.getByRole('button', { name: 'Done selecting' })).toBeTruthy()

  members = ['2']
  await endRun()
  await screen.findByText('Second answer')
  expect(screen.getByRole('button', { name: 'Select items' })).toBeTruthy()
  expect(GetApiHandler).toHaveBeenLastCalledWith(
    expect.stringContaining('sort=title&sortOrder=desc'),
  )
})

it('reads the log again after a run, and stays when the collection cannot be read', async () => {
  let message = 'Before the run'
  openCollection('/collections/1/info', (path) =>
    page(path, { type: ECollectionLogType.MEDIA, timestamp: 0, message }),
  )
  await screen.findByText('Before the run')

  message = 'After the run'
  await endRun()
  await screen.findByText('After the run')

  vi.mocked(GetApiHandler).mockRejectedValue(new Error('No answer'))
  await endRun()
  await waitFor(() => expect(logClientError).toHaveBeenCalled())
  expect(screen.getByRole('heading', { name: 'Collection 1' })).toBeTruthy()
})
