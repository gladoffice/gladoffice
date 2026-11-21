// SPDX-License-Identifier: Apache-2.0
/**
 * Light fields in a `.glad` file (docs/spec/video.md, 14, Safety): each field read through
 * `sanitizeField`; a light field without a layer it can draw is dropped; the poster kept only
 * as a PNG data URL.
 */
import type { CanvasElement } from '../types'
import { sanitizeField } from './params'

const POSTER = /^data:image\/png;base64,/

/** the light fields of `els` made safe in place, the unreadable ones removed */
export function sanitizeLightFields(els: CanvasElement[]): void {
  for (let i = els.length - 1; i >= 0; i--) {
    const el = els[i]!
    if (el.type !== 'lightfield') continue
    const field = sanitizeField(el.field)
    if (!field) {
      els.splice(i, 1)
      continue
    }
    el.field = field
    if (typeof el.poster !== 'string' || !POSTER.test(el.poster)) {
      delete el.poster
      delete el.posterOf
    }
    if (el.posterOf !== undefined && typeof el.posterOf !== 'string') delete el.posterOf
  }
}
