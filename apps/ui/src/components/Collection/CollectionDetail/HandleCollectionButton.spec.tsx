import { ServarrAction } from '@maintainerr/contracts'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen } from '../../../test-utils/render'
import type { ICollection } from '../index'
import HandleCollectionButton from './HandleCollectionButton'

const handleCollection = vi.fn()

vi.mock('../../../api/collections', () => ({
  handleCollection: (...args: unknown[]) => handleCollection(...args),
}))

vi.mock('../../../contexts/taskstatus-context', () => ({
  useTaskStatusContext: () => ({ collectionHandlerRunning: false }),
}))

const buildCollection = (properties: Partial<ICollection> = {}) =>
  ({
    id: 7,
    title: 'Sample Collection',
    type: 'movie',
    isActive: true,
    arrAction: ServarrAction.DELETE,
    deleteAfterDays: 30,
    ...properties,
  }) as ICollection

describe('HandleCollectionButton', () => {
  beforeEach(() => {
    handleCollection.mockReset()
    handleCollection.mockResolvedValue(undefined)
  })

  it('handles that collection on click', async () => {
    render(<HandleCollectionButton collection={buildCollection()} />)

    fireEvent.click(screen.getByRole('button', { name: 'Handle Collection' }))

    await vi.waitFor(() => {
      expect(handleCollection).toHaveBeenCalledWith(7)
    })
  })

  it('is offered for a quality profile change without a countdown', () => {
    render(
      <HandleCollectionButton
        collection={buildCollection({
          arrAction: ServarrAction.CHANGE_QUALITY_PROFILE,
          deleteAfterDays: undefined,
        })}
      />,
    )

    expect(
      screen.getByRole('button', { name: 'Handle Collection' }),
    ).toBeTruthy()
  })

  it.each<[string, Partial<ICollection>]>([
    ['inactive', { isActive: false }],
    ['set to Do Nothing', { arrAction: ServarrAction.DO_NOTHING }],
    ['without a countdown', { deleteAfterDays: undefined }],
  ])('is not offered for a collection that is %s', (_label, properties) => {
    render(<HandleCollectionButton collection={buildCollection(properties)} />)

    expect(
      screen.queryByRole('button', { name: 'Handle Collection' }),
    ).toBeNull()
  })
})
