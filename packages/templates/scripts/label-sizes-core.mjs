// SPDX-License-Identifier: MIT
/**
 * Small labels beside a large value (TASTE.md, Type, Minimum sizes): a scan, never a fix.
 *
 * A label such as "Water" at 22 px in a 360 px box next to "280 mm" at 48 px has room to be
 * bigger. Labels are decided as SETS: every text on a page with the same style (font, size,
 * weight, colour) that plays the label role grows to one size, or none does, so a row of
 * cards never differs from card to card.
 *
 * A text plays the label role when it is small and has the role `label` or `stat-label`, or
 * has a value beside it (a short number of at least 1.8 times its size, in the same row or
 * stacked). `scanTemplate(t)` builds the sets by geometry (no fonts); `finishSet` adds the
 * measured text widths and picks the size: the largest whole px up to the proposal that every
 * member fits (room, no new overlap, no wrap, the value at least 1.4 times the new size). A set
 * is
 *   A  when such a size exists, at least 1.15 times the current one, and at least two of its
 *      members have a value beside them
 *   B  when it has a value beside a member but no such size, or fewer than two paired members
 *   C  every other small text (left alone; `scanTemplate` says why)
 * `applyProposals` writes the sizes into a copy of the template, for before/after renders.
 * Text widths come from the caller (tools/label-sizes.mjs measures them with the artboard's
 * own measurer and the hosted faces), so this module is pure and unit-testable.
 *
 * Geometry is absolute page px: a group's children are relative to the group's top-left.
 */

/** the smallest comfortable label at a 1080 px short side; scaled by min(width, height) / 1080 */
const MIN_LABEL = 28
/** a value's size over the label's, to count as its value */
const VALUE_RATIO = 1.8
/** the longest value text, characters */
const VALUE_CHARS = 12
/** the proposal is at least this many times the current size */
const GROW = 1.3
/** a set that cannot grow by at least this factor stays as it is */
const MIN_GROW = 1.15
/** box width over the text's width at the new size */
const ROOM = 1.2
/** the value stays at least this many times the label's new size */
const VALUE_OVER_LABEL = 1.4
/** px of overlap that does not count (anti-aliasing, rounding) */
const EPS = 1

/** the roles a label may have; every other role is something else (eyebrow, caption, footer…) */
const LABEL_ROLES = new Set([undefined, 'label', 'stat-label', 'body', 'list'])
/** the roles that say "label" themselves: such a text is in its set with no value beside it */
const LABEL_ROLE = new Set(['label', 'stat-label'])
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
/** the smallest size worth taking for a label of `size` px, whole px */
const minimumSize = (size) => Math.ceil(MIN_GROW * size - 1e-9)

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

/** why a small text can never be a label, or undefined */
function neverLabel(l) {
  const { el } = l
  const text = String(el.text ?? '').trim()
  if (!text) return 'empty'
  if (l.skip) return 'in a chart, table or picture'
  if (l.rot) return 'rotated'
  if (!LABEL_ROLES.has(el.role)) return `role ${el.role}`
  if (NOTE_START.test(text)) return 'source or footnote'
  // a currency code over an amount is its unit, whatever role the text has
  if (CURRENCIES.has(text.toUpperCase())) return 'unit or value'
  return undefined
}

/** why a small text with no label role of its own is not a label, or undefined */
function notLabelLike(l) {
  const text = String(l.el.text ?? '').trim()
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
 * The member's box at size `s`: its height grown with the size, centred on the value's centre
 * in a row, anchored at the edge nearer the value when stacked, kept centred when it has no
 * value. Width and left edge stay.
 */
function grownBox(m, s) {
  const h = (m.box.h * s) / m.size
  let y
  if (!m.partner) y = m.box.y + m.box.h / 2 - h / 2
  else if (m.partner.kind === 'row') y = m.partner.box.y + m.partner.box.h / 2 - h / 2
  else y = m.box.y < m.partner.box.y ? m.box.y + m.box.h - h : m.box.y
  return { x: m.box.x, y, w: m.box.w, h }
}

/**
 * What the grown box of `m` runs into that is new: a leaf it did not overlap before (or
 * overlaps more than before), the edge of the shape that holds the label, or the grown box
 * of another member of its set.
 */
function collisions(m, box, leaves, members, grown) {
  const hit = []
  const mine = new Set(members.map((o) => o.leaf))
  for (const o of leaves) {
    if (o === m.leaf || mine.has(o)) continue
    const was = inter(m.box, o)
    const now = inter(box, o)
    if (contains(o, m.box)) {
      // a card or background that holds it keeps holding it
      if (!contains(o, box)) hit.push(o.el.id)
      continue
    }
    if (now.x <= EPS || now.y <= EPS) continue
    const overlappedBefore = was.x > EPS && was.y > EPS
    if (!overlappedBefore || now.x - was.x > 2 || now.y - was.y > 2) hit.push(o.el.id)
  }
  members.forEach((o, i) => {
    if (o === m) return
    const now = inter(box, grown[i])
    if (now.x <= EPS || now.y <= EPS) return
    const was = inter(m.box, o.box)
    const overlappedBefore = was.x > EPS && was.y > EPS
    if (!overlappedBefore || now.x - was.x > 2 || now.y - was.y > 2) hit.push(o.id)
  })
  return hit
}

/**
 * The geometry half of the scan for one template: `sets` (the label sets with at least one
 * member that has a value beside it; widths still unmeasured) and `small` (every other small
 * text with the reason it was left alone).
 */
export function scanTemplate(t) {
  const limit = smallThreshold(t)
  const sets = []
  const small = []
  const leave = (page, l, why) =>
    small.push({ page, path: l.path, id: l.el.id, text: l.el.text, size: l.el.fontSize, why })
  ;(t.pages ?? []).forEach((page, pi) => {
    const leaves = flatten(page)
    const texts = leaves.filter((l) => l.el.type === 'text')
    const values = texts.filter((l) => !l.rot && !l.skip && isValueText(l.el.text))
    const byStyle = new Map()
    for (const l of texts) {
      if (!(l.el.fontSize < limit)) continue
      const never = neverLabel(l)
      if (never) {
        leave(pi, l, never)
        continue
      }
      const explicit = LABEL_ROLE.has(l.el.role)
      const soft = explicit ? undefined : notLabelLike(l)
      if (soft) {
        leave(pi, l, soft)
        continue
      }
      const partner = partnerOf(l, values, leaves)
      if (!partner && !explicit) {
        leave(pi, l, 'no value beside it')
        continue
      }
      const { el } = l
      const key = [el.fontFamily, el.fontSize, el.fontWeight, el.color].join('|')
      byStyle.set(key, [...(byStyle.get(key) ?? []), { l, partner }])
    }
    for (const group of byStyle.values()) {
      if (!group.some((c) => c.partner)) {
        for (const { l } of group) leave(pi, l, 'label role, no value beside its set')
        continue
      }
      const el0 = group[0].l.el
      const size = el0.fontSize
      const set = {
        page: pi,
        family: el0.fontFamily,
        size,
        weight: el0.fontWeight,
        color: el0.color,
        proposed: proposedSize(t, size),
        minSize: minimumSize(size),
        members: group.map(({ l, partner }) => ({
          path: l.path,
          id: l.el.id,
          text: l.el.text,
          role: l.el.role,
          size,
          box: { x: l.x, y: l.y, w: l.w, h: l.h },
          origin: { x: l.gx, y: l.gy },
          boxW: l.w - ((l.el.insets?.l ?? 0) + (l.el.insets?.r ?? 0)),
          partner: partner && {
            id: partner.value.el.id,
            text: partner.value.el.text,
            size: partner.value.el.fontSize,
            kind: partner.kind,
            box: { x: partner.value.x, y: partner.value.y, w: partner.value.w, h: partner.value.h },
          },
          leaf: l,
          el: l.el,
          /** what its grown box meets, by size (whole px from `minSize` to `proposed`) */
          hitsAt: {},
        })),
      }
      for (let s = set.minSize; s <= set.proposed; s++) {
        const grown = set.members.map((m) => grownBox(m, s))
        set.members.forEach((m, i) => {
          m.hitsAt[s] = collisions(m, grown[i], leaves, set.members, grown)
        })
      }
      sets.push(set)
    }
  })
  // the leaves are only for the geometry above
  for (const set of sets) for (const m of set.members) delete m.leaf
  return { sets, small }
}

/**
 * The element to measure for a member's natural width: the text alone on one line.
 * The scan and the measurer share this, so a width cache can key on it.
 */
export function measureSpec(member) {
  const spec = { ...member.el, x: 0, y: 0, rotation: 0, opacity: 1, wrap: true, autoHeight: false }
  for (const k of ['id', 'animation', 'animations', 'link', 'layout', 'responsive']) delete spec[k]
  return spec
}

/** what keeps a member from size `s`, or undefined: `{ kind, detail }` */
function failAt(m, s) {
  if (!Number.isFinite(m.textWidth)) return { kind: 'width not measured', detail: m.id }
  if (m.partner && m.partner.size < VALUE_OVER_LABEL * s - 1e-9)
    return { kind: 'value too close in size', detail: `${m.id}: ${m.partner.size} px value` }
  if (m.boxW < ROOM * m.textWidth * (s / m.size))
    return { kind: 'box too tight', detail: `${m.id}: ${Math.round(m.boxW)} px box` }
  const hits = m.hitsAt[s] ?? []
  if (hits.length)
    return {
      kind: 'grown box meets another element',
      detail: `${m.id}: ${hits.slice(0, 3).join(', ')}`,
    }
  return undefined
}

/**
 * Adds the measured widths and the class to a scanned set: the largest whole px size from the
 * proposal down to 1.15 times the current one that every member fits. `size` is that size
 * (undefined when none fits), `shown` the size a render draws (the fitting one, else the
 * proposal held under the value-size limit and at least the smallest worth taking), `reasons`
 * the kinds of failure of a B set (`failures` has the members).
 */
export function finishSet(set, widthOf) {
  const members = set.members.map((m) => ({ ...m, textWidth: widthOf(measureSpec(m)) }))
  const paired = members.filter((m) => m.partner).length
  let size
  for (let s = set.proposed; s >= set.minSize && size === undefined; s--)
    if (!members.some((m) => failAt(m, s))) size = s
  const failures =
    size === undefined ? members.map((m) => failAt(m, set.minSize)).filter((f) => f) : []
  const reasons = [...new Set(failures.map((f) => f.kind))]
  if (paired < 2) reasons.push('fewer than two labels with a value beside them')
  const cap = Math.min(
    set.proposed,
    ...members
      .filter((m) => m.partner)
      .map((m) => Math.floor(m.partner.size / VALUE_OVER_LABEL + 1e-9)),
  )
  const shown = size ?? Math.max(set.minSize, Math.min(set.proposed, cap))
  return {
    ...set,
    members: members.map((m) => ({ ...m, grown: grownBox(m, shown) })),
    paired,
    class: reasons.length ? 'B' : 'A',
    size,
    shown,
    reasons,
    failures,
  }
}

/**
 * The set drawn at `size` (whole px) instead of its own: every member's grown box follows.
 * For a render that shows a size the scan found, or the size a B set would need.
 */
export function withSize(set, size) {
  return {
    ...set,
    shown: size,
    members: set.members.map((m) => ({ ...m, grown: grownBox(m, size) })),
  }
}

/** the whole scan of a template with a width function: `{ sets (A and B), small (C) }` */
export function classifyTemplate(t, widthOf) {
  const { sets, small } = scanTemplate(t)
  return { sets: sets.map((s) => finishSet(s, widthOf)), small }
}

/**
 * A copy of the template with the sets' sizes written in (every member at the set's `shown`
 * size, height grown, y moved as the grown box says); only for before/after renders, never
 * saved.
 */
export function applyProposals(t, sets) {
  const copy = JSON.parse(JSON.stringify(t))
  for (const set of sets)
    for (const m of set.members) {
      let list = copy.pages[set.page].elements
      let el
      for (const i of m.path) {
        el = list[i]
        list = el.children
      }
      el.fontSize = set.shown
      el.height = Math.round(m.grown.h)
      el.y = Math.round(m.grown.y - m.origin.y)
    }
  return copy
}
