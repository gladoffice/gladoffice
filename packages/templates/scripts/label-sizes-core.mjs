// SPDX-License-Identifier: MIT
/**
 * Small labels beside a large value (TASTE.md, Type, Minimum sizes): a scan, never a fix.
 *
 * A label such as "Water" at 22 px in a 360 px box next to "280 mm" at 48 px has room to be
 * bigger. `scanTemplate(t)` finds every such label by geometry (no fonts); `finishLabel`
 * adds the measured text width and decides the class:
 *   A  a partner value, the same label style paired at least twice on the page, and room
 *   B  a partner value, but no room or no repetition
 *   C  every other small text (left alone; `scanTemplate` says why)
 * `applyProposals` writes the proposed size into a copy of the template, for before/after
 * renders. Text widths come from the caller (tools/label-sizes.mjs measures them with the
 * artboard's own measurer and the hosted faces), so this module is pure and unit-testable.
 *
 * Geometry is absolute page px: a group's children are relative to the group's top-left.
 */

/** the smallest comfortable label at a 1080 px short side; scaled by min(width, height) / 1080 */
const MIN_LABEL = 28
/** a value's size over the label's */
const VALUE_RATIO = 1.8
/** the longest value text, characters */
const VALUE_CHARS = 12
/** box width over the measured text width */
const ROOM_RATIO = 1.6
/** the proposed size is at least this many times the current one */
const GROW = 1.3
/** px of overlap that does not count (anti-aliasing, rounding) */
const EPS = 1

/** the roles a label may have; every other role is something else (eyebrow, caption, footer…) */
const LABEL_ROLES = new Set([undefined, 'label', 'stat-label', 'body', 'list'])
/** groups whose text is part of a picture of data or a picture */
const DATA_ROLES = new Set(['chart', 'table', 'icon', 'logo', 'qr', 'picture', 'video'])
/** a source line, credit or footnote marker */
const NOTE_START =
  /^\s*(source|sources|note|notes|credit|credits|photo|image|fig\.?|figure)\b\s*[:.]|^\s*[*†‡©]/i
/** a kicker or eyebrow written with separators */
const KICKER = /[·•|]/

/** the smallest size a text may keep on this template, px */
export const smallThreshold = (t) => (MIN_LABEL * Math.min(t.width, t.height)) / 1080
/** the size proposed for a label of `size` px on this template, whole px */
export const proposedSize = (t, size) => Math.round(Math.max(smallThreshold(t), GROW * size))

const count = (s, re) => (s.match(re) ?? []).length

/**
 * A short value: a number, with a currency sign, a percent sign or a short unit.
 * "280 mm", "78", "9.5 q", "₹1,150", "12%", "Q3"; not "Day 12", "Step 1" or "01 / Agenda".
 */
export function isValueText(text) {
  const s = String(text ?? '')
    .trim()
    .replace(/\s+/g, ' ')
  if (!s || [...s].length > VALUE_CHARS) return false
  const first = s.search(/\p{Nd}/u)
  if (first < 0) return false
  // at most one letter before the number (Q3, x2), at most four after it (units: mm, kWh, days)
  return count(s.slice(0, first), /\p{L}/gu) <= 1 && count(s.slice(first), /\p{L}/gu) <= 4
}

/** the ISO codes of the currencies ("DKK" under an amount is its unit, not a label) */
const CURRENCIES = new Set(Intl.supportedValuesOf('currency'))

/** a text that is a unit or a value itself, never a label: "mm", "kg", "q", "₹", "DKK" */
const unitLike = (text) => {
  const s = String(text ?? '').trim()
  return isValueText(s) || count(s, /\p{L}/gu) < 3 || CURRENCIES.has(s.toUpperCase())
}

/** the angle off upright, degrees, never over 180 */
const angle = (el) => {
  const a = (((el.rotation ?? 0) % 360) + 360) % 360
  return a > 180 ? 360 - a : a
}
/** a design's slight tilt (a card at 1.5°) still reads as upright; a quarter turn does not */
const TILT = 5
const turned = (el) => angle(el) > TILT

/**
 * Every drawn leaf of a page with its absolute box: `{ el, path, x, y, w, h, rot, skip, gx, gy }`
 * (`path` the indices from `page.elements`, `gx, gy` the origin of its group, `rot` under a
 * turn of more than `TILT` degrees, `skip` inside a chart, table, icon or picture group).
 * A tilted shape or picture is drawn by its bounding box; a text keeps its own box. Hidden
 * elements are left out.
 */
function flatten(page) {
  const out = []
  const walk = (els, gx, gy, rot, skip, path) => {
    els.forEach((el, i) => {
      if (!el || el.hidden) return
      const at = [...path, i]
      if (el.type === 'group') {
        walk(
          el.children ?? [],
          gx + el.x,
          gy + el.y,
          rot || turned(el),
          skip || DATA_ROLES.has(el.role),
          at,
        )
        return
      }
      const r = rot || turned(el)
      let { width: w, height: h } = el
      let x = gx + el.x
      let y = gy + el.y
      // a line has no thickness of its own; a rotated box is drawn by its bounding box
      if (el.type === 'line') {
        w = Math.max(w, 4)
        h = Math.max(h, 4)
      }
      if (angle(el) > 0.01 && el.type !== 'text') {
        const a = ((el.rotation ?? 0) * Math.PI) / 180
        const bw = Math.abs(w * Math.cos(a)) + Math.abs(h * Math.sin(a))
        const bh = Math.abs(w * Math.sin(a)) + Math.abs(h * Math.cos(a))
        x += (w - bw) / 2
        y += (h - bh) / 2
        w = bw
        h = bh
      }
      out.push({ el, path: at, x, y, w, h, rot: r, skip: skip || DATA_ROLES.has(el.role), gx, gy })
    })
  }
  walk(page.elements ?? [], 0, 0, false, false, [])
  return out
}

const inter = (a, b) => ({
  x: Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x),
  y: Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y),
})
const overlaps = (a, b) => {
  const i = inter(a, b)
  return i.x > EPS && i.y > EPS
}
const contains = (outer, inner) =>
  inner.x >= outer.x - EPS &&
  inner.y >= outer.y - EPS &&
  inner.x + inner.w <= outer.x + outer.w + EPS &&
  inner.y + inner.h <= outer.y + outer.h + EPS
const union = (a, b) => {
  const x = Math.min(a.x, b.x)
  const y = Math.min(a.y, b.y)
  return {
    x,
    y,
    w: Math.max(a.x + a.w, b.x + b.w) - x,
    h: Math.max(a.y + a.h, b.y + b.h) - y,
  }
}

/** why a small text is not a label candidate, or undefined when it may be one */
function notLabel(l) {
  const { el } = l
  const text = String(el.text ?? '').trim()
  if (!text) return 'empty'
  if (l.skip) return 'in a chart, table or picture'
  if (l.rot) return 'rotated'
  if (!LABEL_ROLES.has(el.role)) return `role ${el.role}`
  if (NOTE_START.test(text)) return 'source or footnote'
  if (KICKER.test(text) || [...text].length > 40 || text.split(/\s+/).length > 6)
    return 'kicker or sentence'
  if (unitLike(text)) return 'unit or value'
  return undefined
}

/** the other leaves that sit in `rect` (a gap to cross), not a shape that holds `pair` */
function between(leaves, rect, pair, skip) {
  return leaves.some((o) => !skip.has(o) && overlaps(o, rect) && !contains(o, pair))
}

/**
 * The value this label belongs to: the nearest text of `VALUE_RATIO` times its size or more
 * that is short and numeric, in the same row (centres within half the larger height, nothing
 * between) or stacked (50 % horizontal overlap, a vertical gap under 1.5 value heights).
 */
function partnerOf(label, values, leaves) {
  let best
  for (const v of values) {
    if (v.el.fontSize < VALUE_RATIO * label.el.fontSize) continue
    const skip = new Set([label, v])
    const pair = union(label, v)
    const hGap = Math.max(v.x - (label.x + label.w), label.x - (v.x + v.w))
    const rowOk =
      Math.abs(label.y + label.h / 2 - (v.y + v.h / 2)) <= 0.5 * Math.max(label.h, v.h) &&
      hGap >= -EPS &&
      (hGap <= EPS ||
        !between(
          leaves,
          {
            x: Math.min(label.x + label.w, v.x + v.w),
            y: label.y,
            w: hGap,
            h: label.h,
          },
          pair,
          skip,
        ))
    if (rowOk && (!best || hGap < best.dist)) {
      best = { value: v, kind: 'row', dist: Math.max(0, hGap) }
      continue
    }
    const ov = Math.min(label.x + label.w, v.x + v.w) - Math.max(label.x, v.x)
    const vGap = Math.max(v.y - (label.y + label.h), label.y - (v.y + v.h))
    if (
      ov >= 0.5 * Math.min(label.w, v.w) &&
      vGap < 1.5 * v.h &&
      vGap >= -0.5 * Math.min(label.h, v.h) &&
      (vGap <= EPS ||
        !between(
          leaves,
          {
            x: Math.max(label.x, v.x),
            y: Math.min(label.y + label.h, v.y + v.h),
            w: ov,
            h: vGap,
          },
          pair,
          skip,
        ))
    ) {
      const dist = Math.max(0, vGap)
      if (!best || dist < best.dist) best = { value: v, kind: 'stack', dist }
    }
  }
  return best
}

/**
 * The label's box at the proposed size: its height grown with the size, centred on the
 * value's centre in a row, anchored at the edge nearer the value when stacked. Width and left
 * edge stay.
 */
function grownBox(label, partner, ratio) {
  const h = label.h * ratio
  let y
  if (partner.kind === 'row') y = partner.value.y + partner.value.h / 2 - h / 2
  else y = label.y < partner.value.y ? label.y + label.h - h : label.y
  return { x: label.x, y, w: label.w, h }
}

/**
 * Whether the grown box runs into something new: another leaf it did not overlap before (or
 * overlaps more than before), or the edge of the shape that holds the label.
 */
function collisions(label, box, leaves) {
  const hit = []
  for (const o of leaves) {
    if (o === label) continue
    const was = inter(label, o)
    const now = inter(box, o)
    const heldBefore = contains(o, label)
    if (heldBefore) {
      // a card or background that holds it keeps holding it
      if (!contains(o, box)) hit.push(o.el.id)
      continue
    }
    if (now.x <= EPS || now.y <= EPS) continue
    const overlappedBefore = was.x > EPS && was.y > EPS
    if (!overlappedBefore || now.x - was.x > 2 || now.y - was.y > 2) hit.push(o.el.id)
  }
  return hit
}

/**
 * The geometry half of the scan for one template: `labels` (a small text with a value
 * partner, the class A or B candidates, widths still unmeasured) and `small` (every other
 * small text with the reason it was left alone).
 */
export function scanTemplate(t) {
  const limit = smallThreshold(t)
  const labels = []
  const small = []
  ;(t.pages ?? []).forEach((page, pi) => {
    const leaves = flatten(page)
    const texts = leaves.filter((l) => l.el.type === 'text')
    const values = texts.filter((l) => !l.rot && !l.skip && isValueText(l.el.text))
    const pageLabels = []
    for (const l of texts) {
      if (!(l.el.fontSize < limit)) continue
      const why = notLabel(l)
      const partner = why ? undefined : partnerOf(l, values, leaves)
      if (!partner) {
        small.push({
          page: pi,
          path: l.path,
          id: l.el.id,
          text: l.el.text,
          size: l.el.fontSize,
          why: why ?? 'no value beside it',
        })
        continue
      }
      const ratio = proposedSize(t, l.el.fontSize) / l.el.fontSize
      const box = grownBox(l, partner, ratio)
      pageLabels.push({
        page: pi,
        path: l.path,
        id: l.el.id,
        text: l.el.text,
        size: l.el.fontSize,
        family: l.el.fontFamily,
        pairing: partner.kind,
        partner: {
          id: partner.value.el.id,
          text: partner.value.el.text,
          size: partner.value.el.fontSize,
        },
        proposed: proposedSize(t, l.el.fontSize),
        boxW: l.w - ((l.el.insets?.l ?? 0) + (l.el.insets?.r ?? 0)),
        box: { x: l.x, y: l.y, w: l.w, h: l.h },
        grown: box,
        origin: { x: l.gx, y: l.gy },
        hits: collisions(l, box, leaves),
        el: l.el,
        /** how many labels of this style are paired on the page (set below) */
        repeated: 0,
      })
    }
    // the same style (font, size) paired at least twice on the page
    const styles = new Map()
    for (const p of pageLabels) {
      const key = `${p.family}|${p.size}`
      styles.set(key, (styles.get(key) ?? 0) + 1)
    }
    for (const p of pageLabels) p.repeated = styles.get(`${p.family}|${p.size}`)
    labels.push(...pageLabels)
  })
  return { labels, small }
}

/**
 * The element to measure for a label's natural width: the text alone on one line.
 * The scan and the measurer share this, so a width cache can key on it.
 */
export function measureSpec(label) {
  const spec = { ...label.el, x: 0, y: 0, rotation: 0, opacity: 1, wrap: true, autoHeight: false }
  for (const k of ['id', 'animation', 'animations', 'link', 'layout', 'responsive']) delete spec[k]
  return spec
}

/**
 * Adds the measured width and the class to a scanned label. Room means the box is at least
 * `ROOM_RATIO` times the text's width, the text at the proposed size still fits it on one
 * line, and the grown box meets nothing new.
 */
export function finishLabel(label, textWidth) {
  const grownWidth = (textWidth * label.proposed) / label.size
  const reasons = []
  if (label.repeated < 2) reasons.push('not repeated')
  if (!Number.isFinite(textWidth)) reasons.push('width not measured')
  else if (!(label.boxW >= ROOM_RATIO * textWidth)) reasons.push('box too tight')
  else if (grownWidth > label.boxW) reasons.push('wraps at the proposed size')
  if (label.hits.length) reasons.push(`grown box meets ${label.hits.slice(0, 3).join(', ')}`)
  return { ...label, textWidth, reasons, class: reasons.length ? 'B' : 'A' }
}

/**
 * Marks every finished label whose set (the same style paired on the same page, of one
 * template when `template` is given) is not all class A: `partial` is true on its A labels
 * when a sibling is B, so applying only the A labels would leave one stat label of a row at
 * the old size. Returns the same labels.
 */
export function markPartialSets(labels) {
  const sets = new Map()
  for (const l of labels) {
    const key = [l.template ?? '', l.page, l.family, l.size].join('|')
    sets.set(key, [...(sets.get(key) ?? []), l])
  }
  for (const set of sets.values()) {
    const mixed = set.some((l) => l.class === 'B') && set.some((l) => l.class === 'A')
    for (const l of set) l.partial = mixed && l.class === 'A'
  }
  return labels
}

/** the whole scan of a template with a width function: `{ labels (A and B), small (C) }` */
export function classifyTemplate(t, widthOf) {
  const { labels, small } = scanTemplate(t)
  return {
    labels: markPartialSets(labels.map((l) => finishLabel(l, widthOf(measureSpec(l))))),
    small,
  }
}

/**
 * A copy of the template with the labels' proposed sizes written in (height grown, y moved
 * as the grown box says); only for before/after renders, never saved.
 */
export function applyProposals(t, labels) {
  const copy = JSON.parse(JSON.stringify(t))
  for (const l of labels) {
    let list = copy.pages[l.page].elements
    let el
    for (const i of l.path) {
      el = list[i]
      list = el.children
    }
    el.fontSize = l.proposed
    el.height = Math.round(l.grown.h)
    el.y = Math.round(l.grown.y - l.origin.y)
  }
  return copy
}
