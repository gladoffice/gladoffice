// SPDX-License-Identifier: Apache-2.0
/**
 * A hive in the CSS export (docs/spec/auto-layout.md, Honeycomb): a group with `honeycomb`
 * laid out again as a CSS grid of hexagon cells in interlocking rows, collapsing to two
 * cells a row on a tablet and one on a phone. Runs over the flow export's markup; only
 * CSS lays it out.
 */
import { trustedHtml } from '@gladoffice/platform/trusted-types'
import { APP, BREAKPOINTS, overrideAt } from '../../layout/breakpoints'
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

type Bp = 'desktop' | 'tablet' | 'phone'

/** the CSS of one hive, its grid the group node's inner `div`; `app`: an app's breakpoints */
function hiveCss(g: GroupElement, grid: string, app: boolean): string {
  const C = Math.min(g.honeycomb!.columns, g.children.length)
  const w = cellSize(g, C)
  const gap = g.honeycomb!.gap
  const { dx, dy } = hivePitch(w, gap)
  // in units of a column pitch: a cell's width, the row pitch
  const a = dx / w
  const b = dy / w
  // the width of a hive of `n` columns: (n - 1) pitches and a cell
  const across = (n: number) => (n - 1) * dx + w
  // `n` tracks a column pitch wide, shares of the grid's width (the hive's): the last one
  // reaches past the hive when the pitch is wider than a cell (a wide gap), short of its
  // right edge when the cell is wider; never squeezed into equal parts of the box
  const cols = (n: number) => `repeat(${n},${r4((dx / across(n)) * 100)}%)`
  // room under the grid for the lower cells' half row: padding resolves against the
  // containing block (the group's box), `base` design px of it
  const below = (n: number, base: number) =>
    n > 1 ? `${r4(((dy / 2) * 100) / Math.max(base, 1e-4))}%` : '0'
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
  // a text's height follows its lines; anything else keeps its designed proportions
  const ratio = (c: CanvasElement) =>
    c.type === 'text' ? 'auto' : `${r4(c.width)}/${r4(Math.max(c.height, 1e-4))}`
  const centred = others.map(
    ({ c, i }) =>
      `${grid}>${elSel(c.id)}{width:${ofTrack(c.width)}!important;aspect-ratio:${ratio(c)};translate:none!important;${margins(c, odd(i, C))}}`,
  )
  // the grid spans the whole hive from its first cell, whatever box its cells' content
  // left the group (labels are narrower than their cells); below desktop it fits that box
  const W = across(C)
  const x0 = centreX(g.children[0]!) - w / 2
  const y0 = centreY(g.children[0]!) - w / 2
  const ofGroup = (n: number) => `${r4((n / Math.max(g.width, 1)) * 100)}%`
  const span =
    Math.abs(W - g.width) > 0.5 || Math.abs(x0) > 0.5 || Math.abs(y0) > 0.5
      ? [
          `${grid}{width:${ofGroup(W)}!important;margin:${ofGroup(y0)} 0 0 ${ofGroup(x0)}!important}`,
        ]
      : []
  const unspan = span.length ? [`${grid}{width:100%!important;margin:0!important}`] : []
  // a cell hidden at a breakpoint but drawn at another keeps its slot unseen where the
  // rows interlock (desktop, tablet) and is gone where the hive is one column; a shown cell
  // inherits its visibility, so nothing inside a hidden cell (a hive in a hive) shows
  const hiddenAt = (c: CanvasElement, bp: 'desktop' | 'tablet' | 'phone') =>
    bp === 'desktop' ? !!c.hidden : (overrideAt(c.responsive, bp).hidden ?? !!c.hidden)
  const states: Bp[] = app ? ['desktop', 'tablet'] : ['desktop', 'tablet', 'phone']
  const unseen = g.children.filter((c) => states.some((bp) => hiddenAt(c, bp)))
  const show = (bp: Bp, slot: boolean) =>
    unseen.map(
      (c) =>
        `${grid}>${elSel(c.id)}{${
          hiddenAt(c, bp) && !slot
            ? 'display:none!important'
            : `display:block!important;visibility:${hiddenAt(c, bp) ? 'hidden' : 'inherit'}!important`
        }}`,
    )
  // the widths each state holds, after the hive's own rules: a site's desktop, tablet and
  // phone; an app's base layout above and below its tablet range (flow.ts, app breakpoints)
  const block = (media: string, rules: string[]) => (rules.length ? [media, ...rules, '}'] : [])
  const phoneTo = BREAKPOINTS.phone.below - 0.02
  const unseenRules = app
    ? [
        ...block(
          `@media (min-width:${APP.tabletFrom}px) and (max-width:${APP.desktopFrom - 0.02}px){`,
          show('tablet', true),
        ),
        ...block(
          `@media (min-width:${APP.tabletFrom}px) and (max-width:${phoneTo}px){`,
          show('tablet', false),
        ),
        ...block(`@media (max-width:${APP.tabletFrom - 0.02}px){`, show('desktop', false)),
      ]
    : [
        ...block(`@media (max-width:${BREAKPOINTS.tablet.below - 0.02}px){`, show('tablet', true)),
        ...block(`@media (max-width:${phoneTo}px){`, show('phone', false)),
      ]
  const centredTablet = others.map(
    ({ c, i }) => `${grid}>${elSel(c.id)}{${margins(c, odd(i, tablet))}}`,
  )
  const phone = others.map(
    ({ c }) =>
      `${grid}>${elSel(c.id)}{width:min(100%,${r4(c.width)}px)!important;margin:0 0 ${r4(gap)}px!important}`,
  )
  return [
    `${elSel(g.id)}{height:auto!important;aspect-ratio:auto!important}`,
    `${grid}{grid-template-columns:${cols(C)};padding-bottom:${below(C, g.width)}}`,
    `${grid}>*{width:${r4(100 / a)}%!important;margin:0 0 ${ofTrack((b - 1) * w)}!important}`,
    ...centred,
    ...lower(C),
    ...span,
    ...show('desktop', true),
    `@media (max-width:${BREAKPOINTS.tablet.below - 0.02}px){`,
    `${grid}{grid-template-columns:${cols(tablet)};padding-bottom:${below(tablet, across(tablet))}}`,
    `${grid}>:nth-child(n){translate:none}`,
    ...lower(tablet),
    ...centredTablet,
    ...unspan,
    '}',
    `@media (max-width:${phoneTo}px){`,
    `${grid}{grid-template-columns:minmax(0,1fr);padding-bottom:0;justify-items:center}`,
    `${grid}>:nth-child(n){translate:none;width:min(100%,${r4(w)}px)!important;margin:0 0 calc(${r4(gap)}px - ${r4(1 - HEX_RATIO)} * min(100%,${r4(w)}px))!important}`,
    ...phone,
    `${grid}>.gl-hive-gap{display:none!important}`,
    '}',
    ...unseenRules,
  ].join('\n')
}

/**
 * The flow export's markup with every hive of the page laid out as a CSS grid, and its CSS;
 * `app` for an app's page (its base layout below the tablet range).
 */
export function hiveMarkup(
  page: Page,
  markup: string,
  opts: { app?: boolean } = {},
): { markup: string; css: string } {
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
    css.push(
      hiveCss(g, `${elSel(g.id)}${grid.parentElement === n ? '>' : ' '}.gl-hive`, !!opts.app),
    )
  }
  if (!css.length) return { markup, css: '' }
  return { markup: tpl.innerHTML, css: [HIVE_CSS, ...css].join('\n') }
}
