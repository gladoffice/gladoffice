// SPDX-License-Identifier: Apache-2.0
// A colour set made readable (docs/spec/styles-site.md, Each style page wears its own style).
import { ensureContrast } from '../../../../packages/stylepick/src/core/color'

/** Text on the ground and on surfaces passes 4.5:1, accents 3:1 (styles-site.md, Theme). */
export function readable(set: Record<string, string>): Record<string, string> {
  const out = { ...set }
  for (const role of ['text', 'muted']) {
    out[role] = ensureContrast(out[role]!, out.ground!, 4.5)
    out[role] = ensureContrast(out[role]!, out.surface!, 4.5)
  }
  for (const role of ['primary', 'accent']) out[role] = ensureContrast(out[role]!, out.ground!, 3)
  return out
}
