import { t } from '@lingui/core/macro'
import { toast } from 'react-toastify'

const copyWithTextarea = (value: string): boolean => {
  const textarea = document.createElement('textarea')
  textarea.value = value
  textarea.style.position = 'fixed'
  textarea.style.opacity = '0'
  document.body.appendChild(textarea)
  try {
    textarea.focus()
    textarea.select()
    return document.execCommand('copy')
  } catch {
    return false
  } finally {
    textarea.remove()
  }
}

// navigator.clipboard exists only in a secure context (HTTPS or localhost), and
// Maintainerr is often opened over plain HTTP on a LAN, so fall back to copying
// from a hidden textarea.
export const copyToClipboard = async (value: string): Promise<void> => {
  const written = await navigator.clipboard?.writeText(value).then(
    () => true,
    () => false,
  )

  if (written || copyWithTextarea(value)) {
    toast.success(t`Copied to clipboard`)
  } else {
    toast.error(t`Failed to copy to clipboard`)
  }
}
