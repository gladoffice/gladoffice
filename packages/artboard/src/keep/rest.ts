// SPDX-License-Identifier: Apache-2.0
// What has no slot (docs/spec/template-semantics.md, Nothing is lost): content no slot took and
// the user's drawings, on the page where all of it has room, else on one page after it.
import type { CanvasElement, Page, ShapeElement } from '../types'
import { contrastRatio, firstColour } from '../utils/color'
import { createGroup } from '../utils/factory'
import { clamp, elementAabb, rectsIntersect, unionRects, type Rect } from '../utils/geometry'
import { placedElements } from '../utils/placed'
import { scaleInternals } from '../utils/resize'
import { backdropOf } from '../utils/scheme'
import { textLayout, type LineMeasurer } from './fit'

type Size = { width: number; height: number }
type Ground = Pick<Page, 'background' | 'elements'>

/** a shape or a style's texture over the whole page */
export const isGround = (el: CanvasElement, page: Size): el is ShapeElement =>
  el.type === 'shape' &&
  (el.deco === 'texture' || !el.fillImage) &&
  !el.hidden &&
  el.width >= page.width * 0.85 &&
  el.height >= page.height * 0.85

/** the first of `colours` that can be read where `el` lies on the page (3:1); on a picture any */
export function readable(page: Ground, el: CanvasElement, colours: string[]): string {
  const all = placedElements(page.elements)
  const at = all.findIndex((p) => p.el === el)
  const under = backdropOf(all, at)
  if (under && (under.type !== 'shape' || under.fillImage)) return colours[0]!
  const ground = firstColour(under?.fill ?? page.background)
  return colours.find((c) => contrastRatio(c, ground) >= 3) ?? colours[0]!
}

/** in the same arrangement, which another page size (resizePageContent) does not keep */
const shrink = (children: CanvasElement[], k: number) =>
  scaleInternals(createGroup({ children }), k)

/** `els` moved as one to the first free place: their own if `stay`, else down the page, then across */
function place(els: CanvasElement[], busy: Rect[], page: Size, stay: boolean): boolean {
  const boxes = els.map(elementAabb)
  const all = unionRects(boxes)
  const [maxX, maxY] = [page.width - all.width, page.height - all.height]
  const spots = stay ? [{ x: clamp(all.x, 0, maxX), y: clamp(all.y, 0, maxY) }] : []
  const [gap, edge, step] = [page.width * 0.01, page.width * 0.06, page.width / 48]
  // below everything there is always room, on a page that grows
  const end = Math.max(0, ...busy.map((b) => b.y + b.height)) + edge * 2
  for (let x = edge; x <= maxX; x += step)
    for (let y = Math.min(edge, page.height * 0.06); y < end && y <= maxY; y += step)
      spots.push({ x, y })
  const free = spots.find(({ x, y }) => {
    const moved = boxes.map((b) => ({
      x: b.x - all.x + x - gap,
      y: b.y - all.y + y - gap,
      width: b.width + 2 * gap,
      height: b.height + 2 * gap,
    }))
    return x >= 0 && y >= 0 && !moved.some((b) => busy.some((o) => rectsIntersect(b, o)))
  })
  if (!free) return false
  for (const el of els) Object.assign(el, { x: el.x - all.x + free.x, y: el.y - all.y + free.y })
  busy.push(...els.map(elementAabb))
  return true
}

/**
 * Put `content` and `things` (in the parts that keep their arrangement) on `page` when all have
 * room there (`stay`), else on a page of their own, which is returned. A hidden thing needs no
 * room; the old page's ground is hidden, as the template's shows. `inks`: the template's text
 * colours, for what cannot be read.
 */
export function addRest(
  page: Page,
  content: CanvasElement[],
  things: CanvasElement[][],
  size: Size,
  stay: boolean,
  inks: string[],
  m: LineMeasurer,
): (Ground & Pick<Page, 'height'>) | null {
  const area = { width: size.width, height: page.height ?? size.height }
  // the old background, not a frame drawn round the page
  for (const el of things.flat())
    if (isGround(el, area) && (el.fill !== 'transparent' || el.fillImage)) el.hidden = true
  page.elements.unshift(...things.flat().filter((el) => el.hidden))
  const parts = things.map((p) => p.filter((el) => !el.hidden)).filter((p) => p.length)
  if (!parts.length && !content.length) return null

  /** everything in a free place of `room`, the content at `k` of its size; null: no room */
  const settle = (room: Size, busy: Rect[], k: number, own: boolean): CanvasElement[] | null => {
    const [loose, drawn] = structuredClone([content, parts] as const)
    for (const el of loose) {
      // a picture from a large frame leaves room for the rest
      const fit = Math.min(k, (size.width * 0.5) / el.width, (size.height * 0.4) / el.height)
      shrink([el], own ? 1 : el.type === 'text' ? k : fit)
      if (el.type !== 'text') continue
      const width = size.width * 0.88
      const line = textLayout({ ...el, width }, m).width * 1.2 // the CLI only estimates it
      el.width = Math.min(width, Math.ceil(line) || width)
      el.height = Math.ceil(textLayout(el, m).height)
    }
    const placed =
      drawn.every((part) => place(part, busy, room, true)) &&
      loose.every((el) => place([el], busy, room, own))
    return placed ? [...drawn.flat(), ...loose] : null
  }
  const ink = (on: Ground, els: CanvasElement[]) => {
    const colours = [...inks, '#1a1a1a', '#ffffff']
    for (const { el } of placedElements(els))
      if (el.type === 'line') el.stroke = readable(on, el, [el.stroke, ...colours])
      else if (el.type === 'text') {
        el.color = readable(on, el, [el.color, ...colours])
        for (const run of (el.paragraphs ?? []).flatMap((p) => p.runs))
          if (run.color) run.color = readable(on, el, [run.color, el.color])
      }
  }

  const taken = placedElements(page.elements).flatMap(({ el, x, y }) =>
    el.type === 'group' || el.hidden || isGround(el, area) ? [] : [elementAabb({ ...el, x, y })],
  )
  // a page laid out automatically has no free place: its elements flow
  const here = stay && !page.autoLayout && settle(area, taken, 1, true)
  if (here) {
    page.elements.push(...here)
    ink(page, here)
    return null
  }
  const solid = page.elements
    .filter((el) => isGround(el, area))
    .filter((el) => el.opacity === 1 && /^#[0-9a-f]{6}$/i.test(firstColour(el.fill)))
  const rest: Ground = { background: solid.at(-1)?.fill ?? page.background, elements: [] }
  const grows = page.height !== undefined
  // the content gives way first: things that shrank at each new template would vanish
  for (let k = 1; !rest.elements.length && k > 0.01; k *= 0.9) {
    const zoom = Math.min(1, k * 2)
    const room = { width: size.width / zoom, height: grows ? 1e6 : size.height / zoom }
    rest.elements = settle(room, [], Math.max(0.5, k), false) ?? []
    shrink(rest.elements, zoom)
  }
  ink(rest, rest.elements)
  if (!grows) return rest
  const low = Math.max(...rest.elements.map((el) => el.y + el.height)) + size.width * 0.06
  return { ...rest, height: Math.max(size.height, Math.ceil(low)) }
}
