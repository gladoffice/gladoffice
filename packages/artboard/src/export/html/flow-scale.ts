// SPDX-License-Identifier: Apache-2.0
// The content of a group that scales as one picture (docs/spec/auto-layout.md, CSS export).
import type { CanvasElement } from '../../types'
import { scaleSvgs } from './scaled-svg'

const PX = /(-?\d*\.?\d+)px\b/g

/** Every length inside `n` in the group's own unit (`--u`). */
export function scaleLengths(n: HTMLElement, children: CanvasElement[]): void {
  scaleSvgs(n, children)
  // a stroke that ignores its drawing's stretch is in page px: as CSS it can take the unit
  for (const s of Array.from(n.querySelectorAll<SVGElement>('[vector-effect]')))
    for (const k of ['stroke-width', 'stroke-dasharray', 'stroke-dashoffset']) {
      const v = s.getAttribute(k)
      if (v) s.style.setProperty(k, v.replace(/-?[\d.]+/g, '$&px'))
    }
  for (const s of Array.from(n.querySelectorAll<HTMLElement>('[style]')))
    s.setAttribute(
      'style',
      s.getAttribute('style')!.replace(PX, (_, v) => `calc(${v} * var(--u))`),
    )
}
