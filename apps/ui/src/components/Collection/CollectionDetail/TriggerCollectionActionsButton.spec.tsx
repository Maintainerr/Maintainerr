import { ServarrAction } from '@maintainerr/contracts'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen } from '../../../test-utils/render'
import type { ICollection } from '../index'
import TriggerCollectionActionsButton from './TriggerCollectionActionsButton'

const triggerCollectionActions = vi.fn()

vi.mock('../../../api/collections', () => ({
  triggerCollectionActions: (...args: unknown[]) =>
    triggerCollectionActions(...args),
}))

vi.mock('../../../contexts/taskstatus-context', () => ({
  useTaskStatusContext: () => ({ collectionHandlerRunning: false }),
}))

vi.mock('../../../utils/ClientLogger', () => ({
  logClientError: vi.fn(),
}))

const buildCollection = (properties: Partial<ICollection> = {}) =>
  ({
    id: 7,
    title: 'Sample Collection',
    type: 'movie',
    isActive: true,
    arrAction: ServarrAction.DELETE,
    ...properties,
  }) as ICollection

describe('TriggerCollectionActionsButton', () => {
  beforeEach(() => {
    triggerCollectionActions.mockReset()
    triggerCollectionActions.mockResolvedValue(undefined)
  })

  it('runs the collection only once the dialog is confirmed', async () => {
    render(<TriggerCollectionActionsButton collection={buildCollection()} />)

    fireEvent.click(
      screen.getByRole('button', { name: 'Trigger Rule Actions' }),
    )
    expect(triggerCollectionActions).not.toHaveBeenCalled()

    fireEvent.click(screen.getByRole('button', { name: 'Trigger now' }))

    await vi.waitFor(() => {
      expect(triggerCollectionActions).toHaveBeenCalledWith(7)
    })
  })

  it.each<[string, Partial<ICollection>]>([
    ['inactive', { isActive: false }],
    ['set to Do Nothing', { arrAction: ServarrAction.DO_NOTHING }],
  ])('is not offered for a collection that is %s', (_label, properties) => {
    render(
      <TriggerCollectionActionsButton
        collection={buildCollection(properties)}
      />,
    )

    expect(
      screen.queryByRole('button', { name: 'Trigger Rule Actions' }),
    ).toBeNull()
  })
})
