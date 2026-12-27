import { QueryClientProvider } from '@tanstack/react-query'
import { createMemoryRouter, RouterProvider } from 'react-router-dom'
import { expect, it, vi } from 'vitest'
import { createDeferred } from '../test-utils/createDeferred'
import { createTestQueryClient } from '../test-utils/queryClient'
import { act, fireEvent, render, screen, waitFor } from '../test-utils/render'
import { buildRuleGroup } from '../test-utils/ruleGroups'
import RuleFormPage from './RuleFormPage'

vi.mock('../utils/ApiHandler', () => ({
  default: async (path: string) => {
    if (path === '/rules/1') return buildRuleGroup({ name: 'The original' })
    return path === '/rules/constants' ? { applications: [] } : []
  },
  // Saves that do not finish.
  PostApiHandler: () => new Promise(() => {}),
  PutApiHandler: () => new Promise(() => {}),
}))

const openAndRename = async (initialIndex: number) => {
  // Loads on the first visit, as in the app.
  const listPage = createDeferred<{ element: string }>()
  const router = createMemoryRouter(
    [
      { path: '/rules', lazy: () => listPage.promise },
      { path: '/rules/edit/:id', Component: RuleFormPage },
      { path: '/rules/clone/:id', Component: RuleFormPage },
    ],
    { initialEntries: ['/rules/edit/1', '/rules/clone/1'], initialIndex },
  )
  render(
    <QueryClientProvider client={createTestQueryClient()}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  )
  fireEvent.change(await screen.findByDisplayValue('The original'), {
    target: { value: 'The clone' },
  })
  return { router, listPage }
}

// A save after Back used to write the clone over the original.
it('clones with the changes made so far, and closes on Back', async () => {
  const { router, listPage } = await openAndRename(0)

  await act(() => router.navigate('/rules/edit/1'))
  await act(() => router.navigate('/rules/clone/1'))
  expect(screen.getByDisplayValue('The clone')).toBeTruthy()
  await act(() => router.navigate(-1))
  // Pressed again while the list loads.
  await act(() => router.navigate(-1))
  listPage.resolve({ element: 'The list' })

  expect(await screen.findByText('The list')).toBeTruthy()
})

// The other page would drop the values of a save that fails, or send it twice.
it.each([
  ['edit', 0, 1],
  ['clone', 1, -1],
])('stays on the %s page while its save runs', async (page, index, delta) => {
  const { router } = await openAndRename(index)
  const save = () =>
    screen.getAllByRole<HTMLButtonElement>('button', { name: 'Save' })[0]

  fireEvent.click(save())
  await waitFor(() => expect(save().disabled).toBe(true))
  await act(() => router.navigate(delta))

  await waitFor(() =>
    expect(router.state.location.pathname).toBe(`/rules/${page}/1`),
  )
  expect(screen.getByDisplayValue('The clone')).toBeTruthy()
})
