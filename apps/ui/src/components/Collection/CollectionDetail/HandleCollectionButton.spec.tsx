import { ServarrAction } from '@maintainerr/contracts'
import { expect, it, vi } from 'vitest'
import { render, screen } from '../../../test-utils/render'
import type { ICollection } from '../index'
import HandleCollectionButton from './HandleCollectionButton'

vi.mock('../../../contexts/taskstatus-context', () => ({
  useTaskStatusContext: () => ({ collectionHandlerRunning: false }),
}))

it.each<[string, boolean, Partial<ICollection>]>([
  ['with days', true, {}],
  ['due at once', true, { deleteAfterDays: 0 }],
  ['inactive', false, { isActive: false }],
  ['set to do nothing', false, { arrAction: ServarrAction.DO_NOTHING }],
  ['without days', false, { deleteAfterDays: undefined }],
  [
    'that changes the quality profile, without days',
    true,
    {
      arrAction: ServarrAction.CHANGE_QUALITY_PROFILE,
      deleteAfterDays: undefined,
    },
  ],
])('is offered for a collection %s: %s', (_label, offered, properties) => {
  const collection = {
    id: 1,
    isActive: true,
    arrAction: ServarrAction.DELETE,
    deleteAfterDays: 30,
    ...properties,
  } as ICollection
  render(<HandleCollectionButton collection={collection} />)

  expect(screen.queryAllByRole('button')).toHaveLength(offered ? 1 : 0)
})
