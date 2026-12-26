import { t } from '@lingui/core/macro'
import { AxiosError } from 'axios'
import { toast } from 'react-toastify'
import { PostApiHandler } from './ApiHandler'

/** Starts the scheduled run now, for all collections or for one of them. */
export const handleCollections = async (collectionId?: number) => {
  try {
    await PostApiHandler(
      collectionId === undefined
        ? '/collections/handle'
        : `/collections/${collectionId}/handle`,
      {},
    )
    toast.success(t`Initiated collection handling in the background.`)
  } catch (error) {
    toast.error(
      error instanceof AxiosError && error.response?.status === 409
        ? t`Collection handling is already running.`
        : t`Failed to initiate collection handling.`,
    )
  }
}
