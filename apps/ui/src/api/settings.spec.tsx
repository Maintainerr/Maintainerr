import { QueryClientProvider } from '@tanstack/react-query'
import { expect, it, vi } from 'vitest'
import { createTestQueryClient } from '../test-utils/queryClient'
import { fireEvent, render, screen } from '../test-utils/render'
import { PatchApiHandler } from '../utils/ApiHandler'
import { usePatchSettings } from './settings'

vi.mock('../utils/ApiHandler', () => ({
  default: vi.fn(),
  DeleteApiHandler: vi.fn(),
  PatchApiHandler: vi.fn(),
  PostApiHandler: vi.fn(),
}))

const Save = () => {
  const { mutate, error } = usePatchSettings()
  return (
    <button onClick={() => mutate({ apikey: '' })}>
      {error?.message ?? 'Save'}
    </button>
  )
}

// The settings pages said "updated" for it.
it('fails to save settings when the server refuses them, which it does with HTTP 200', async () => {
  vi.mocked(PatchApiHandler).mockResolvedValue({
    status: 'NOK',
    code: 0,
    message: 'Refused',
  })
  render(
    <QueryClientProvider client={createTestQueryClient()}>
      <Save />
    </QueryClientProvider>,
  )

  fireEvent.click(screen.getByText('Save'))

  expect(await screen.findByText('Refused')).toBeTruthy()
})
