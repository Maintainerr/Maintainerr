import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { copyToClipboard } from './copyToClipboard'

const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }))

vi.mock('react-toastify', () => ({ toast }))

describe('copyToClipboard', () => {
  const execCommand = vi.fn()

  beforeEach(() => {
    toast.success.mockReset()
    toast.error.mockReset()
    execCommand.mockReset()
    Object.defineProperty(document, 'execCommand', {
      value: execCommand,
      configurable: true,
    })
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  // Maintainerr on plain HTTP has no navigator.clipboard.
  it('copies through a textarea outside a secure context', async () => {
    vi.stubGlobal('isSecureContext', false)
    execCommand.mockReturnValue(true)

    await copyToClipboard('/media/movie.mkv')

    expect(execCommand).toHaveBeenCalledWith('copy')
    expect(toast.success).toHaveBeenCalled()
    expect(document.querySelector('textarea')).toBeNull()
  })

  it('reports a copy the browser refused', async () => {
    vi.stubGlobal('isSecureContext', false)
    execCommand.mockReturnValue(false)

    await copyToClipboard('/media/movie.mkv')

    expect(toast.error).toHaveBeenCalled()
    expect(toast.success).not.toHaveBeenCalled()
  })
})
