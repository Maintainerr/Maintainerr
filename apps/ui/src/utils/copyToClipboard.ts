import { t } from '@lingui/core/macro'
import { toast } from 'react-toastify'

// navigator.clipboard exists only in a secure context (HTTPS or localhost), and
// Maintainerr is often opened over plain HTTP on a LAN, so fall back to copying
// from a hidden textarea.
const copyWithTextarea = (value: string) => {
  const textarea = document.createElement('textarea')
  textarea.value = value
  textarea.style.position = 'fixed'
  textarea.style.opacity = '0'
  document.body.appendChild(textarea)
  try {
    textarea.focus()
    textarea.select()
    if (!document.execCommand('copy')) {
      throw new Error('Copy command refused')
    }
  } finally {
    document.body.removeChild(textarea)
  }
}

export const copyToClipboard = async (value: string): Promise<void> => {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(value)
    } else {
      copyWithTextarea(value)
    }
  } catch {
    try {
      copyWithTextarea(value)
    } catch {
      toast.error(t`Failed to copy to clipboard`)
      return
    }
  }
  toast.success(t`Copied to clipboard`)
}
