import { t as globalT } from '@lingui/core/macro'
import { useLingui } from '@lingui/react/macro'
import type {
  MediaItem,
  MediaLibrary,
  MediaLibrarySortParams,
} from '@maintainerr/contracts'
import {
  isTracearrSort,
  MediaServerFeature,
  supportsFeature,
} from '@maintainerr/contracts'
import { isAxiosError } from 'axios'
import {
  useCallback,
  use,
  useEffect,
  useEffectEvent,
  useMemo,
  useRef,
  useState,
} from 'react'
import { toast } from 'react-toastify'
import { useSettings } from '../../api/settings'
import SearchContext from '../../contexts/search-context'
import useLibrarySelection from '../../hooks/useLibrarySelection'
import useMediaSelection from '../../hooks/useMediaSelection'
import { useMediaServerType } from '../../hooks/useMediaServerType'
import { useRequestGeneration } from '../../hooks/useRequestGeneration'
import { reportBulkOutcome } from '../../utils/bulkOutcome'
import GetApiHandler from '../../utils/ApiHandler'
import { waitAfterFailedPage } from '../../utils/uiBehavior'
import LibrarySwitcher from '../Common/LibrarySwitcher'
import LoadingSpinner from '../Common/LoadingSpinner'
import MediaSelectionActions from '../Common/MediaSelectionActions'
import type { MediaActionOutcome } from '../Common/MediaActionModal'
import PageControlRow from '../Common/PageControlRow'
import {
  getMediaLibrarySortConfig,
  MediaLibrarySortControl,
  sortMediaItems,
  useMediaLibrarySort,
} from '../Common/MediaLibrarySortControl'
import { invalidateMaintainerrStatusDetails } from '../Common/MediaCard/maintainerrStatus'
import OverviewContent from './Content'

interface OverviewBootstrapResult {
  libraries: MediaLibrary[]
  selectedLibraryId?: string
  content: {
    totalSize: number
    items: MediaItem[]
  }
}

// What LibrarySwitcher's "All" option selects, and the API reads as every
// library.
const allLibrariesId = 'all'

const isLibraryAvailable = (
  libraries: MediaLibrary[] | undefined,
  libraryId: string,
) =>
  libraryId === allLibrariesId
    ? (libraries?.length ?? 0) > 1
    : !!libraries?.some((library) => library.id === libraryId)

export const buildLibraryContentQuery = ({
  page,
  limit,
  libraryType,
  sortParams,
}: {
  page: number
  limit: number
  libraryType?: MediaLibrary['type']
  sortParams?: MediaLibrarySortParams
}) => {
  return new URLSearchParams({
    page: `${page}`,
    limit: `${limit}`,
    ...(libraryType ? { type: libraryType } : {}),
    ...(sortParams ?? {}),
  })
}

const Overview = () => {
  const { t } = useLingui()
  const loadingRef = useRef<boolean>(false)
  const loadingExtraRef = useRef<boolean>(false)
  const [isLoading, setIsLoading] = useState(false)
  const [isLoadingExtra, setIsLoadingExtra] = useState(false)

  const [data, setData] = useState<MediaItem[]>([])
  const dataRef = useRef<MediaItem[]>([])
  const [statusChangedIds, setStatusChangedIds] = useState<Set<string>>(
    () => new Set(),
  )
  const {
    selectionMode,
    selectedIds: selectedMediaIds,
    toggleSelection,
    toggleSelectionMode,
    clearSelection,
    resetSelection,
    applyBulkOutcome,
  } = useMediaSelection()

  const [totalSize, setTotalSize] = useState<number>(999)
  const totalSizeRef = useRef<number>(999)
  const [libraries, setLibraries] = useState<MediaLibrary[] | undefined>()
  const [librariesLoading, setLibrariesLoading] = useState<boolean>(false)
  const [librariesError, setLibrariesError] = useState<boolean>(false)

  const {
    selectedLibrary,
    selectedLibraryRef,
    applySelectedLibrary,
    shouldSkipLibrarySwitch,
  } = useLibrarySelection()
  const [searchUsed, setSearchUsed] = useState<boolean>(false)
  const lastAutoSyncKeyRef = useRef<string | undefined>(undefined)
  const bootstrapRequestedRef = useRef<boolean>(false)

  const pageDataRef = useRef<number>(0)
  const fetchingRef = useRef<boolean>(false)
  const { invalidate, guardedFetch } = useRequestGeneration()
  const SearchCtx = use(SearchContext)
  const { mediaServerType } = useMediaServerType()

  const defaultLibraryId = libraries?.[0]?.id
  const effectiveSelectedLibraryId =
    selectedLibrary && isLibraryAvailable(libraries, selectedLibrary)
      ? selectedLibrary
      : defaultLibraryId
  const currentLibraryType = libraries?.find(
    (library) => library.id === effectiveSelectedLibraryId,
  )?.type
  const supportsStudioSort = supportsFeature(
    mediaServerType,
    MediaServerFeature.LIBRARY_STUDIO_SORT,
  )
  const { data: settings } = useSettings()
  // Not before a library is known, which the start page finds and cannot sort.
  const canSortByTracearr =
    !!effectiveSelectedLibraryId &&
    !!settings?.tracearr_url &&
    !!settings.tracearr_api_key
  const sortConfig = useMemo(
    () =>
      getMediaLibrarySortConfig(
        currentLibraryType,
        supportsStudioSort,
        canSortByTracearr,
      ),
    [currentLibraryType, supportsStudioSort, canSortByTracearr],
  )
  const { sortValue, sortParams, onSortChange, resetSort } =
    useMediaLibrarySort(sortConfig)

  const fetchAmount = 30

  const setLoading = (val: boolean) => {
    loadingRef.current = val
    setIsLoading(val)
  }

  const setLoadingExtra = (val: boolean) => {
    loadingExtraRef.current = val
    setIsLoadingExtra(val)
  }

  const setFetching = (val: boolean) => {
    fetchingRef.current = val
  }

  const invalidateFetches = useCallback(() => {
    invalidate()
    setFetching(false)
  }, [invalidate])

  const fetchBootstrapData = useCallback(
    async (requestSortParams = sortParams) => {
      invalidateFetches()
      bootstrapRequestedRef.current = true
      setFetching(true)
      setLoading(true)
      setLoadingExtra(false)
      setLibrariesLoading(true)
      setLibrariesError(false)

      try {
        const query = new URLSearchParams({
          limit: `${fetchAmount}`,
          ...(requestSortParams ?? {}),
        })

        const result = await guardedFetch<OverviewBootstrapResult>(() =>
          GetApiHandler(`/media-server/overview/bootstrap?${query.toString()}`),
        )

        if (result.status === 'success') {
          const nextLibraries = result.data.libraries ?? []
          const nextLibraryId = result.data.selectedLibraryId
          const nextContent = {
            totalSize: result.data.content.totalSize,
            items: result.data.content.items ?? [],
          }

          setLibraries(nextLibraries)
          setLibrariesError(false)
          applySelectedLibrary(nextLibraryId)
          lastAutoSyncKeyRef.current = nextLibraryId
            ? `library:${nextLibraryId}`
            : undefined
          pageDataRef.current = nextLibraryId ? 1 : 0
          setTotalSize(nextContent.totalSize)
          totalSizeRef.current = nextContent.totalSize
          dataRef.current = nextContent.items
          setData(nextContent.items)
          resetSelection()
        } else {
          // The flags below belong to the request that replaced this one.
          return
        }
      } catch {
        setLibrariesError(true)
      } finally {
        setLibrariesLoading(false)
      }

      setLoadingExtra(false)
      setLoading(false)
      setFetching(false)
    },
    [
      applySelectedLibrary,
      fetchAmount,
      guardedFetch,
      invalidateFetches,
      resetSelection,
      sortParams,
    ],
  )

  const fetchData = useCallback(
    async function fetchPage(
      libraryId = selectedLibraryRef.current ?? effectiveSelectedLibraryId,
      requestSortParams = sortParams,
      options?: {
        replaceExisting?: boolean
        preservedPageCount?: number
      },
    ) {
      if (
        fetchingRef.current ||
        !libraryId ||
        SearchCtx.search.text !== '' ||
        (!options?.replaceExisting &&
          !(totalSizeRef.current >= pageDataRef.current * fetchAmount))
      ) {
        return
      }

      setFetching(true)
      if (!loadingRef.current) {
        setLoadingExtra(true)
      }

      try {
        const libraryType = libraries?.find(
          (library) => library.id === libraryId,
        )?.type
        const preservedPageCount = options?.replaceExisting
          ? Math.max(1, options.preservedPageCount ?? 1)
          : undefined
        const query = buildLibraryContentQuery({
          page: options?.replaceExisting ? 1 : pageDataRef.current + 1,
          limit: preservedPageCount
            ? preservedPageCount * fetchAmount
            : fetchAmount,
          libraryType,
          sortParams: requestSortParams,
        })

        const result = await guardedFetch<{
          totalSize: number
          items: MediaItem[]
        }>(() =>
          GetApiHandler(
            `/media-server/library/${libraryId}/content?${query.toString()}`,
          ),
        )

        if (result.status === 'success') {
          const nextItems = result.data.items ?? []
          const mergedItems = options?.replaceExisting
            ? nextItems
            : [...dataRef.current, ...nextItems]

          setTotalSize(result.data.totalSize)
          totalSizeRef.current = result.data.totalSize
          pageDataRef.current = preservedPageCount ?? pageDataRef.current + 1
          dataRef.current = mergedItems
          setData(mergedItems)
          if (options?.replaceExisting) {
            // The outgoing cards stay clickable while the replacement is in
            // flight, so anything selected in that window must not survive
            // into the new item set.
            clearSelection()
          }
          setLoadingExtra(false)
          setLoading(false)
          setFetching(false)
        }
      } catch (error) {
        // 502 is Tracearr without a history. Not asked again, as that can mean
        // reading all of it.
        if (
          isTracearrSort(requestSortParams?.sort) &&
          isAxiosError(error) &&
          error.response?.status === 502
        ) {
          toast.error(
            globalT`Tracearr has no play history to sort by at the moment.`,
          )
          setFetching(false)
          void fetchPage(libraryId, resetSort(), {
            replaceExisting: true,
            preservedPageCount: options?.preservedPageCount,
          })
          return
        }

        const wait = await guardedFetch(waitAfterFailedPage)
        if (wait.status === 'stale') {
          return
        }

        setFetching(false)
        if (options?.replaceExisting) {
          // The grid would add its next page to the outgoing cards instead.
          void fetchPage(libraryId, requestSortParams, options)
          return
        }
        setLoadingExtra(false)
        setLoading(false)
      }
    },
    [
      SearchCtx.search.text,
      clearSelection,
      effectiveSelectedLibraryId,
      guardedFetch,
      libraries,
      resetSort,
      selectedLibraryRef,
      sortParams,
    ],
  )

  const performOverviewSync = useCallback(
    async (libraryId?: string, nextSortParams = sortParams) => {
      invalidateFetches()
      // Every sync replaces the visible item set (search results, a library
      // switch, a sort change, or leaving search), so a selection made against
      // the previous set must never survive into the next one.
      clearSelection()

      if (SearchCtx.search.text !== '') {
        setLoading(true)
        setLoadingExtra(false)
        if (libraryId) {
          applySelectedLibrary(libraryId)
        }

        const searchData = async () => {
          try {
            const result = await guardedFetch<MediaItem[]>(() =>
              GetApiHandler(`/media-server/search/${SearchCtx.search.text}`),
            )

            if (result.status === 'success') {
              setSearchUsed(true)
              setTotalSize(result.data.length)
              pageDataRef.current = result.data.length * 50
              setData(sortMediaItems(result.data, nextSortParams))
              clearSelection()
              setLoading(false)
            }
          } catch {
            setLoading(false)
          }
        }

        await searchData()
        return
      }

      const nextLibraryId =
        libraryId ?? selectedLibraryRef.current ?? effectiveSelectedLibraryId
      const hasExistingData = dataRef.current.length > 0
      const preservedPageCount =
        !searchUsed && hasExistingData ? Math.max(pageDataRef.current, 1) : 1

      setSearchUsed(false)
      pageDataRef.current = 0
      setLoading(true)
      setLoadingExtra(false)

      if (!hasExistingData) {
        setData([])
        dataRef.current = []
        setTotalSize(999)
        totalSizeRef.current = 999
      }

      if (!nextLibraryId) {
        setLoading(false)
        return
      }

      applySelectedLibrary(nextLibraryId)

      await fetchData(nextLibraryId, nextSortParams, {
        replaceExisting: true,
        preservedPageCount,
      })
    },
    [
      SearchCtx.search.text,
      applySelectedLibrary,
      clearSelection,
      fetchData,
      guardedFetch,
      invalidateFetches,
      searchUsed,
      effectiveSelectedLibraryId,
      selectedLibraryRef,
      sortParams,
    ],
  )

  const syncOverviewData = useEffectEvent((libraryId?: string) => {
    void performOverviewSync(libraryId)
  })

  const onSwitchLibrary = useCallback(
    (libraryId: string) => {
      if (SearchCtx.search.text === '' && shouldSkipLibrarySwitch(libraryId)) {
        return
      }

      void performOverviewSync(libraryId)
    },
    [SearchCtx.search.text, performOverviewSync, shouldSkipLibrarySwitch],
  )

  const handleSortChange = (nextSortValue: string) => {
    const nextSortState = onSortChange(nextSortValue)
    if (!nextSortState) {
      return
    }

    if (!effectiveSelectedLibraryId) {
      void fetchBootstrapData(nextSortState.sortParams)
      return
    }

    void performOverviewSync(
      effectiveSelectedLibraryId,
      nextSortState.sortParams,
    )
  }

  const handleBulkOutcome = (outcome: MediaActionOutcome) => {
    const { action, collectionId, collectionTitle } = outcome
    const succeededIds = new Set(outcome.succeededIds)
    applyBulkOutcome(new Set(outcome.failedIds))

    if (succeededIds.size > 0) {
      // The server cascades an excluded show to its seasons and episodes, so
      // visible child cards (mixed search results) must be reconciled along
      // with the exact submitted ids.
      const isCovered = (item: MediaItem) =>
        succeededIds.has(item.id) ||
        (item.parentId !== undefined && succeededIds.has(item.parentId)) ||
        (item.grandparentId !== undefined &&
          succeededIds.has(item.grandparentId))

      const isCollectionAction = action.startsWith('collection-')
      // Excluding everywhere also drops the items from every collection.
      const clearsEveryCollection =
        collectionId === undefined &&
        (action === 'collection-remove' || action === 'exclusion-add')
      const nextCollections = (current: string[]) => {
        if (clearsEveryCollection) return []
        if (!collectionTitle) return current
        return action === 'collection-add'
          ? [...new Set([...current, collectionTitle])].sort((left, right) =>
              left.localeCompare(right),
            )
          : current.filter((title) => title !== collectionTitle)
      }

      // Only a global exclusion changes the exclusion marker; a scoped one is
      // invisible on a library card.
      const nextExclusionType =
        collectionId === undefined && action === 'exclusion-add'
          ? ('global' as const)
          : action === 'exclusion-remove'
            ? undefined
            : null

      // A collection action moves membership, which the card names in its own
      // badge; only a global exclusion changes the exclusion marker, and it
      // does both.
      const patchCard = (item: MediaItem) => ({
        ...item,
        ...(nextExclusionType !== null
          ? { maintainerrExclusionType: nextExclusionType }
          : {}),
        ...(isCollectionAction || clearsEveryCollection
          ? {
              maintainerrCollections: nextCollections(
                item.maintainerrCollections ?? [],
              ),
            }
          : {}),
      })

      if (nextExclusionType !== null || isCollectionAction) {
        const nextItems = dataRef.current.map((item) =>
          isCovered(item) ? patchCard(item) : item,
        )
        dataRef.current = nextItems
        setData(nextItems)
      }

      const invalidated = new Set(succeededIds)
      for (const item of dataRef.current) {
        if (isCovered(item)) {
          invalidated.add(item.id)
        }
      }
      for (const mediaId of invalidated) {
        invalidateMaintainerrStatusDetails(mediaId)
      }
      // Merged, not replaced: a second bulk action must not stop the first
      // one's cards from loading their status.
      setStatusChangedIds((current) => new Set([...current, ...invalidated]))
    }

    reportBulkOutcome(outcome)
  }

  useEffect(() => {
    return () => {
      invalidateFetches()
      dataRef.current = []
      totalSizeRef.current = 999
      pageDataRef.current = 0
      bootstrapRequestedRef.current = false
      selectedLibraryRef.current = undefined
      setFetching(false)
    }
  }, [invalidateFetches, selectedLibraryRef])

  useEffect(() => {
    if (SearchCtx.search.text === '' && !effectiveSelectedLibraryId) {
      if (!bootstrapRequestedRef.current) {
        void fetchBootstrapData()
      }

      return
    }

    const nextLibraryId = effectiveSelectedLibraryId
    const nextSyncKey =
      SearchCtx.search.text !== ''
        ? `search:${SearchCtx.search.text}`
        : nextLibraryId
          ? `library:${nextLibraryId}`
          : undefined

    if (!nextSyncKey || lastAutoSyncKeyRef.current === nextSyncKey) {
      return
    }

    lastAutoSyncKeyRef.current = nextSyncKey
    void syncOverviewData(nextLibraryId)
  }, [SearchCtx.search.text, effectiveSelectedLibraryId, fetchBootstrapData])

  useEffect(() => {
    if (!selectedLibraryRef.current) {
      return
    }

    if (isLibraryAvailable(libraries, selectedLibraryRef.current)) {
      return
    }

    lastAutoSyncKeyRef.current = undefined
    bootstrapRequestedRef.current = false
    applySelectedLibrary(undefined)
  }, [applySelectedLibrary, libraries, selectedLibraryRef])

  useEffect(() => {
    dataRef.current = data
  }, [data])

  useEffect(() => {
    totalSizeRef.current = totalSize
  }, [totalSize])

  const hasData = data.length > 0
  const resolvedLibraryId = effectiveSelectedLibraryId
  const canRequestLibraryContent = Boolean(resolvedLibraryId)
  const hasMoreData = data.length < totalSize
  const showRefreshing = isLoading && hasData
  const showBootstrapLoading =
    !searchUsed &&
    !hasData &&
    (librariesLoading ||
      isLoading ||
      (!selectedLibrary &&
        libraries === undefined &&
        (!librariesError || Boolean(defaultLibraryId))))

  return (
    <>
      <title>{t`Overview - Maintainerr`}</title>
      <div className="w-full px-4">
        <PageControlRow
          sticky
          actionsClassName="justify-center sm:justify-start"
          controlsLayout="pair"
          actions={
            <MediaSelectionActions
              selectionMode={selectionMode}
              onToggleSelectionMode={toggleSelectionMode}
              selectedIds={selectedMediaIds}
              items={data}
              // A search and "All" span every library, so none of them can
              // scope the collection picker.
              libraryId={
                searchUsed || effectiveSelectedLibraryId === allLibrariesId
                  ? undefined
                  : effectiveSelectedLibraryId
              }
              onSubmitted={handleBulkOutcome}
            />
          }
          controls={
            !searchUsed ? (
              <>
                <LibrarySwitcher
                  shouldShowAllOption={isLibraryAvailable(
                    libraries,
                    allLibrariesId,
                  )}
                  containerClassName="mb-0"
                  onLibraryChange={onSwitchLibrary}
                  selectedLibraryId={effectiveSelectedLibraryId}
                  formClassName="max-w-none"
                  libraries={libraries}
                  librariesLoading={librariesLoading}
                  librariesError={!!librariesError}
                />
                <MediaLibrarySortControl
                  ariaLabel={t`Sort overview items`}
                  options={sortConfig.options}
                  value={sortValue}
                  onSortChange={handleSortChange}
                  isLoading={showRefreshing}
                />
              </>
            ) : undefined
          }
        />
        {showBootstrapLoading ? (
          <div className="min-h-80">
            <LoadingSpinner />
          </div>
        ) : selectedLibrary ? (
          <OverviewContent
            dataFinished={!canRequestLibraryContent || !hasMoreData}
            fetchData={fetchData}
            loading={isLoading}
            extrasLoading={isLoadingExtra && !isLoading && hasMoreData}
            data={data}
            statusChangedMediaIds={statusChangedIds}
            selectionMode={selectionMode}
            selectedMediaIds={selectedMediaIds}
            onToggleSelection={toggleSelection}
          />
        ) : (
          <OverviewContent
            dataFinished={true}
            fetchData={fetchData}
            loading={isLoading}
            extrasLoading={false}
            data={data}
            statusChangedMediaIds={statusChangedIds}
            selectionMode={selectionMode}
            selectedMediaIds={selectedMediaIds}
            onToggleSelection={toggleSelection}
          />
        )}
      </div>
    </>
  )
}
export default Overview
