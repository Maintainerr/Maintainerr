import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { copyToClipboard } from './copyToClipboard'

const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }))

vi.mock('react-toastify', () => ({ toast }))

const text = '/media/movie.mkv'
const denied = {
  clipboard: { writeText: () => Promise.reject(new Error('denied')) },
}

describe('copyToClipboard', () => {
  const execCommand = vi.fn()

  // What the browser would copy: the selection of the focused field.
  const selectedText = () => {
    const field = document.activeElement as HTMLTextAreaElement
    return field.value?.slice(field.selectionStart, field.selectionEnd)
  }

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

  it('copies through navigator.clipboard where there is one', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined)
    vi.stubGlobal('navigator', { clipboard: { writeText } })

    await copyToClipboard(text)

    expect(writeText).toHaveBeenCalledWith(text)
    expect(execCommand).not.toHaveBeenCalled()
    expect(toast.success).toHaveBeenCalled()
  })

  it.each([
    ['Maintainerr is on plain HTTP', {}],
    ['the browser denies navigator.clipboard', denied],
  ])('copies through a textarea when %s', async (_case, navigator) => {
    vi.stubGlobal('navigator', navigator)
    let copied: string | undefined
    execCommand.mockImplementation((command: string) => {
      copied = command === 'copy' ? selectedText() : undefined
      return true
    })

    await copyToClipboard(text)

    expect(copied).toBe(text)
    expect(toast.success).toHaveBeenCalled()
    expect(document.querySelector('textarea')).toBeNull()
  })

  it.each([
    ['refuses', {}, 1],
    ['denies navigator.clipboard and refuses', denied, 1],
    ['no longer knows execCommand', {}, 0],
  ])(
    'reports a failed copy when the browser %s',
    async (_case, navigator, attempts) => {
      vi.stubGlobal('navigator', navigator)
      execCommand.mockReturnValue(false)
      if (attempts === 0) {
        Object.defineProperty(document, 'execCommand', { value: undefined })
      }

      await copyToClipboard(text)

      expect(toast.error).toHaveBeenCalled()
      expect(toast.success).not.toHaveBeenCalled()
      // A second attempt would freeze the page again with a long text, and a
      // textarea left behind would keep the keyboard focus.
      expect(execCommand).toHaveBeenCalledTimes(attempts)
      expect(document.querySelector('textarea')).toBeNull()
    },
  )
})
