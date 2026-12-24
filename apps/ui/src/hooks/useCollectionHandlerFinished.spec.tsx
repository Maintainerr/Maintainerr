import { renderHook } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { useTaskStatusContext } from '../contexts/taskstatus-context'
import useCollectionHandlerFinished from './useCollectionHandlerFinished'

vi.mock('../contexts/taskstatus-context', () => ({
  useTaskStatusContext: vi.fn(),
}))

const setRunning = (running: boolean) =>
  vi.mocked(useTaskStatusContext).mockReturnValue({
    collectionHandlerRunning: running,
  })

describe('useCollectionHandlerFinished', () => {
  const onFinished = vi.fn()

  beforeEach(() => {
    onFinished.mockReset()
  })

  it('calls back once when a run it saw ends', () => {
    setRunning(true)
    const { rerender } = renderHook(() =>
      useCollectionHandlerFinished(onFinished),
    )
    expect(onFinished).not.toHaveBeenCalled()

    setRunning(false)
    rerender()
    rerender()

    expect(onFinished).toHaveBeenCalledTimes(1)
  })

  it('does not call back when no run ended', () => {
    setRunning(false)
    const { rerender } = renderHook(() =>
      useCollectionHandlerFinished(onFinished),
    )

    setRunning(true)
    rerender()

    expect(onFinished).not.toHaveBeenCalled()
  })
})
