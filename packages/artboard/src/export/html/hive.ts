// SPDX-License-Identifier: Apache-2.0
/**
 * A hive in the CSS export (docs/spec/auto-layout.md, Honeycomb): a group with `honeycomb`
 * laid out again as a CSS grid of hexagon cells in interlocking rows, collapsing to two
 * cells a row on a tablet and one on a phone. Runs over the flow export's markup; only
 * CSS lays it out.
 */
import { trustedHtml } from '@gladoffice/platform/trusted-types'
import { BREAKPOINTS } from '../../layout/breakpoints'
import type { CanvasElement, GroupElement, Page } from '../../types'
import { HEX_RATIO, hivePitch } from '../../utils/honeycomb'
import { elSel } from './flow'

const HIVE_CSS = `.gl-hive{display:grid!important;align-items:start;justify-items:start;position:relative!important;height:auto!important}
.gl-hive>[data-el-id]{position:relative!important;left:auto!important;top:auto!important;right:auto!important;bottom:auto!important;height:auto!important;aspect-ratio:1;box-sizing:border-box}`

const r4 = (n: number) => Math.round(n * 1e4) / 1e4

function hives(els: CanvasElement[], out: GroupElement[] = []): GroupElement[] {
  for (const el of els)
    if (el.type === 'group') {
      if (el.honeycomb && !el.autoLayout && el.children.length) out.push(el)
      else hives(el.children, out)
    }
  return out
}

/** the CSS of one hive, its grid the group node's inner `div` */
function hiveCss(g: GroupElement, grid: string): string {
  const C = Math.min(g.honeycomb!.columns, g.children.length)
  const cells = g.children.filter((c) => c.type === 'image' || c.type === 'shape')
  const w = Math.max(1, ...(cells.length ? cells : g.children).map((c) => c.width))
  const gap = g.honeycomb!.gap
  const { dx, dy } = hivePitch(w, gap)
  // in units of a column pitch: a cell's width, the row pitch
  const a = dx / w
  const b = dy / w
  // the last cell reaches past its pitch: room on the right, a share of the hive's width
  const over = Math.max(0, 1 - a)
  const cols = (n: number) =>
    `repeat(${n},minmax(0,1fr));padding-right:${r4((over * 100) / (n * a + over))}%`
  // room under the grid for the lower cells' half row, a share of its width
  const below = (n: number) => (n > 1 ? `${r4(((b / 2) * 100) / (n * a + over))}%` : '0')
  const down = `translate:0 ${r4((b / 2) * 100)}%`
  const lower = (n: number) =>
    Array.from(
      { length: Math.floor(n / 2) },
      (_, i) => `${grid}>:nth-child(${n}n+${2 * i + 2}){${down}}`,
    )
  const tablet = Math.min(C, 2)
  // a share of a track (one column pitch) of `n` design px, for widths and margins
  const ofTrack = (n: number) => `${r4((n / w / a) * 100)}%`
  // anything but a picture or a shape keeps its size, centred in its cell (as the editor)
  const others = g.children.filter((c) => c.type !== 'image' && c.type !== 'shape')
  const centred = others.map((c) => {
    const side = (w - c.width) / 2
    const top = (w - c.height) / 2
    return `${grid}>${elSel(c.id)}{width:${ofTrack(c.width)}!important;aspect-ratio:auto;margin:${ofTrack(top)} 0 ${ofTrack((b - 1) * w + top)} ${ofTrack(side)}!important}`
  })
  const phone = others.map(
    (c) =>
      `${grid}>${elSel(c.id)}{width:min(100%,${r4(c.width)}px)!important;margin:0 0 ${r4(gap)}px!important}`,
  )
  return [
    `${elSel(g.id)}{height:auto!important;aspect-ratio:auto!important}`,
    `${grid}{grid-template-columns:${cols(C)};padding-bottom:${below(C)}}`,
    `${grid}>*{width:${r4(100 / a)}%!important;margin:0 0 ${ofTrack((b - 1) * w)}!important}`,
    ...centred,
    ...lower(C),
    `@media (max-width:${BREAKPOINTS.tablet.below - 0.02}px){`,
    `${grid}{grid-template-columns:${cols(tablet)};padding-bottom:${below(tablet)}}`,
    `${grid}>:nth-child(n){translate:none}`,
    ...lower(tablet),
    '}',
    `@media (max-width:${BREAKPOINTS.phone.below - 0.02}px){`,
    `${grid}{grid-template-columns:minmax(0,1fr);padding-right:0;padding-bottom:0;justify-items:center}`,
    `${grid}>:nth-child(n){translate:none;width:min(100%,${r4(w)}px)!important;margin:0 0 calc(${r4(gap)}px - ${r4(1 - HEX_RATIO)} * min(100%,${r4(w)}px))!important}`,
    ...phone,
    '}',
  ].join('\n')
}

/** The flow export's markup with every hive of the page laid out as a CSS grid, and its CSS. */
export function hiveMarkup(page: Page, markup: string): { markup: string; css: string } {
  const found = hives(page.elements)
  if (!found.length) return { markup, css: '' }
  const tpl = document.createElement('template')
  tpl.innerHTML = trustedHtml(markup)
  const css: string[] = []
  for (const g of found) {
    const n = tpl.content.querySelector<HTMLElement>(elSel(g.id))
    const first = g.children[0] && n?.querySelector<HTMLElement>(elSel(g.children[0].id))
    const grid = first?.parentElement
    if (!n || !grid || grid === n) continue
    grid.classList.add('gl-hive')
    // the cells in the hive's order, whatever their paint order
    for (const c of g.children) {
      const cn = grid.querySelector<HTMLElement>(`:scope>${elSel(c.id)}`)
      if (cn) grid.appendChild(cn)
    }
    css.push(hiveCss(g, `${elSel(g.id)} .gl-hive`))
  }
  if (!css.length) return { markup, css: '' }
  return { markup: tpl.innerHTML, css: [HIVE_CSS, ...css].join('\n') }
}
