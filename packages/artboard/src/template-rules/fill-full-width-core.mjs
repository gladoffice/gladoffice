// SPDX-License-Identifier: Apache-2.0
/**
 * A full-width section fills its parent (docs/spec/auto-layout.md, Full-width sections fill).
 *
 * In a website or app, an element in an auto-layout column that is exactly as wide as the
 * design (`width === doc.width`) and sized `fixed` stops growing past the design width,
 * while its `fill` siblings span a wide screen. Where `fill` cannot change the design-width
 * layout (the parent's content box is exactly the element's width, no side margins, a column
 * at every breakpoint that inherits the width) it should be `fill`.
 *
 * `fullWidthFindings(t)` lists every such element as `fill` (safe to change) or `skip` with a
 * reason; `applyFullWidth(text, findings)` edits the JSON text in place, touching only
 * `layout.width` (and, where a breakpoint relied on the inherited `fixed`, that breakpoint's
 * `layout.width`), so the rest of the file stays byte for byte.
 */

const KIND_OF_CATEGORY = { website: 'site', 'mobile-app': 'app' }
const EPS = 0.5

const sides = (box) => [box?.l ?? 0, box?.r ?? 0]
const hasSideMargin = (m) => sides(m).some((v) => Math.abs(v) > EPS)

/** the cascaded override at a breakpoint (layout/breakpoints.ts › overrideAt) */
function overrideAt(r, bp) {
  const chain = bp === 'tablet' ? [r?.tablet] : [r?.tablet, r?.phone]
  let out = {}
  for (const o of chain) {
    if (!o) continue
    out = {
      ...out,
      ...o,
      ...(o.layout || out.layout ? { layout: { ...out.layout, ...o.layout } } : {}),
      ...(o.autoLayout || out.autoLayout
        ? { autoLayout: { ...out.autoLayout, ...o.autoLayout } }
        : {}),
    }
  }
  return out
}

/**
 * What the change needs at the breakpoints: `{ pin }` names the breakpoint whose own
 * `layout.width` must say `fixed` to keep it as it was, `{ skip }` a reason not to change.
 */
function breakpointPlan(el, parent, kind) {
  const r = el.responsive
  if (kind === 'app') {
    // an app's tablet (600–1023 px) is wider than its 390 px design: fixed and fill differ
    const o = overrideAt(r, 'tablet')
    const inherits = o.layout?.width === undefined && !o.layout?.absolute && !o.hidden
    return inherits ? { pin: 'tablet' } : {}
  }
  // a site's tablet and phone are narrower than its design: a fixed design width is capped
  // at the parent's content box (max-width 100%), as fill would be, unless a breakpoint
  // gives it a width of its own, side margins, or a row for a parent
  let pin
  for (const bp of ['tablet', 'phone']) {
    const o = overrideAt(r, bp)
    if (o.layout?.width !== undefined || o.layout?.absolute || o.hidden) continue
    if (o.width !== undefined) {
      pin ??= r?.tablet?.width !== undefined ? 'tablet' : bp
      continue
    }
    if (pin) continue
    const margin = o.layout && 'margin' in o.layout ? o.layout.margin : el.layout?.margin
    if (hasSideMargin(margin)) return { skip: `${bp}-margins` }
    const dir =
      overrideAt(parent.responsive, bp).autoLayout?.direction ?? parent.autoLayout.direction
    if (dir !== 'column') return { skip: `${bp}-parent-row` }
  }
  return pin ? { pin } : {}
}

/** why a full-width fixed child of an auto-layout parent cannot become fill, or null */
function skipReason(el, parent, parentWidth) {
  const al = parent.autoLayout
  if (al.direction !== 'column') return 'parent-row'
  if (al.wrap) return 'parent-wrap'
  if (parent.type === 'group' && parent.layout?.width === 'hug') return 'parent-hug'
  if (el.layout.pin === 'stay') return 'pinned-stay'
  if (hasSideMargin(el.layout.margin)) return 'margins'
  const [pl, pr] = sides(al.padding)
  if (Math.abs(parentWidth - pl - pr - el.width) > EPS) return 'parent-padded'
  return null
}

/**
 * Every in-flow child of an auto-layout parent in a website or app whose `layout.width` is
 * `fixed` at the design width: `{ page, path, id, type, action: 'fill' | 'skip', reason?,
 * pin? }`. `path` is the key path from the template root to the element.
 */
export function fullWidthFindings(t) {
  const kind = t?.kind ?? KIND_OF_CATEGORY[t?.category]
  if (kind !== 'site') return []
  const out = []
  const walk = (parent, parentWidth, els, base, page) => {
    if (!Array.isArray(els)) return
    els.forEach((el, i) => {
      if (!el || typeof el !== 'object') return
      const path = [...base, i]
      if (
        parent.autoLayout &&
        !el.layout?.absolute &&
        el.layout?.width === 'fixed' &&
        Math.abs(el.width - t.width) <= EPS
      ) {
        const f = { page, path, id: el.id, type: el.type }
        const reason = skipReason(el, parent, parentWidth)
        const plan = reason ? {} : breakpointPlan(el, parent, kind)
        if (reason || plan.skip) Object.assign(f, { action: 'skip', reason: reason ?? plan.skip })
        else Object.assign(f, { action: 'fill' }, plan.pin ? { pin: plan.pin } : {})
        out.push(f)
      }
      if (el.type === 'group') walk(el, el.width, el.children, [...path, 'children'], page)
    })
  }
  ;(t.pages ?? []).forEach((p, pi) =>
    walk({ ...p, type: 'page' }, t.width, p.elements, ['pages', pi, 'elements'], p.id),
  )
  return out
}

// --- a JSON reader that keeps where every value is in the text ---

function parseWithSpans(text) {
  let i = 0
  const ws = () => {
    while (i < text.length && ' \t\n\r'.includes(text[i])) i++
  }
  const value = () => {
    ws()
    const start = i
    const c = text[i]
    if (c === '{') {
      i++
      const entries = []
      ws()
      if (text[i] === '}') return { kind: 'object', start, end: ++i, entries }
      for (;;) {
        ws()
        const keyStart = i
        const key = JSON.parse(text.slice(keyStart, skipString()))
        const keyEnd = i
        ws()
        i++ // :
        const node = value()
        entries.push({ key, keyStart, keyEnd, node })
        ws()
        if (text[i++] === '}') return { kind: 'object', start, end: i, entries }
      }
    }
    if (c === '[') {
      i++
      const items = []
      ws()
      if (text[i] === ']') return { kind: 'array', start, end: ++i, items }
      for (;;) {
        items.push(value())
        ws()
        if (text[i++] === ']') return { kind: 'array', start, end: i, items }
      }
    }
    if (c === '"') return { kind: 'scalar', start, end: skipString() }
    while (i < text.length && !',}] \t\n\r'.includes(text[i])) i++
    return { kind: 'scalar', start, end: i }
  }
  const skipString = () => {
    i++
    while (text[i] !== '"') i += text[i] === '\\' ? 2 : 1
    return ++i
  }
  return value()
}

const child = (node, key) =>
  node?.kind === 'object'
    ? node.entries.find((e) => e.key === key)?.node
    : node?.kind === 'array'
      ? node.items[key]
      : undefined

/** text that adds `"key": value` as the last entry of an object node, in its own style */
function appendEntry(text, obj, key, value) {
  const last = obj.entries.at(-1)
  if (!last) return { at: obj.start + 1, insert: `${JSON.stringify(key)}: ${value}` }
  const prevEnd = obj.entries.length > 1 ? obj.entries.at(-2).node.end : obj.start + 1
  // the whitespace before the last key (after its comma, or after the brace)
  const lead = text.slice(prevEnd, last.keyStart).replace(/^\s*,/, '')
  const colon = text.slice(last.keyEnd, last.node.start)
  return { at: last.node.end, insert: `,${lead}${JSON.stringify(key)}${colon}${value}` }
}

/**
 * Apply the `fill` findings to a template's JSON text: `layout.width` becomes `"fill"` and a
 * `pin` breakpoint gets `layout.width: "fixed"` (added in the override's own style).
 * Everything else in the text is left as it was.
 */
export function applyFullWidth(text, findings) {
  const root = parseWithSpans(text)
  const edits = []
  for (const f of findings) {
    if (f.action !== 'fill') continue
    const el = f.path.reduce(child, root)
    const width = child(child(el, 'layout'), 'width')
    if (!width || text.slice(width.start, width.end) !== '"fixed"')
      throw new Error(`${f.id}: layout.width is not "fixed" at its path`)
    edits.push({ at: width.start, end: width.end, insert: '"fill"' })
    if (!f.pin) continue
    const responsive = child(el, 'responsive')
    const override = child(responsive, f.pin)
    const layout = child(override, 'layout')
    if (layout) edits.push(appendEntry(text, layout, 'width', '"fixed"'))
    else if (override) edits.push(appendEntry(text, override, 'layout', '{"width": "fixed"}'))
    else if (responsive)
      edits.push(appendEntry(text, responsive, f.pin, '{"layout": {"width": "fixed"}}'))
    else
      edits.push(
        appendEntry(text, el, 'responsive', `{"${f.pin}": {"layout": {"width": "fixed"}}}`),
      )
  }
  edits.sort((a, b) => b.at - a.at)
  let out = text
  for (const e of edits) out = out.slice(0, e.at) + e.insert + out.slice(e.end ?? e.at)
  return out
}
