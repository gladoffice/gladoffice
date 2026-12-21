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
