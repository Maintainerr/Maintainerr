import { LightningBoltIcon } from '@heroicons/react/solid'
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
      buttonIcon={<LightningBoltIcon className="mr-1 h-5 w-5" />}
      buttonType="danger"
      // The size of the ExecuteButtons beside it in the title row.
      buttonClassName="h-9 shrink-0 text-base! font-semibold"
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
          This will immediately run the collection action for each item in{' '}
          <span className="font-semibold text-zinc-100">{collectionTitle}</span>
          :<span className="font-semibold text-zinc-100"> {actionSummary}</span>
          .
        </Trans>
      </p>
      <p className="mt-3">
        <Trans>
          Items whose action succeeds{' '}
          <span className="font-semibold text-zinc-100">
            will be removed from the collection right away
          </span>{' '}
          instead of waiting for the normal schedule.
        </Trans>
      </p>
      <p className="mt-3">
        <Trans>
          Excluded items, items that are playing and items added today are
          skipped.
        </Trans>
      </p>
    </ConfirmActionButton>
  )
}

export default TriggerCollectionActionsButton
