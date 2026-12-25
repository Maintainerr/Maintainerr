import type {
  CollectionPosterDeleteResponse,
  CollectionPosterUploadResponse,
} from '@maintainerr/contracts'
import { QueryClient, useQuery, UseQueryOptions } from '@tanstack/react-query'
import type { ICollection, ICollectionMedia } from '../components/Collection'
import GetApiHandler, {
  API_BASE_PATH,
  DeleteApiHandler,
  PostApiHandler,
} from '../utils/ApiHandler'

type UseCollectionsQueryKey = ['collections', string]
type UseCollectionQueryKey = ['collections', 'detail', string]

type UseCollectionsOptions = Omit<
  UseQueryOptions<ICollection[], Error, ICollection[], UseCollectionsQueryKey>,
  'queryKey' | 'queryFn'
>

type UseCollectionOptions = Omit<
  UseQueryOptions<ICollection, Error, ICollection, UseCollectionQueryKey>,
  'queryKey' | 'queryFn'
>

/** Not what only an automatic group's rule put into a shared collection. */
export const isHandledByCollection = (media: ICollectionMedia) =>
  media.manualMembershipSource !== 'automatic' || media.includedByRule === true

export const fetchCollections = async (libraryId?: string) => {
  return await GetApiHandler<ICollection[]>(
    libraryId ? `/collections?libraryId=${libraryId}` : '/collections',
  )
}

export const useCollections = (
  libraryId?: string,
  options?: UseCollectionsOptions,
) => {
  const normalizedLibraryId = libraryId ?? 'all'

  return useQuery<ICollection[], Error, ICollection[], UseCollectionsQueryKey>({
    queryKey: ['collections', normalizedLibraryId],
    queryFn: async () => {
      return await fetchCollections(
        normalizedLibraryId === 'all' ? undefined : normalizedLibraryId,
      )
    },
    staleTime: 0,
    retry: 1,
    ...options,
  })
}

export const fetchCollection = async (collectionId: string | number) => {
  return await GetApiHandler<ICollection>(
    `/collections/collection/${collectionId}`,
  )
}

export const triggerCollectionItemAction = async (
  collectionId: number,
  mediaId: string | number,
) => {
  return await PostApiHandler('/collections/media/handle', {
    collectionId,
    mediaId: String(mediaId),
  })
}

// Runs the collection's action on its due members in the background, as the
// scheduled run does.
export const handleCollection = async (collectionId: number) => {
  return await PostApiHandler(`/collections/${collectionId}/handle`, {})
}

// Runs the collection's action on its members in the background, ignoring the
// countdown.
export const triggerCollectionActions = async (collectionId: number) => {
  return await PostApiHandler(`/collections/${collectionId}/trigger`, {})
}

export interface PostponeCollectionItemResponse {
  collectionId: number
  mediaServerId: string
  addDate: string
  deleteAfterDays: number | null
  deletionDate: string | null
}

export const postponeCollectionItem = async (
  collectionId: number,
  mediaId: string | number,
  days: number,
) => {
  return await PostApiHandler<PostponeCollectionItemResponse>(
    '/collections/media/postpone',
    {
      collectionId,
      mediaId: String(mediaId),
      days,
    },
  )
}

// Refresh every view whose data depends on collection membership or deletion
// timing after an item-level action (handle, postpone, ...).
export const invalidateCollectionQueries = async (queryClient: QueryClient) => {
  // Invalidation prefix-matches from the start of a key, so these two cover
  // every collection-derived query: ['collections', 'overlay-data'] (what the
  // calendar renders) sits under the first, and the calendar's own
  // ['calendar', 'details', ...] under the second.
  await Promise.all([
    queryClient.invalidateQueries({ queryKey: ['collections'] }),
    queryClient.invalidateQueries({ queryKey: ['calendar'] }),
  ])
}

// ── Custom collection poster ───────────────────────────────────────────────

export const buildCollectionPosterUrl = (
  collectionId: number,
  cacheBust?: number,
) => {
  const base = `${API_BASE_PATH}/api/collections/${collectionId}/poster`
  return cacheBust !== undefined ? `${base}?v=${cacheBust}` : base
}

export const uploadCollectionPoster = async (
  collectionId: number,
  file: File,
) => {
  const formData = new FormData()
  formData.append('poster', file)
  return await PostApiHandler<CollectionPosterUploadResponse>(
    `/collections/${collectionId}/poster`,
    formData,
  )
}

export const deleteCollectionPoster = async (collectionId: number) => {
  return await DeleteApiHandler<CollectionPosterDeleteResponse>(
    `/collections/${collectionId}/poster`,
  )
}

export const useCollection = (
  collectionId?: string | number,
  options?: UseCollectionOptions,
) => {
  const normalizedCollectionId =
    collectionId != null ? String(collectionId) : ''
  const queryEnabled =
    normalizedCollectionId.length > 0 && (options?.enabled ?? true)

  return useQuery<ICollection, Error, ICollection, UseCollectionQueryKey>({
    queryKey: ['collections', 'detail', normalizedCollectionId],
    queryFn: async () => {
      if (!normalizedCollectionId) {
        throw new Error('Collection ID is required to fetch collection data.')
      }

      return await fetchCollection(normalizedCollectionId)
    },
    staleTime: 0,
    retry: 1,
    ...options,
    enabled: queryEnabled,
  })
}
