import { useLingui } from '@lingui/react/macro'
import { ServarrAction } from '@maintainerr/contracts'
import { useTaskStatusContext } from '../../../contexts/taskstatus-context'
import { handleCollections } from '../../../utils/handleCollections'
import ExecuteButton from '../../Common/ExecuteButton'
import type { ICollection } from '../index'

const HandleCollectionButton = ({
  collection: { id, isActive, arrAction, deleteAfterDays },
}: {
  collection: ICollection
}) => {
  const { t } = useLingui()
  const { collectionHandlerRunning } = useTaskStatusContext()

  // The handler skips these. A quality profile change needs no days.
  if (
    !id ||
    !isActive ||
    arrAction === ServarrAction.DO_NOTHING ||
    (deleteAfterDays == null &&
      arrAction !== ServarrAction.CHANGE_QUALITY_PROFILE)
  ) {
    return null
  }

  return (
    <ExecuteButton
      className="mx-0 shrink-0"
      onClick={() => void handleCollections(id)}
      text={t`Handle Collection`}
      title={t`Runs the collection action on the items in this collection whose countdown has ended.`}
      executing={collectionHandlerRunning}
      disabled={collectionHandlerRunning}
    />
  )
}

export default HandleCollectionButton
