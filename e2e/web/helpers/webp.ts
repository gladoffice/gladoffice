// SPDX-License-Identifier: Apache-2.0
import type { Page } from '@playwright/test'

/**
 * Whether the page's canvas writes WebP. Safari's hands back PNG data, so there the Image tab
 * neither offers WebP nor keeps a .webp name (image-editor.md, Never a wrong label).
 */
export function browserWritesWebp(page: Page): Promise<boolean> {
  return page.evaluate(() =>
    Object.assign(document.createElement('canvas'), { width: 1, height: 1 })
      .toDataURL('image/webp')
      .startsWith('data:image/webp'),
  )
}
