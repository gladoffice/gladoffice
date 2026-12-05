// SPDX-License-Identifier: Apache-2.0
/**
 * A page's `decor` as the `.glad` reader keeps it (docs/format/glad.md, App fields): the
 * texture and ornaments option ids the last whole style wrote; a malformed record is dropped.
 */
import { DECOR_ITEMS } from '../types-style'

export function keepDecor(page: Record<string, unknown>): void {
  const decor = page.decor
  if (decor === undefined) return
  const ok =
    !!decor &&
    typeof decor === 'object' &&
    !Array.isArray(decor) &&
    Object.entries(decor).every(
      ([k, v]) => (DECOR_ITEMS as readonly string[]).includes(k) && typeof v === 'string',
    )
  if (!ok) delete page.decor
}
