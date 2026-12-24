import { useEffect, useEffectEvent, useRef } from 'react'
import { useTaskStatusContext } from '../contexts/taskstatus-context'

/**
 * Calls `onFinished` when a collection handler run ends while the page is
 * open. A run removes members and changes a collection's counts, and nothing
 * else tells a page that keeps its own copy of them.
 */
const useCollectionHandlerFinished = (onFinished: () => void) => {
  const { collectionHandlerRunning } = useTaskStatusContext()
  const wasRunningRef = useRef(collectionHandlerRunning)
  const finished = useEffectEvent(onFinished)

  useEffect(() => {
    if (wasRunningRef.current && !collectionHandlerRunning) {
      finished()
    }
    wasRunningRef.current = collectionHandlerRunning
  }, [collectionHandlerRunning])
}

export default useCollectionHandlerFinished
