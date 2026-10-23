// SPDX-License-Identifier: MIT
// Shared finish helpers for the G4 plans (kessler, kiln, kinetik, legerdemain, lido,
// luthier, millefeuille, mothmoon), on top of ../kit.mjs.
import { walk } from '../kit.mjs'

const r1 = (n) => Math.round(n * 10) / 10

/** rename a restacked section (its group id and its children's id prefix) on every page */
export function renameSection(t, from, to) {
  for (const page of t.pages)
    for (const { el } of walk(page.elements)) {
      if (el.id === from) el.id = to
      else if (el.id.startsWith(`${from}-`)) el.id = `${to}-${el.id.slice(from.length + 1)}`
    }
}

/** set a text element's text (drops styled runs) */
export function setText(el, text) {
  el.text = text
  delete el.paragraphs
  return el
}

/** remove an element by id from a page (anywhere in its groups) */
export function remove(page, id) {
  const go = (els) => {
    const i = els.findIndex((e) => e.id === id)
    if (i >= 0) return els.splice(i, 1)[0]
    for (const e of els) if (e.type === 'group') {
      const hit = go(e.children)
      if (hit) return hit
    }
  }
  const hit = go(page.elements)
  if (!hit) throw new Error(`page ${page.id}: no element "${id}" to remove`)
  return hit
}

/** a plain shape */
export function shape(id, box, props = {}) {
  return {
    id,
    type: 'shape',
    shapeId: props.shapeId ?? 'rect',
    x: r1(box.x),
    y: r1(box.y),
    width: r1(box.width),
    height: r1(box.height),
    rotation: box.rotation ?? 0,
    opacity: props.opacity ?? 1,
    fill: props.fill ?? 'transparent',
    strokeWidth: props.strokeWidth ?? 0,
    ...(props.stroke ? { stroke: props.stroke, strokeStyle: 'solid' } : {}),
    ...Object.fromEntries(Object.entries(props).filter(([k]) => !['shapeId', 'opacity', 'fill', 'strokeWidth', 'stroke'].includes(k))),
  }
}

/** a straight line from (x1, y1) to (x2, y2) */
export function line(id, x1, y1, x2, y2, stroke, strokeWidth = 1, props = {}) {
  const len = Math.hypot(x2 - x1, y2 - y1)
  const rot = (Math.atan2(y2 - y1, x2 - x1) * 180) / Math.PI
  const cx = (x1 + x2) / 2
  const cy = (y1 + y2) / 2
  return {
    id,
    type: 'line',
    x: r1(cx - len / 2),
    y: r1(cy - 1),
    width: r1(len),
    height: 2,
    rotation: r1(rot),
    opacity: 1,
    stroke,
    strokeWidth,
    strokeStyle: 'solid',
    startCap: 'none',
    endCap: 'none',
    ...props,
  }
}

/** a text element */
export function text(id, box, str, style) {
  return {
    id,
    type: 'text',
    x: r1(box.x),
    y: r1(box.y),
    width: r1(box.width),
    height: r1(box.height),
    rotation: 0,
    opacity: 1,
    text: str,
    italic: false,
    underline: false,
    strike: false,
    align: 'left',
    lineHeight: 1.3,
    letterSpacing: 0,
    autoHeight: true,
    ...style,
  }
}

/**
 * A merged shape of axis-aligned rectangles (the extract merges runs of one style, so a
 * chart's bars arrive as one path) → one rect shape a rectangle, in reading order.
 */
export function splitRects(el, idOf = (i) => `${el.id}-${i + 1}`) {
  const rects = []
  for (const sub of el.path.split(/(?=M)/)) {
    const nums = sub.match(/-?[\d.]+/g).map(Number)
    const xs = nums.filter((_, i) => i % 2 === 0)
    const ys = nums.filter((_, i) => i % 2 === 1)
    const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)]
    rects.push({ x0, x1, y0, y1 })
  }
  rects.sort((a, b) => a.y0 - b.y0 || a.x0 - b.x0)
  return rects.map((r, i) => {
    const { path: _path, ...rest } = el
    return {
      ...rest,
      id: idOf(i),
      x: r1(el.x + (r.x0 / 100) * el.width),
      y: r1(el.y + (r.y0 / 100) * el.height),
      width: r1(((r.x1 - r.x0) / 100) * el.width),
      height: r1(((r.y1 - r.y0) / 100) * el.height),
    }
  })
}

/** replace an element in its group's list by others */
export function replaceIn(group, id, els) {
  const i = group.children.findIndex((c) => c.id === id)
  if (i < 0) throw new Error(`${group.id}: no child "${id}"`)
  group.children.splice(i, 1, ...els)
}

/** the children of a group whose ids match a pattern, in order */
export const kids = (group, re) => group.children.filter((c) => re.test(c.id)).map((c) => c.id)

/**
 * Give the first occurrence of `part` in a text its own run style (the extract keeps runs
 * that differ in family, weight or width only; a colour accent comes back here).
 */
export function accent(el, part, style) {
  const paras = el.paragraphs ?? el.text.split('\n').map((t) => ({ runs: [{ text: t }] }))
  for (const p of paras)
    for (let i = 0; i < p.runs.length; i++) {
      const r = p.runs[i]
      const at = r.text.indexOf(part)
      if (at < 0) continue
      const { text: s, ...base } = r
      const out = [
        ...(at ? [{ ...base, text: s.slice(0, at) }] : []),
        { ...base, ...style, text: part },
        ...(at + part.length < s.length ? [{ ...base, text: s.slice(at + part.length) }] : []),
      ]
      p.runs.splice(i, 1, ...out)
      el.paragraphs = paras
      return el
    }
  throw new Error(`${el.id}: no "${part}" to accent`)
}
