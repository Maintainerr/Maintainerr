import { ServarrAction } from '@maintainerr/contracts'
import { QueryClientProvider } from '@tanstack/react-query'
import { describe, expect, it, vi } from 'vitest'
import { createTestQueryClient } from '../../../../test-utils/queryClient'
import { fireEvent, render, screen } from '../../../../test-utils/render'
import type { ICollection } from '../../index'
import TriggerRuleActionButton from './index'

vi.mock('../../../../api/collections', () => ({
  invalidateCollectionQueries: vi.fn(),
  triggerCollectionItemAction: vi.fn(),
}))

const collection: ICollection = {
  id: 1,
  libraryId: 'movies',
  title: 'Movies',
  isActive: true,
  type: 'movie',
  arrAction: ServarrAction.UNMONITOR_DELETE_EXISTING,
  radarrSettingsId: 1,
  media: [],
  manualCollection: false,
  manualCollectionName: '',
  addDate: new Date(0),
  handledMediaAmount: 0,
  lastDurationInSeconds: 0,
  keepLogsForMonths: 6,
}

describe('TriggerRuleActionButton', () => {
  // Radarr runs it as a Delete, which the rule editor shows it as.
  it("confirms a Radarr movie collection's unmonitor and delete existing as a delete", () => {
    render(
      <QueryClientProvider client={createTestQueryClient()}>
        <TriggerRuleActionButton collection={collection} mediaServerId="11" />
      </QueryClientProvider>,
    )

    fireEvent.click(screen.getByRole('button', { name: /Trigger Rule Action/ }))

    expect(screen.getByText('Delete this movie')).toBeTruthy()
  })
})
