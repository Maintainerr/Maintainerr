import { t as globalT } from '@lingui/core/macro'
import { useLingui } from '@lingui/react/macro'
import { ServarrAction } from '@maintainerr/contracts'
import { AxiosError } from 'axios'
import { toast } from 'react-toastify'
import { handleCollection } from '../../../api/collections'
import { useTaskStatusContext } from '../../../contexts/taskstatus-context'
import ExecuteButton from '../../Common/ExecuteButton'
import type { ICollection } from '../index'

interface HandleCollectionButtonProps {
  collection: ICollection
}

// "Handle Collections" for one collection: only members whose countdown has
// ended, so like the global button it needs no confirmation.
const HandleCollectionButton = ({
  collection,
}: HandleCollectionButtonProps) => {
  const { t } = useLingui()
  const { collectionHandlerRunning } = useTaskStatusContext()

  // The collection handler skips these, so there would be nothing to run. A
  // quality profile change is always due; any other action without "take
  // action after days" never is.
  if (
    !collection.id ||
    !collection.isActive ||
    collection.arrAction === ServarrAction.DO_NOTHING ||
    (collection.deleteAfterDays == null &&
      collection.arrAction !== ServarrAction.CHANGE_QUALITY_PROFILE)
  ) {
    return null
  }

  const collectionId = collection.id
  const collectionTitle = collection.title

  const handleClick = async () => {
    try {
      await handleCollection(collectionId)

      toast.success(
        globalT`Initiated handling of ${collectionTitle} in the background.`,
      )
    } catch (error) {
      toast.error(
        error instanceof AxiosError && error.response?.status === 409
          ? globalT`Collection handling is already running.`
          : globalT`Failed to initiate collection handling.`,
      )
    }
  }

  return (
    <ExecuteButton
      className="mx-0 shrink-0"
      onClick={() => void handleClick()}
      text={t`Handle Collection`}
      title={t`Runs the collection action on the items in this collection whose countdown has ended.`}
      executing={collectionHandlerRunning}
      disabled={collectionHandlerRunning}
    />
  )
}

export default HandleCollectionButton
