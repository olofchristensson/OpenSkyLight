/**
 * Clipboard utilities for the companion app.
 *
 * The companion runs in a browser over HTTP (LAN IP), where navigator.clipboard
 * may be unavailable or throw. This module provides a fallback using the
 * textarea+execCommand approach for non-secure contexts.
 */

/**
 * Check if the modern clipboard API is available and usable.
 */
function hasModernClipboard(): boolean {
  return !!(
    typeof navigator !== 'undefined' &&
    navigator.clipboard &&
    typeof navigator.clipboard.writeText === 'function' &&
    window.isSecureContext
  )
}

/**
 * Fallback clipboard write using a hidden textarea and execCommand.
 * Returns true if the copy succeeded, false otherwise.
 */
function fallbackCopy(text: string): boolean {
  const textarea = document.createElement('textarea')
  textarea.value = text
  textarea.style.position = 'fixed'
  textarea.style.left = '-9999px'
  textarea.style.top = '0'
  textarea.setAttribute('readonly', '')
  document.body.appendChild(textarea)

  try {
    textarea.select()
    textarea.setSelectionRange(0, text.length)
    const success = document.execCommand('copy')
    return success
  } catch {
    return false
  } finally {
    document.body.removeChild(textarea)
  }
}

/**
 * Copy text to the clipboard with automatic fallback for non-secure contexts.
 *
 * @param text - The text to copy
 * @returns Promise that resolves to true if copy succeeded, false otherwise
 */
export async function copyToClipboard(text: string): Promise<boolean> {
  // Try modern clipboard API first (works on HTTPS)
  if (hasModernClipboard()) {
    try {
      await navigator.clipboard.writeText(text)
      return true
    } catch {
      // Fall through to fallback
    }
  }

  // Use fallback for HTTP contexts
  return fallbackCopy(text)
}
