import { QueryClientProvider } from '@tanstack/react-query'
import { Link, MemoryRouter, Route, Routes } from 'react-router-dom'
import { expect, it, vi } from 'vitest'
import { createTestQueryClient } from '../test-utils/queryClient'
import { fireEvent, render, screen } from '../test-utils/render'
import GetApiHandler from '../utils/ApiHandler'
import CollectionDetailPage from './CollectionDetailPage'
import CollectionMediaPage from './CollectionMediaPage'

vi.mock('../utils/ApiHandler', () => ({ default: vi.fn() }))

// The title row's run buttons read whether a collection run is going on.
vi.mock('../contexts/taskstatus-context', () => ({
  useTaskStatusContext: () => ({ collectionHandlerRunning: false }),
}))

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
