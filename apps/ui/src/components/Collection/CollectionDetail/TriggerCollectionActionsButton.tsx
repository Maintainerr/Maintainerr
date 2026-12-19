import { PlayIcon } from '@heroicons/react/solid'
import { t as globalT } from '@lingui/core/macro'
import { Trans, useLingui } from '@lingui/react/macro'
import { ServarrAction } from '@maintainerr/contracts'
import { toast } from 'react-toastify'
import { triggerCollectionActions } from '../../../api/collections'
import { useTaskStatusContext } from '../../../contexts/taskstatus-context'
import ConfirmActionButton from '../../Common/ConfirmActionButton'
import type { ICollection } from '../index'
import { getActionSummary } from './TriggerRuleActionButton'

interface TriggerCollectionActionsButtonProps {
  collection: ICollection
}

const TriggerCollectionActionsButton = ({
  collection,
}: TriggerCollectionActionsButtonProps) => {
  const { t } = useLingui()
  const { collectionHandlerRunning } = useTaskStatusContext()

  // The collection handler skips these, so there would be nothing to run.
  if (
    !collection.id ||
    !collection.isActive ||
    collection.arrAction === ServarrAction.DO_NOTHING
  ) {
    return null
  }

  const collectionId = collection.id
  const collectionTitle = collection.title
  const actionSummary = getActionSummary(collection)

  const handleTrigger = async () => {
    await triggerCollectionActions(collectionId)

    toast.success(
      globalT`Started the rule actions for ${collectionTitle} in the background.`,
    )
  }

  return (
    <ConfirmActionButton
      buttonLabel={t`Trigger Rule Actions`}
      buttonIcon={<PlayIcon className="mr-2 h-4 w-4" />}
      buttonType="primary"
      buttonClassName="shrink-0"
      modalTitle={t`Trigger Rule Actions`}
      confirmLabel={t`Trigger now`}
      pendingLabel={t`Triggering...`}
      disabled={collectionHandlerRunning === true}
      errorMessage={t`Failed to trigger the rule actions for this collection.`}
      errorLogSummary="Failed to trigger the rule actions for a collection"
      errorContext="TriggerCollectionActionsButton.handleTrigger"
      onConfirm={handleTrigger}
    >
      <p>
        <Trans>
          This will immediately run the collection action on the items in{' '}
          <span className="font-semibold text-zinc-100">{collectionTitle}</span>
          , without waiting for their countdown.
        </Trans>
      </p>
      <p className="mt-3">
        <Trans>
          Action for each item:
          <span className="font-semibold text-zinc-100"> {actionSummary}</span>.
        </Trans>
      </p>
      <p className="mt-3">
        <Trans>
          Everything a scheduled run skips is still skipped, such as excluded
          items and items that are playing. Items whose action succeeds are
          removed from the collection. This runs in the background.
        </Trans>
      </p>
    </ConfirmActionButton>
  )
}

export default TriggerCollectionActionsButton
