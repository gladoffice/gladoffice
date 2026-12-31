// SPDX-License-Identifier: Apache-2.0
// The content of a group that scales as one picture (docs/spec/auto-layout.md, CSS export).
const PX = /(-?\d*\.?\d+)px\b/g

/** Every length inside `n` in the group's own unit (`--u`). */
export function scaleLengths(n: HTMLElement): void {
  // drawings in px (lines, connectors) scale with their box: a viewBox of their size
  for (const svg of Array.from(n.querySelectorAll('svg:not([viewBox])'))) {
    const w = parseFloat(svg.getAttribute('width') ?? '')
    const h = parseFloat(svg.getAttribute('height') ?? '')
    if (!(w > 0 && h > 0)) continue
    svg.setAttribute('viewBox', `0 0 ${w} ${h}`)
    svg.setAttribute('width', '100%')
    svg.setAttribute('height', '100%')
  }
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
