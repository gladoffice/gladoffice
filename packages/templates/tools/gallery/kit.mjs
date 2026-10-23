// SPDX-License-Identifier: MIT
// Helpers for a site plan's `finish(t, kit)`: the hand edits of an imported template,
// written as code so a rebuild repeats them (README.md, The plan file).
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { TEMPLATES_ROOT } from '../lib/browser.mjs'

const manifest = () =>
  JSON.parse(readFileSync(join(TEMPLATES_ROOT, 'assets', 'manifest.json'), 'utf8')).assets

/** every element of a list, groups included, with its parent group (null at the top) */
export function* walk(elements, parent = null) {
  for (const el of elements) {
    yield { el, parent }
    if (el.type === 'group') yield* walk(el.children, el)
  }
}

/** the element with this id on a page */
export function get(page, id) {
  for (const { el } of walk(page.elements)) if (el.id === id) return el
  throw new Error(`page ${page.id}: no element "${id}"`)
}

/** the element on each page that has it (a header or a footer repeats) */
export function everywhere(t, id, fn) {
  let n = 0
  for (const page of t.pages)
    for (const { el } of walk(page.elements))
      if (el.id === id) {
        fn(el, page)
        n++
      }
  if (!n) throw new Error(`no element "${id}" on any page`)
}

/** a picture element for a registered asset, its aspect from the manifest */
export function picture(name, box, extra = {}) {
  const rec = manifest()[name]
  if (!rec) throw new Error(`asset ${name} is not registered`)
  return {
    id: box.id,
    role: 'picture',
    type: 'image',
    x: box.x,
    y: box.y,
    width: box.width,
    height: box.height,
    rotation: 0,
    opacity: 1,
    src: `asset:${name}`,
    naturalAspect: Math.round((rec.width / rec.height) * 10000) / 10000,
    cropX: 0.5,
    cropY: 0.5,
    cropScale: 1,
    radius: 0,
    flipH: false,
    flipV: false,
    filters: { brightness: 100, contrast: 100, saturate: 100, blur: 0, grayscale: 0, sepia: 0, hueRotate: 0 },
    ...extra,
  }
}

/** an entrance or other animation; a second one on the element goes to `animations` */
export function animate(el, effect, opts = {}) {
  const a = {
    effect,
    duration: opts.duration ?? 800,
    delay: opts.delay ?? 0,
    trigger: opts.trigger ?? 'auto',
    order: opts.order ?? 0,
    ...(opts.easing ? { easing: opts.easing } : {}),
    ...(opts.params ? { params: opts.params } : {}),
  }
  if (!el.animation && !el.animations) el.animation = a
  else {
    el.animations = [...(el.animations ?? (el.animation ? [el.animation] : [])), a]
    delete el.animation
  }
  return el
}

/**
 * Wrap elements of a group into a new group (a card, a row, a collection item) with
 * children relative to it; it takes the place of the first one.
 */
export function wrap(group, ids, props) {
  // an id also takes the parts a styled line was split into (`<id>-r2`, `<id>-r3` …)
  const kids = [
    ...new Set(
      ids.flatMap((id) => {
        const els = group.children.filter((c) => c.id === id || c.id.startsWith(`${id}-r`))
        if (!els.length) throw new Error(`${group.id}: no child "${id}"`)
        return els
      }),
    ),
  ]
  const x0 = Math.min(...kids.map((k) => k.x))
  const y0 = Math.min(...kids.map((k) => k.y))
  const x1 = Math.max(...kids.map((k) => k.x + k.width))
  const y1 = Math.max(...kids.map((k) => k.y + k.height))
  const at = group.children.indexOf(kids[0])
  const g = {
    id: props.id,
    ...(props.role ? { role: props.role } : {}),
    type: 'group',
    x: r1(x0),
    y: r1(y0),
    width: r1(x1 - x0),
    height: r1(y1 - y0),
    rotation: 0,
    opacity: 1,
    children: kids.map((k) => ({ ...k, x: r1(k.x - x0), y: r1(k.y - y0) })),
  }
  group.children = group.children.filter((c) => !kids.includes(c))
  group.children.splice(at, 0, g)
  return g
}

const r1 = (n) => Math.round(n * 10) / 10

/** move a child within its group's list: to the bottom (0) or anywhere */
export function sendTo(group, id, index) {
  const i = group.children.findIndex((c) => c.id === id)
  const [el] = group.children.splice(i, 1)
  group.children.splice(index, 0, el)
}

/** the text element of a group whose text matches */
export function byText(group, re) {
  for (const { el } of walk(group.children)) if (el.type === 'text' && re.test(el.text)) return el
  throw new Error(`${group.id}: no text matching ${re}`)
}

/**
 * A rectangle in the site's page pixels (the draft's) → the same rectangle inside its
 * restacked section group (the plan's crop applied).
 */
export function inSection(draft, plan, key, rect) {
  const sec = draft.sections.find((s) => s.key === key)
  const from = plan.crop?.[key]?.[0] ?? 0
  return { ...rect, x: r1(rect.x), y: r1(rect.y - sec.y - from) }
}

/** the size of a rectangle whose box, turned by `deg`, is the axis-aligned box w × h */
export function unturned(w, h, deg) {
  const c = Math.abs(Math.cos((deg * Math.PI) / 180))
  const s = Math.abs(Math.sin((deg * Math.PI) / 180))
  const d = c * c - s * s
  if (d < 0.2) return { width: w, height: h }
  return { width: Math.max(1, (w * c - h * s) / d), height: Math.max(1, (h * c - w * s) / d) }
}

/**
 * Wrap elements of a group that the site draws turned by `deg` (a card pinned askew, a
 * stamp) into a group turned by as much. The extract measures turned elements by their
 * axis-aligned boxes: each child goes back to its place in the unturned group and takes
 * its own size again. `box` is the turned whole's axis-aligned box in the parent (else the
 * children's union); `own` gives children a further turn of their own.
 */
export function tilt(group, ids, deg, props, { box, own = {} } = {}) {
  const g = wrap(group, ids, props)
  const x0 = g.x
  const y0 = g.y
  const outer = box ?? { x: g.x, y: g.y, width: g.width, height: g.height }
  const size = unturned(outer.width, outer.height, deg)
  const cx = outer.x + outer.width / 2
  const cy = outer.y + outer.height / 2
  const a = (-deg * Math.PI) / 180
  g.x = r1(cx - size.width / 2)
  g.y = r1(cy - size.height / 2)
  g.width = r1(size.width)
  g.height = r1(size.height)
  g.rotation = deg
  for (const k of g.children) {
    const qx = x0 + k.x + k.width / 2 - cx
    const qy = y0 + k.y + k.height / 2 - cy
    const lx = qx * Math.cos(a) - qy * Math.sin(a) + size.width / 2
    const ly = qx * Math.sin(a) + qy * Math.cos(a) + size.height / 2
    const s = k.type === 'line' ? { width: k.width, height: k.height } : unturned(k.width, k.height, deg + (own[k.id] ?? 0))
    k.x = r1(lx - s.width / 2)
    k.y = r1(ly - s.height / 2)
    k.width = r1(s.width)
    k.height = r1(s.height)
    if (own[k.id]) k.rotation = own[k.id]
  }
  return g
}
