import { PlayIcon } from '@heroicons/react/solid'
import { Trans, useLingui } from '@lingui/react/macro'
import { ServarrAction } from '@maintainerr/contracts'
import { useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { triggerCollectionItemActions } from '../../../../api/bulkMediaAction'
import { invalidateCollectionQueries } from '../../../../api/collections'
import type { BulkOutcome } from '../../../../utils/bulkOutcome'
import Button from '../../../Common/Button'
import { compactOnMobile } from '../../../Common/MediaSelectionActions'
import Modal from '../../../Common/Modal'
import PendingButton from '../../../Common/PendingButton'
import type { ICollection } from '../../index'
import { getActionSummary } from '../TriggerRuleActionButton'

interface TriggerSelectedRuleActionButtonProps {
  collection: ICollection
  selectedIds: ReadonlySet<string>
  onSubmitted: (outcome: BulkOutcome) => void
}

/** Trigger Rule Action, for every item picked on the collection page. */
const TriggerSelectedRuleActionButton = ({
  collection,
  selectedIds,
  onSubmitted,
}: TriggerSelectedRuleActionButtonProps) => {
  const { t } = useLingui()
  const queryClient = useQueryClient()
  const [confirmOpen, setConfirmOpen] = useState(false)
  const [progress, setProgress] = useState<{ done: number; total: number }>()
  const selectedCount = selectedIds.size
  const executing = progress !== undefined

  // A list that changed under the dialog took its picks along. A run under way
  // has its own copy of them, and stays visible until it ends.
  if (confirmOpen && !executing && selectedCount === 0) {
    setConfirmOpen(false)
  }

  const collectionId = collection.id
  if (!collectionId || collection.arrAction === ServarrAction.DO_NOTHING) {
    return null
  }

  const actionSummary = getActionSummary(collection)

  const handleConfirm = async () => {
    if (executing || selectedCount === 0) {
      return
    }

    const mediaIds = [...selectedIds]
    const total = mediaIds.length
    setProgress({ done: 0, total })

    const { results } = await triggerCollectionItemActions(
      collectionId,
      mediaIds,
      (done) => setProgress({ done, total }),
    )
    const failed = results.filter((result) => result.code !== 1)

    await invalidateCollectionQueries(queryClient)

    setProgress(undefined)
    setConfirmOpen(false)
    onSubmitted({
      action: 'rule-action',
      collectionId,
      succeededIds: results
        .filter((result) => result.code === 1)
        .map((result) => result.mediaId),
      failedIds: failed.map((result) => result.mediaId),
      failureReasons: [
        ...new Set(failed.flatMap((result) => result.message ?? [])),
      ],
    })
  }

  return (
    <>
      <Button
        buttonType="primary"
        buttonSize="sm"
        className={`${compactOnMobile} sm:min-w-56`}
        disabled={selectedCount === 0}
        onClick={() => setConfirmOpen(true)}
      >
        <PlayIcon className="h-4 w-4" />
        <span>
          <Trans>Trigger Rule Action</Trans>
          {selectedCount > 0 ? ` (${selectedCount})` : ''}
        </span>
      </Button>

      {confirmOpen ? (
        <Modal
          title={`${t`Trigger Rule Action`} (${progress?.total ?? selectedCount})`}
          onCancel={() => {
            if (!executing) {
              setConfirmOpen(false)
            }
          }}
          backgroundClickable={!executing}
          footerActions={
            <PendingButton
              buttonType="primary"
              className="ml-3"
              disabled={executing}
              isPending={executing}
              idleLabel={t`Trigger now`}
              pendingLabel={
                progress
                  ? `${t`Triggering...`} (${progress.done}/${progress.total})`
                  : t`Triggering...`
              }
              onClick={() => {
                void handleConfirm()
              }}
            />
          }
        >
          <p>
            <Trans>
              This will immediately run the collection action for each selected
              item:
              <span className="font-semibold text-zinc-100">
                {' '}
                {actionSummary}
              </span>
              .
            </Trans>
          </p>
          <p className="mt-3">
            <Trans>
              Each item whose action succeeds will be removed from the
              collection right away instead of waiting for the normal schedule.
            </Trans>
          </p>
        </Modal>
      ) : null}
    </>
  )
}

export default TriggerSelectedRuleActionButton
