// SPDX-License-Identifier: Apache-2.0
import type { Page } from '@playwright/test'

/**
 * The key that walks the focus through every control. WebKit on macOS, as Safari with its
 * default settings, moves Tab only between text fields and lists; Option+Tab also stops on
 * buttons and links (docs/testing/e2e.md, WebKit on macOS).
 */
export function tabKey(page: Page, shift = false): string {
  const optionTab =
    process.platform === 'darwin' && page.context().browser()?.browserType().name() === 'webkit'
  return `${shift ? 'Shift+' : ''}${optionTab ? 'Alt+' : ''}Tab`
}

/**
 * A caret key as the platform spells it. macOS has no line or text Home and End in a text
 * field: Home and End only scroll, ⌘← and ⌘→ go to the line's ends, ⌘↑ and ⌘↓ to the text's
 * (docs/testing/e2e.md, WebKit on macOS). `key` is Home or End after Control, ControlOrMeta
 * and Shift as needed.
 */
export function caretKey(key: string): string {
  if (process.platform !== 'darwin') return key
  const parts = key.split('+')
  const home = parts.pop() === 'Home'
  const toText = parts.includes('Control') || parts.includes('ControlOrMeta')
  const arrow = toText ? (home ? 'ArrowUp' : 'ArrowDown') : home ? 'ArrowLeft' : 'ArrowRight'
  return `${parts.includes('Shift') ? 'Shift+' : ''}Meta+${arrow}`
}
