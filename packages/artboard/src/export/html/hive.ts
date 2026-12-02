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
import { HEX_RATIO, hivePitch, isHiveTile } from '../../utils/honeycomb'
import { elSel } from './flow'

const HIVE_CSS = `.gl-hive{display:grid!important;align-items:start;justify-items:start;position:relative!important;height:auto!important}
.gl-hive>[data-el-id],.gl-hive>.gl-hive-gap{position:relative!important;left:auto!important;top:auto!important;right:auto!important;bottom:auto!important;height:auto!important;aspect-ratio:1;box-sizing:border-box}
.gl-hive>.gl-hive-gap{visibility:hidden}`

const r4 = (n: number) => Math.round(n * 1e4) / 1e4

/** every hive, a hive inside a hive too */
function hives(els: CanvasElement[], out: GroupElement[] = []): GroupElement[] {
  for (const el of els)
    if (el.type === 'group') {
      if (el.honeycomb && !el.autoLayout && el.children.length) out.push(el)
      hives(el.children, out)
    }
  return out
}

const centreX = (c: CanvasElement) => c.x + c.width / 2
const centreY = (c: CanvasElement) => c.y + c.height / 2

/**
 * A hive's cell size in design px: its pictures' and shapes' size; without any, from the
 * pitch between its first two cells' centres (every other cell is centred in its cell).
 */
function cellSize(g: GroupElement, C: number): number {
  const tiles = g.children.filter(isHiveTile)
  const widest = Math.max(1, ...(tiles.length ? tiles : g.children).map((c) => c.width))
  if (tiles.length) return widest
  const [a, b] = g.children
  if (!a || !b) return widest
  const gap = g.honeycomb!.gap
  const size =
    C > 1
      ? (centreX(b) - centreX(a) - gap * HEX_RATIO) / 0.75
      : (centreY(b) - centreY(a) - gap) / HEX_RATIO
  return Number.isFinite(size) && size >= 1 ? size : widest
}

/** the CSS of one hive, its grid the group node's inner `div` */
function hiveCss(g: GroupElement, grid: string): string {
  const C = Math.min(g.honeycomb!.columns, g.children.length)
  const w = cellSize(g, C)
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
  // anything but a picture or a shape keeps its size, centred in its cell (as the editor);
  // a lower one moves down by its margins, as a translate would move it by its own height
  const others = g.children.flatMap((c, i) => (isHiveTile(c) ? [] : [{ c, i }]))
  const margins = (c: CanvasElement, lower: boolean) => {
    const side = (w - c.width) / 2
    const top = (w - c.height) / 2 + (lower ? dy / 2 : 0)
    const bottom = (b - 1) * w + (w - c.height) / 2 - (lower ? dy / 2 : 0)
    return `margin:${ofTrack(top)} 0 ${ofTrack(bottom)} ${ofTrack(side)}!important`
  }
  const odd = (i: number, n: number) => n > 1 && (i % n) % 2 === 1
  const centred = others.map(
    ({ c, i }) =>
      `${grid}>${elSel(c.id)}{width:${ofTrack(c.width)}!important;aspect-ratio:auto;translate:none!important;${margins(c, odd(i, C))}}`,
  )
  const centredTablet = others.map(
    ({ c, i }) => `${grid}>${elSel(c.id)}{${margins(c, odd(i, tablet))}}`,
  )
  const phone = others.map(
    ({ c }) =>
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
    ...centredTablet,
    '}',
    `@media (max-width:${BREAKPOINTS.phone.below - 0.02}px){`,
    `${grid}{grid-template-columns:minmax(0,1fr);padding-right:0;padding-bottom:0;justify-items:center}`,
    `${grid}>:nth-child(n){translate:none;width:min(100%,${r4(w)}px)!important;margin:0 0 calc(${r4(gap)}px - ${r4(1 - HEX_RATIO)} * min(100%,${r4(w)}px))!important}`,
    ...phone,
    `${grid}>.gl-hive-gap{display:none!important}`,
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
    // the grid holds the cells; a hidden one has no node
    let grid: HTMLElement | null | undefined
    for (const c of g.children) {
      grid = n?.querySelector<HTMLElement>(elSel(c.id))?.parentElement
      if (grid) break
    }
    if (!n || !grid || grid === n) continue
    grid.classList.add('gl-hive')
    // the cells in the hive's order, whatever their paint order; an empty slot for a
    // hidden one, so the others keep their columns and rows
    for (const c of g.children) {
      let cn = grid.querySelector<HTMLElement>(`:scope>${elSel(c.id)}`)
      if (!cn) {
        cn = document.createElement('div')
        cn.className = 'gl-hive-gap'
        cn.setAttribute('aria-hidden', 'true')
      }
      grid.appendChild(cn)
    }
    // a hive inside it has its own rules: only this hive's grid is matched
    css.push(hiveCss(g, `${elSel(g.id)}${grid.parentElement === n ? '>' : ' '}.gl-hive`))
  }
  if (!css.length) return { markup, css: '' }
  return { markup: tpl.innerHTML, css: [HIVE_CSS, ...css].join('\n') }
}
