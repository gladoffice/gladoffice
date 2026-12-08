// SPDX-License-Identifier: MIT
/**
 * Small labels beside a large value (TASTE.md, Type, Minimum sizes): a scan, never a fix.
 *
 * A label such as "Water" at 22 px in a 360 px box next to "280 mm" at 48 px has room to be
 * bigger. Labels are decided as SETS: every text on a page with the same style (font, size,
 * weight, colour) that plays the label role grows to one size, or none does, so a row of
 * cards never differs from card to card.
 *
 * A text plays the label role when it is small and has the role `label` or `stat-label` (its
 * value: any larger short number beside it), or has a value beside it (a short number of at
 * least 1.8 times its size, in the same row or stacked). `scanTemplate(t)` builds the sets by
 * geometry (no fonts); `finishSet` adds the measured text widths and picks the size: the
 * largest whole px up to the proposal that every member fits (room, no new overlap, no wrap,
 * the value at least 1.4 times the new size). A set is
 *   A  when such a size exists, at least the page's floor and 1.15 times the current one, and
 *      at least two of its members have a value beside them
 *   B  when it has a value beside a member but no such size, or fewer than two paired members
 *   C  every other small text (left alone; `scanTemplate` says why)
 * `applyProposals` writes the sizes into a copy of the template, for before/after renders;
 * `proposalEdits` are the same values as edits of the file text (tools/label-sizes.mjs apply).
 * `floorPlan` is the floor pass: labels at the floor, values grown to 1.4 times it.
 * `labelSizeNotes` is the template validator's warning.
 * Text widths come from the caller (tools/label-sizes.mjs measures them with the artboard's
 * own measurer and the hosted faces), so this module is pure and unit-testable.
 *
 * Geometry is absolute page px: a group's children are relative to the group's top-left.
 */

/** the smallest comfortable label at a 1080 px short side; scaled by min(width, height) / 1080 */
const MIN_LABEL = 28
/** websites and mobile apps: the least label size in CSS px (AUTHORING.md, Web type scale), never scaled */
const WEB_MIN_LABEL = { website: 14, 'mobile-app': 13 }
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
export const smallThreshold = (t) =>
  WEB_MIN_LABEL[t.category] ?? (MIN_LABEL * Math.min(t.width, t.height)) / 1080
/**
 * the size proposed for a label of `size` px on this template, whole px: a page grows it by a
 * third at least (to the threshold when that is more), a website or app to the threshold itself
 */
export const proposedSize = (t, size) =>
  t.category in WEB_MIN_LABEL
    ? WEB_MIN_LABEL[t.category]
    : Math.round(Math.max(smallThreshold(t), GROW * size))
/**
 * the smallest size worth taking for a label of `size` px, whole px: the threshold, and on a
 * page also 1.15 times the size (a set that cannot reach the floor stays out of `apply`)
 */
const minimumSize = (t, size) =>
  t.category in WEB_MIN_LABEL
    ? WEB_MIN_LABEL[t.category]
    : Math.max(Math.round(smallThreshold(t)), Math.ceil(MIN_GROW * size - 1e-9))

/** texts of one style: one font, size, weight and colour */
const styleKey = (el) => [el.fontFamily, el.fontSize, el.fontWeight, el.color].join('|')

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
 * The value this label belongs to: the nearest text that is short and numeric and `ratio`
 * times its size or more (a text that says it is a label: any larger one), in the same row
 * (centres within half the larger height, nothing between) or stacked (50 % horizontal
 * overlap, a vertical gap under 1.5 value heights).
 */
function partnerOf(label, values, leaves, ratio) {
  let best
  for (const v of values) {
    if (ratio ? v.el.fontSize < ratio * label.el.fontSize : v.el.fontSize <= label.el.fontSize)
      continue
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
 * The member's box at size `s`: its height grown with the size, about its own centre (a label
 * keeps the place the designer gave it, whether it is centred on its value, on its baseline or
 * on nothing); a label stacked with its value is anchored at the edge nearer the value
 * instead. Width and left edge stay.
 */
function grownBox(m, s) {
  const h = (m.box.h * s) / m.size
  const stacked = m.partner?.kind === 'stack'
  let y = m.box.y + m.box.h / 2 - h / 2
  if (stacked) y = m.box.y < m.partner.box.y ? m.box.y + m.box.h - h : m.box.y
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
 * text with the reason it was left alone). `known` (`<page index>#<id>`) are texts to take as
 * labels whatever their role (tools/label-sizes.mjs floor --since: the labels an earlier pass grew).
 */
export function scanTemplate(t, { known } = /** @type {{ known?: Set<string> }} */ ({})) {
  // a size is whole px: 21 meets the 21.16 of an A4 page, as a label set at it is where a set settles
  const limit = Math.round(smallThreshold(t))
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
      const explicit = LABEL_ROLE.has(l.el.role) || !!known?.has(`${pi}#${l.el.id}`)
      const soft = explicit ? undefined : notLabelLike(l)
      if (soft) {
        leave(pi, l, soft)
        continue
      }
      const partner = partnerOf(l, values, leaves, explicit ? undefined : VALUE_RATIO)
      if (!partner && !explicit) {
        leave(pi, l, 'no value beside it')
        continue
      }
      const { el } = l
      const key = styleKey(el)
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
        minSize: minimumSize(t, size),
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
            path: partner.value.path,
            style: styleKey(partner.value.el),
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
 * What the sets change, as edits of the template's JSON text: `[{ path, value }]` with `path`
 * from the template root (keys and indexes), for every member at its set's `shown` size: the
 * font size, the height grown with it and the y that centres or anchors it as the grown box
 * says (inside the member's group).
 */
export function proposalEdits(sets) {
  return sets.flatMap((set) =>
    set.members.flatMap((m) => sizeEdits(set.page, m, set.shown, m.grown)),
  )
}

/** a text's font size, and its box's height and y (inside its group), as edits */
function sizeEdits(page, item, size, box) {
  const at = ['pages', page, 'elements']
  item.path.forEach((i, n) => {
    at.push(i)
    if (n < item.path.length - 1) at.push('children')
  })
  return [
    { path: [...at, 'fontSize'], value: size },
    { path: [...at, 'height'], value: Math.round(box.h) },
    { path: [...at, 'y'], value: Math.round(box.y - item.origin.y) },
  ]
}

/** a copy of the template with `edits` (`[{ path, value }]`) written in */
export function withEdits(t, edits) {
  const copy = JSON.parse(JSON.stringify(t))
  for (const { path, value } of edits) {
    let node = copy
    for (const key of path.slice(0, -1)) node = node[key]
    node[path[path.length - 1]] = value
  }
  return copy
}

/**
 * A copy of the template with the sets' sizes written in (proposalEdits); for before/after
 * renders, never saved: tools/label-sizes.mjs apply writes the same edits into the files.
 */
export const applyProposals = (t, sets) => withEdits(t, proposalEdits(sets))

/**
 * The floor pass (TASTE.md, Labels beside a value; owner decision 2026-12-07): every label of a
 * set at the page's floor, and every value beside one at least 1.4 times that, whole px. A value
 * grows with every short text of its style on the page ("3,5 Zimmer" or "Difficile" beside
 * "98 m²"), so a row of figures keeps one size; sets whose values share a style are one
 * cluster, kept or dropped together (tools/label-sizes.mjs floor renders each and drops the
 * ones that break the page). A cluster whose value is itself a label of another set (of
 * `allSets`, every set of the template when `sets` is a part) has a `conflict` and is not raised. Returns `[{ page, size, valueSize, conflict, labels, values,
 * edits }]`, `labels` and `values` as `{ id, text, was }` (a label also with its set's `style`).
 */
export function floorPlan(t, sets, allSets = sets) {
  const size = Math.round(smallThreshold(t))
  const valueSize = Math.ceil(VALUE_OVER_LABEL * size - 1e-9)
  const clusters = []
  for (const pi of new Set(sets.map((s) => s.page))) {
    const parts = []
    for (const set of sets.filter((s) => s.page === pi)) {
      const styles = new Set(
        set.members.filter((m) => m.partner?.size < valueSize).map((m) => m.partner.style),
      )
      const joined = parts.filter((p) => [...styles].some((k) => p.styles.has(k)))
      const part = {
        sets: [set, ...joined.flatMap((p) => p.sets)],
        styles: new Set([...styles, ...joined.flatMap((p) => [...p.styles])]),
      }
      parts.splice(0, parts.length, ...parts.filter((p) => !joined.includes(p)), part)
    }
    // a text that is a label of one set is never a value of another
    const labelIds = new Set(
      allSets.filter((s) => s.page === pi).flatMap((s) => s.members.map((m) => m.id)),
    )
    const texts = flatten(t.pages[pi]).filter(
      (l) => l.el.type === 'text' && !l.rot && !l.skip && !labelIds.has(l.el.id),
    )
    for (const { sets: mine, styles } of parts) {
      const members = mine.flatMap((s) => s.members.map((m) => ({ ...m, style: setStyle(s) })))
      const edits = members.flatMap((m) => sizeEdits(pi, m, size, grownBox(m, size)))
      // a short text of a value's style is one of the figures; a sentence of it is not
      const values = texts.filter(
        (v) =>
          styles.has(styleKey(v.el)) &&
          (isValueText(v.el.text) ||
            (!/\n/.test(v.el.text) && [...v.el.text].length <= 2 * VALUE_CHARS)),
      )
      // every value of a style grows the same way, so a row stays on one line: away from a
      // label stacked on one of them, else about its centre
      const anchor = new Map()
      for (const m of members)
        if (m.partner?.kind === 'stack' && !anchor.has(m.partner.style))
          anchor.set(m.partner.style, m.box.y < m.partner.box.y ? 'top' : 'bottom')
      for (const v of values) {
        const box = { x: v.x, y: v.y, w: v.w, h: (v.h * valueSize) / v.el.fontSize }
        const how = anchor.get(styleKey(v.el))
        if (!how) box.y = v.y + v.h / 2 - box.h / 2
        else if (how === 'bottom') box.y = v.y + v.h - box.h
        edits.push(...sizeEdits(pi, { path: v.path, origin: { y: v.gy } }, valueSize, box))
      }
      const torn = members.find((m) => labelIds.has(m.partner?.id) && m.partner.size < valueSize)
      clusters.push({
        page: pi,
        size,
        valueSize,
        // its value is a label of another set: both rules cannot hold
        conflict: torn && `the value of ${torn.id} is a label itself (${torn.partner.id})`,
        labels: members.map((m) => ({ id: m.id, text: m.text, was: m.size, style: m.style })),
        values: values.map((v) => ({ id: v.el.id, text: v.el.text, was: v.el.fontSize })),
        edits,
      })
    }
  }
  return clusters
}

/** web text has its own scale (AUTHORING.md, Web type scale) */
const WEB_CATEGORIES = new Set(['website', 'mobile-app'])

/** a label set's style but its size: font, weight and colour */
export const setStyle = (set) => [set.family, set.weight, set.color].join('|')

/** whether `accepted` (tools/accepted-label-sizes.json) lists the set: template, page, size, style */
const isAccepted = (accepted, t, set) =>
  accepted.some(
    (a) =>
      a.template === t.id &&
      a.page === set.page + 1 &&
      a.size === set.size &&
      a.style === setStyle(set),
  )

/**
 * The template validator's warnings for the labels of a template (never a website or mobile
 * app): one `label-size` line for each set of same-style labels that has a value beside it and
 * is smaller than 28 px scaled to the page, unless `accepted` lists it. A warning, never an
 * error: the geometry decides, no text is measured. The rule is in TASTE.md (Type, Labels
 * beside a value).
 */
export function labelSizeNotes(t, accepted = []) {
  if (WEB_CATEGORIES.has(t.category)) return []
  if (!Array.isArray(t.pages) || !(t.width > 0) || !(t.height > 0)) return []
  const need = Math.round(smallThreshold(t))
  let sets
  try {
    ;({ sets } = scanTemplate(t))
  } catch {
    // a template too broken to read is the validator's other errors' business
    return []
  }
  return sets
    .filter((set) => set.members.some((m) => m.partner) && !isAccepted(accepted, t, set))
    .map((set) => {
      const sizes = [...new Set(set.members.filter((m) => m.partner).map((m) => m.partner.size))]
      const ids = set.members.map((m) => m.id)
      const shown =
        ids.length > 4 ? `${ids.slice(0, 4).join(', ')} and ${ids.length - 4} more` : ids.join(', ')
      return (
        `label-size: page ${set.page + 1}: ${ids.length} label${ids.length === 1 ? '' : 's'} at ${set.size} px (${shown}) ` +
        `beside a value of ${sizes.join(', ')} px; a label beside its value is at least ${need} px ` +
        `(28 × the short side / 1080) and the value at least 1.4 times the label, and labels of one ` +
        `style share one size (node tools/label-sizes.mjs floor --out ../tmp/labels --ids ${t.id})`
      )
    })
}
