import { debounce } from 'lodash-es'
import { useCallback, useEffect, useRef, useState } from 'react'
import {
  DEFAULT_INFINITE_SCROLL_THRESHOLD,
  waitAfterFailedPage,
} from '../utils/uiBehavior'

interface PaginatedResponse<TPageItem> {
  totalSize: number
  items: TPageItem[]
}

type PaginatedPageFetcher<TPageItem> = (
  page: number,
) => Promise<PaginatedResponse<TPageItem>>

interface UseInfinitePaginatedListOptions<TPageItem, TItem> {
  fetchAmount: number
  fetchPage: PaginatedPageFetcher<TPageItem>
  mapPageItems: (items: TPageItem[]) => TItem[]
  onAppendPageItems?: (items: TPageItem[]) => void
  onReset?: () => void
  /** Not for a page that a reset has made obsolete. */
  onPageError?: (error: unknown) => void
  scrollThreshold?: number
}

interface ResetAndLoadOptions<TPageItem> {
  fetchPage?: PaginatedPageFetcher<TPageItem>
}

const defaultTotalSize = 999
const useInfinitePaginatedList = <TPageItem, TItem>({
  fetchAmount,
  fetchPage,
  mapPageItems,
  onAppendPageItems,
  onReset,
  onPageError,
  scrollThreshold = DEFAULT_INFINITE_SCROLL_THRESHOLD,
}: UseInfinitePaginatedListOptions<TPageItem, TItem>) => {
  const [data, setData] = useState<TItem[]>([])
  const dataRef = useRef<TItem[]>([])
  const fetchPageRef = useRef(fetchPage)
  const mapPageItemsRef = useRef(mapPageItems)
  const onAppendPageItemsRef = useRef(onAppendPageItems)
  const onResetRef = useRef(onReset)
  const onPageErrorRef = useRef(onPageError)
  const fetchAmountRef = useRef(fetchAmount)
  const scrollThresholdRef = useRef(scrollThreshold)
  const pageDataRef = useRef<number>(0)
  const totalSizeRef = useRef<number>(defaultTotalSize)
  const [totalSize, setTotalSize] = useState<number>(defaultTotalSize)
  const loadingRef = useRef<boolean>(true)
  const loadingExtraRef = useRef<boolean>(false)
  const fetchingRef = useRef<boolean>(false)
  const requestGenerationRef = useRef<number>(0)
  const [isLoading, setIsLoading] = useState(true)
  const [isLoadingExtra, setIsLoadingExtra] = useState(false)

  const setLoading = useCallback((value: boolean) => {
    loadingRef.current = value
    setIsLoading(value)
  }, [])

  const setLoadingExtra = useCallback((value: boolean) => {
    loadingExtraRef.current = value
    setIsLoadingExtra(value)
  }, [])

  const invalidateRequests = useCallback(() => {
    requestGenerationRef.current += 1
    fetchingRef.current = false
  }, [])

  const updateData = useCallback(
    (updater: (currentData: TItem[]) => TItem[]) => {
      const nextData = updater(dataRef.current)
      dataRef.current = nextData
      setData(nextData)
    },
    [],
  )

  useEffect(() => {
    fetchPageRef.current = fetchPage
    mapPageItemsRef.current = mapPageItems
    onAppendPageItemsRef.current = onAppendPageItems
    onResetRef.current = onReset
    onPageErrorRef.current = onPageError
    fetchAmountRef.current = fetchAmount
    scrollThresholdRef.current = scrollThreshold
  }, [
    fetchAmount,
    fetchPage,
    mapPageItems,
    onAppendPageItems,
    onReset,
    onPageError,
    scrollThreshold,
  ])

  const canLoadMoreData = useCallback(() => {
    return fetchAmountRef.current * pageDataRef.current < totalSizeRef.current
  }, [])

  const isNearBottom = useCallback(() => {
    return (
      window.innerHeight + document.documentElement.scrollTop >=
      document.documentElement.scrollHeight * scrollThresholdRef.current
    )
  }, [])

  const loadNextPage = useCallback(
    async (options?: ResetAndLoadOptions<TPageItem>) => {
      if (fetchingRef.current) {
        return
      }

      if (!loadingRef.current && !canLoadMoreData()) {
        return
      }

      const requestGeneration = requestGenerationRef.current
      const nextPage = pageDataRef.current + 1

      fetchingRef.current = true
      if (!loadingRef.current) {
        setLoadingExtra(true)
      }

      try {
        const response = await (options?.fetchPage ?? fetchPageRef.current)(
          nextPage,
        )

        if (requestGeneration !== requestGenerationRef.current) {
          return
        }

        pageDataRef.current = nextPage
        totalSizeRef.current = response.totalSize
        setTotalSize(response.totalSize)
        onAppendPageItemsRef.current?.(response.items)

        const nextData = [
          ...dataRef.current,
          ...mapPageItemsRef.current(response.items),
        ]
        dataRef.current = nextData
        setData(nextData)
      } catch (error) {
        if (requestGeneration === requestGenerationRef.current) {
          onPageErrorRef.current?.(error)
        }
        await waitAfterFailedPage()
      } finally {
        if (requestGeneration === requestGenerationRef.current) {
          fetchingRef.current = false
          setLoading(false)
          setLoadingExtra(false)
        }
      }
    },
    [canLoadMoreData, setLoading, setLoadingExtra],
  )

  const loadNextPageIfNeeded = useCallback(() => {
    if (
      isNearBottom() &&
      !loadingRef.current &&
      !loadingExtraRef.current &&
      canLoadMoreData()
    ) {
      void loadNextPage()
    }
  }, [canLoadMoreData, isNearBottom, loadNextPage])

  const reset = useCallback(() => {
    invalidateRequests()
    dataRef.current = []
    pageDataRef.current = 0
    totalSizeRef.current = defaultTotalSize
    setData([])
    setTotalSize(defaultTotalSize)
    setLoading(true)
    setLoadingExtra(false)
    onResetRef.current?.()
  }, [invalidateRequests, setLoading, setLoadingExtra])

  const resetAndLoad = useCallback(
    (options?: ResetAndLoadOptions<TPageItem>) => {
      reset()
      void loadNextPage(options)
    },
    [loadNextPage, reset],
  )

  /**
   * Starts over with a new first page. Until it is there, and when it cannot be
   * read, the list stays as it is.
   */
  const refresh = useCallback(
    async (onlyIfResized = false) => {
      const requestGeneration = requestGenerationRef.current
      const firstPage = await fetchPageRef.current(1)
      const resized = firstPage.totalSize !== totalSizeRef.current

      if (
        requestGeneration === requestGenerationRef.current &&
        (resized || !onlyIfResized)
      ) {
        resetAndLoad({ fetchPage: async () => firstPage })
      }
    },
    [resetAndLoad],
  )

  useEffect(() => {
    void loadNextPage()

    return () => {
      invalidateRequests()
      dataRef.current = []
      pageDataRef.current = 0
      totalSizeRef.current = defaultTotalSize
    }
  }, [invalidateRequests, loadNextPage])

  useEffect(() => {
    const debouncedScroll = debounce(loadNextPageIfNeeded, 200)
    window.addEventListener('scroll', debouncedScroll)
    window.addEventListener('resize', debouncedScroll)

    return () => {
      window.removeEventListener('scroll', debouncedScroll)
      window.removeEventListener('resize', debouncedScroll)
      debouncedScroll.cancel()
    }
  }, [loadNextPageIfNeeded])

  // After each page is appended, re-check whether the viewport is already
  // filled. If the initial page isn't tall enough to produce a scrollbar, no
  // scroll event will ever fire, so without this the list would be stuck.
  useEffect(() => {
    if (isLoading || isLoadingExtra) return
    if (dataRef.current.length >= totalSizeRef.current) return
    loadNextPageIfNeeded()
  }, [data, isLoading, isLoadingExtra, loadNextPageIfNeeded])

  return {
    data,
    hasMoreData: data.length < totalSize,
    isLoading,
    isLoadingExtra,
    refresh,
    resetAndLoad,
    updateData,
  }
}

export default useInfinitePaginatedList
