// SPDX-License-Identifier: MIT
// Joining a figure's shapes by style (docs/spec/svg-asset-library.md, 13, Joins keep the paint
// order): the video generators flatten a still library figure into one shape per paint to keep
// exports fast. A shape joins an earlier shape of its style only when nothing painted between
// them overlaps it, so the join never changes what shows: the flu-jabs grandmother's hair
// stays over her face and her cardigan's lapels over the cardigan. Plain JavaScript without
// imports, so the generators outside the repository can use it as it is.

const NUM = /-?\d*\.?\d+(?:e-?\d+)?/gi
const r2 = (v) => Math.round(v * 100) / 100

/** the paint of a shape that may join others (no motion, turn or clip), else null */
export function styleKey(s) {
  if (s.type !== 'shape' || !s.path || typeof (s.fill ?? '') !== 'string') return null
  if (s.animation || s.animations || s.time || s.rotation || s.clipShape) return null
  if (s.flipH || s.flipV) return null
  return JSON.stringify([
    s.fill,
    s.stroke,
    s.strokeWidth,
    s.opacity,
    s.fillRule,
    s.strokeCap,
    s.strokeJoin,
    s.strokeStyle,
    s.blend,
    s.deco,
  ])
}

/** a colour that lets what is under it show through */
const SEE_THROUGH = /^(?:#(?:[0-9a-f]{3}[0-9a-e]|[0-9a-f]{6}(?!ff)[0-9a-f]{2})$|rgba|hsla|transparent)/i

/**
 * whether overlapping pieces of a shape's paint show their overlap (translucent, blended,
 * even-odd or stroked in another colour), so pieces that overlap must stay apart
 */
function layered(s) {
  const stroked = (s.strokeWidth ?? 0) > 0 && s.stroke && s.stroke !== s.fill
  return (
    (s.opacity ?? 1) < 1 ||
    SEE_THROUGH.test(s.fill ?? '') ||
    (s.blend !== undefined && s.blend !== 'normal') ||
    s.fillRule === 'evenodd' ||
    Boolean(stroked)
  )
}

/** whether a shape may join these pieces of its paint: never over one of them when layered */
const joins = (items, k) => !layered(k) || !items.some((o) => overlaps(o, k))

/** a shape's path in its parent's units (the converter's M L Q C Z: every number pair a point) */
export function parentPath(s) {
  let i = 0
  return s.path.replace(NUM, (v) => {
    const out = i++ % 2 === 0 ? s.x + (+v / 100) * s.width : s.y + (+v / 100) * s.height
    return `${r2(out)}`
  })
}

export function ownPath(d, x, y, w, h) {
  let i = 0
  return d.replace(NUM, (v) => {
    const out = i++ % 2 === 0 ? ((+v - x) / w) * 100 : ((+v - y) / h) * 100
    return `${Math.round(out * 1000) / 1000}`
  })
}

/** shapes of one paint as one shape, painted where the first of them is */
export function mergeRun(run) {
  if (run.length === 1) return run[0]
  const ds = run.map(parentPath)
  let x0 = Infinity
  let y0 = Infinity
  let x1 = -Infinity
  let y1 = -Infinity
  for (const s of run) {
    x0 = Math.min(x0, s.x)
    y0 = Math.min(y0, s.y)
    x1 = Math.max(x1, s.x + s.width)
    y1 = Math.max(y1, s.y + s.height)
  }
  const w = Math.max(1, x1 - x0)
  const h = Math.max(1, y1 - y0)
  const out = {
    ...run[0],
    x: r2(x0),
    y: r2(y0),
    width: r2(w),
    height: r2(h),
    path: ownPath(ds.join(' '), x0, y0, w, h),
  }
  delete out.swatch
  return out
}

/** runs of consecutive shapes of one paint joined */
export function mergeChildren(kids) {
  const out = []
  let run = []
  let key = null
  const flush = () => {
    if (run.length) out.push(mergeRun(run))
    run = []
    key = null
  }
  for (const k of kids) {
    const sk = styleKey(k)
    if (sk && sk === key && joins(run, k)) {
      run.push(k)
      continue
    }
    flush()
    if (sk) {
      run = [k]
      key = sk
    } else out.push(k)
  }
  flush()
  return out
}

/** whether two elements' boxes (x, y, width, height, any stroke included) overlap */
function overlaps(a, b) {
  const pad = ((a.strokeWidth ?? 0) + (b.strokeWidth ?? 0)) / 2 + 0.5
  return (
    a.x - pad < b.x + b.width &&
    b.x - pad < a.x + a.width &&
    a.y - pad < b.y + b.height &&
    b.y - pad < a.y + a.height
  )
}

/**
 * every shape of one paint joined into as few shapes as the paint order allows: a shape joins
 * the latest earlier shape of its paint when nothing painted after that one overlaps it, else
 * it starts a new shape where it is. Everything else keeps its place.
 */
export function mergeAllByStyle(kids) {
  /** @type {{ key: string | null, items: any[] }[]} */
  const slots = []
  for (const k of kids) {
    const key = styleKey(k)
    let at = -1
    if (key)
      for (let i = slots.length - 1; i >= 0; i--) {
        if (slots[i].key === key) {
          if (joins(slots[i].items, k)) at = i
          break
        }
        if (slots[i].items.some((o) => overlaps(o, k))) break
      }
    if (at >= 0) slots[at].items.push(k)
    else slots.push({ key, items: [k] })
  }
  return slots.map((s) => (s.key ? mergeRun(s.items) : s.items[0]))
}
