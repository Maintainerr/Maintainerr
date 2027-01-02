import { useLingui } from '@lingui/react/macro'
import {
  MaintainerrEvent,
  MediaServerFeature,
  supportsFeature,
  type MediaItem,
} from '@maintainerr/contracts'
import { useCallback, useRef, useState } from 'react'
import { useOutletContext, useParams } from 'react-router-dom'
import type { ICollectionMedia } from '../components/Collection'
import TriggerSelectedRuleActionButton from '../components/Collection/CollectionDetail/TriggerSelectedRuleActionButton'
import { invalidateMaintainerrStatusDetails } from '../components/Common/MediaCard/maintainerrStatus'
import MediaSelectionActions from '../components/Common/MediaSelectionActions'
import {
  getCollectionMediaSortConfig,
  MediaLibrarySortControl,
  reportMissingTracearrHistory,
  useMediaLibrarySort,
} from '../components/Common/MediaLibrarySortControl'
import PageControlRow from '../components/Common/PageControlRow'
import OverviewContent from '../components/Overview/Content'
import { useEvent } from '../contexts/events-context'
import useInfinitePaginatedList from '../hooks/useInfinitePaginatedList'
import useMediaSelection from '../hooks/useMediaSelection'
import { useMediaServerType } from '../hooks/useMediaServerType'
import { useTracearrConfigured } from '../hooks/useTracearrConfigured'
import { reportBulkOutcome, type BulkOutcome } from '../utils/bulkOutcome'
import type { CollectionDetailOutletContext } from './CollectionDetailPage'
import GetApiHandler from '../utils/ApiHandler'

export const mapCollectionMediaItemsToMediaData = (
  items: ICollectionMedia[],
) => {
  return items.map((item) => {
    if (!item.mediaData) {
      return {} as MediaItem
    }

    return {
      ...item.mediaData,
      maintainerrIsManual: item.isManual ?? false,
    }
  })
}

const CollectionMediaPage = () => {
  const { t } = useLingui()
  const { collection } = useOutletContext<CollectionDetailOutletContext>()
  const { id } = useParams<{ id: string }>()
  const [media, setMedia] = useState<ICollectionMedia[]>([])
  const { mediaServerType } = useMediaServerType()
  const {
    selectionMode,
    selectedIds,
    toggleSelection,
    toggleSelectionMode,
    applyBulkOutcome,
    resetSelection,
  } = useMediaSelection()
  const fetchAmount = 30
  const mediaRef = useRef<ICollectionMedia[]>([])
  const libraryType = collection.type === 'movie' ? 'movie' : 'show'
  const sortConfig = getCollectionMediaSortConfig(
    libraryType,
    collection.deleteAfterDays != null,
    supportsFeature(mediaServerType, MediaServerFeature.LIBRARY_STUDIO_SORT),
    true,
    true,
  )
  const hasTracearr = useTracearrConfigured()
  const { sortValue, sortParams, onSortChange } =
    useMediaLibrarySort(sortConfig)

  const appendMediaPage = useCallback((items: ICollectionMedia[]) => {
    const nextMedia = [...mediaRef.current, ...items]
    mediaRef.current = nextMedia
    setMedia(nextMedia)
  }, [])

  const updateMedia = useCallback(
    (updater: (currentMedia: ICollectionMedia[]) => ICollectionMedia[]) => {
      const nextMedia = updater(mediaRef.current)
      mediaRef.current = nextMedia
      setMedia(nextMedia)
    },
    [],
  )

  const resetMedia = useCallback(() => {
    mediaRef.current = []
    setMedia([])
  }, [])

  const mapCollectionMediaItems = useCallback(
    (items: ICollectionMedia[]) => mapCollectionMediaItemsToMediaData(items),
    [],
  )

  const fetchCollectionMediaPage = useCallback(
    async (page: number, requestSortParams: typeof sortParams) => {
      const query = new URLSearchParams({
        size: `${fetchAmount}`,
        ...(requestSortParams ?? {}),
      })

      return await GetApiHandler<{
        totalSize: number
        items: ICollectionMedia[]
      }>(`/collections/media/${id}/content/${page}?${query.toString()}`)
    },
    [fetchAmount, id],
  )

  const fetchPage = useCallback(
    async (page: number) => {
      return await fetchCollectionMediaPage(page, sortParams)
    },
    [fetchCollectionMediaPage, sortParams],
  )

  const {
    data,
    hasMoreData,
    isLoading,
    isLoadingExtra,
    refresh,
    resetAndLoad,
    updateData,
  } = useInfinitePaginatedList<ICollectionMedia, MediaItem>({
    fetchAmount,
    fetchPage,
    mapPageItems: mapCollectionMediaItems,
    onAppendPageItems: appendMediaPage,
    onReset: resetMedia,
    onPageError: (error) => {
      if (reportMissingTracearrHistory(sortParams?.sort, error)) {
        handleSortChange(sortConfig.defaultValue)
      }
    },
  })

  // A run can take items off this list, also along with those of another
  // collection. When all of them are still members, the picks, the scroll
  // position and open dialogs have to stay.
  useEvent(MaintainerrEvent.CollectionHandler_Finished, async () => {
    // A page still under way can have been answered before the run took items.
    const isPageUnderWay = isLoading || isLoadingExtra
    try {
      const members = await GetApiHandler<ICollectionMedia[]>(
        `/collections/media?collectionId=${id}`,
      )
      const memberIds = new Set(members.map((item) => item.mediaServerId))
      if (
        isPageUnderWay ||
        mediaRef.current.some((item) => !memberIds.has(item.mediaServerId))
      ) {
        await refresh()
        resetSelection()
      }
    } catch {
      // The list stays as it is.
    }
  })

  const handleSortChange = (nextSortValue: string) => {
    const nextSortState = onSortChange(nextSortValue)
    if (!nextSortState) {
      return
    }

    // A selection made against the previous item set must never survive into
    // the next one - same contract as the Overview sync.
    resetSelection()
    resetAndLoad({
      fetchPage: (page) =>
        fetchCollectionMediaPage(page, nextSortState.sortParams),
    })
  }

  const removeMediaItem = (mediaServerId: string) => {
    updateData((currentData) =>
      currentData.filter((item) => item.id !== mediaServerId),
    )
    updateMedia((currentMedia) =>
      currentMedia.filter((item) => item.mediaServerId !== mediaServerId),
    )
  }

  const handleBulkOutcome = (outcome: BulkOutcome) => {
    const { action, collectionId, succeededIds, failedIds } = outcome
    applyBulkOutcome(new Set(failedIds))

    for (const mediaServerId of succeededIds) {
      invalidateMaintainerrStatusDetails(mediaServerId)
    }

    // Removing, excluding and the rule action drop membership, but only from the
    // collection they were aimed at: an undefined id means every collection, so it reaches
    // this one too. Aimed elsewhere, this grid is unchanged.
    const leavesThisCollection =
      (action === 'exclusion-add' ||
        action === 'collection-remove' ||
        action === 'rule-action') &&
      (collectionId === undefined || collectionId === collection.id)

    if (leavesThisCollection) {
      for (const mediaServerId of succeededIds) {
        removeMediaItem(mediaServerId)
      }
    }

    reportBulkOutcome(outcome)
  }

  const showRefreshing = isLoading && data.length > 0

  return (
    <div className="w-full">
      <PageControlRow
        sticky
        actionsClassName="justify-center sm:justify-start"
        actions={
          <>
            <MediaSelectionActions
              selectionMode={selectionMode}
              onToggleSelectionMode={toggleSelectionMode}
              selectedIds={selectedIds}
              items={data}
              libraryId={collection.libraryId}
              defaultCollectionId={collection.id}
              onSubmitted={handleBulkOutcome}
            />
            <TriggerSelectedRuleActionButton
              collection={collection}
              selectedIds={selectedIds}
              onSubmitted={handleBulkOutcome}
            />
          </>
        }
        controls={
          <MediaLibrarySortControl
            ariaLabel={t`Sort collection items`}
            options={sortConfig.options}
            value={sortValue}
            hasTracearr={hasTracearr}
            onSortChange={handleSortChange}
            isLoading={showRefreshing}
          />
        }
      />

      <OverviewContent
        dataFinished={true}
        fetchData={() => {}}
        loading={isLoading}
        data={data}
        collection={collection}
        collectionPage={true}
        extrasLoading={isLoadingExtra && !isLoading && hasMoreData}
        selectionMode={selectionMode}
        selectedMediaIds={selectedIds}
        onToggleSelection={toggleSelection}
        onRemove={removeMediaItem}
        onItemPostponed={(id: string, addDate: string) => {
          // Patch the local addDate so the "days left" badge reflects the new
          // deletion date immediately, without refetching the page.
          updateMedia((currentMedia) =>
            currentMedia.map((item) =>
              item.mediaServerId === id
                ? { ...item, addDate: new Date(addDate) }
                : item,
            ),
          )
        }}
        collectionInfo={media}
      />
    </div>
  )
}

export default CollectionMediaPage
