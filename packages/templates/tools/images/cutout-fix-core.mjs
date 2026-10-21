// SPDX-License-Identifier: MIT
/**
 * Fixing the catalogue's cut-out candidates in bulk (IMAGES.md, Cut-outs): the pure parts of
 * tools/images/cutout-fix.mjs. Which pictures, rings and backings, the element edits, the
 * checks that skip a picture, and the edits of a template's text.
 */
import { deleteAt, setAt, valueAt } from '../lib/json-text-edit.mjs'
import { deltaE, hexToLab, placeObject } from './cutout-core.mjs'

export const LIMITS = {
  /** share of the object that may lie off the page */
  offPage: 0.03,
  /** share of a text box the object may newly cover */
  textCover: 0.03,
  /** share of the object that may have been hidden before (outside the old circle) */
  revealed: 0.4,
  /** share of the old circle the cut-out may drop although it is not ground */
  dropped: 0.12,
  /** the model's object: share of the picture it must cover, at least and at most */
  objectMin: 0.01,
  objectMax: 0.9,
  /** trim margin, a share of the picture's longer side */
  margin: 0.02,
  /** a side the object runs into: share of that side opaque; the fade's share */
  cutSide: 0.02,
  fade: 0.1,
  /** rings: centre within this share of the picture's longer side, size ratio min–max */
  ringCentre: 0.3,
  ringMin: 0.8,
  ringMax: 1.5,
  /** backings: size ratio min–max, share of the backing inside the picture's box */
  backingMin: 0.8,
  backingMax: 1.2,
  backingInside: 0.85,
  /** near-ground: share of the picture's box a see-through shape above it may cover */
  overlay: 0.1,
}

/** library subjects of patterns and textures: no object to cut out */
export const PATTERN_SUBJECTS = /^abstract\//

const r4 = (v) => Math.round(v * 10000) / 10000

/** a picture cut to a circle or an ellipse (a known mask wins over `radius`) */
export function circleMasked(el) {
  if (el.mask) return el.mask === 'circle' || el.mask === 'ellipse'
  return el.radius === 'circle'
}

/** a picture cut to any shape */
export const shaped = (el) => !!el.mask || el.radius === 'circle'

/**
 * A page's elements, groups' children included, each with its page box, its path in the
 * template and whether it or a group around it is rotated.
 */
export function flattenPage(page, pageIndex) {
  const out = []
  const walk = (els, base, dx, dy, rotated) => {
    ;(els ?? []).forEach((el, i) => {
      const path = [...base, i]
      const turned = rotated || !!el.rotation
      const item = {
        el,
        path,
        x: el.x + dx,
        y: el.y + dy,
        width: el.width,
        height: el.height,
        parent: { x: dx, y: dy },
        rotated: turned,
      }
      out.push(item)
      if (el.children) walk(el.children, [...path, 'children'], item.x, item.y, turned)
    })
  }
  walk(page.elements, ['pages', pageIndex, 'elements'], 0, 0, false)
  return out
}

/** circle and ellipse shapes without a role centred on the picture, of about its size */
export function ringsAround(pic, flat, limits = LIMITS) {
  const cx = pic.x + pic.width / 2
  const cy = pic.y + pic.height / 2
  const size = Math.max(pic.width, pic.height)
  return flat.filter((f) => {
    const e = f.el
    if (f === pic || e.type !== 'shape' || e.role) return false
    if (e.shapeId !== 'circle' && e.shapeId !== 'ellipse') return false
    const off = Math.hypot(f.x + f.width / 2 - cx, f.y + f.height / 2 - cy)
    const rw = f.width / pic.width
    const rh = f.height / pic.height
    return (
      off <= limits.ringCentre * size &&
      rw >= limits.ringMin &&
      rw <= limits.ringMax &&
      rh >= limits.ringMin &&
      rh <= limits.ringMax
    )
  })
}

/** the area of the overlap of two boxes */
function overlap(a, b) {
  const w = Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x)
  const h = Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y)
  return w > 0 && h > 0 ? w * h : 0
}

const SOLID = /^#[0-9a-f]{6}$/i
const NO_FILL = new Set(['none', 'transparent'])

/**
 * Rectangles without a role below the picture, of about its size and lying almost wholly
 * inside its box: the picture hid them; around a cut-out they would show.
 */
export function backingsBehind(pic, flat, limits = LIMITS) {
  const at = flat.indexOf(pic)
  return flat.slice(0, at).filter((f) => {
    const e = f.el
    if (e.type !== 'shape' || e.role || e.children) return false
    if (e.shapeId !== 'rect' && e.shapeId !== 'rounded-rect') return false
    const rw = f.width / pic.width
    const rh = f.height / pic.height
    if (rw < limits.backingMin || rw > limits.backingMax) return false
    if (rh < limits.backingMin || rh > limits.backingMax) return false
    return overlap(f, pic) >= limits.backingInside * f.width * f.height
  })
}

/**
 * Why a near-ground picture cannot become a cut-out in its page, or null: a see-through
 * shape above it (not an opaque solid fill) covering `limits.overlay` of its box, or a text
 * box below it that it covers.
 */
export function nearGroundProblem(pic, flat, limits = LIMITS) {
  const at = flat.indexOf(pic)
  const area = pic.width * pic.height
  for (const f of flat.slice(at + 1)) {
    const e = f.el
    if (e.type !== 'shape' || e.fill === undefined || NO_FILL.has(e.fill)) continue
    const opaque = (e.opacity ?? 1) >= 0.95 && typeof e.fill === 'string' && SOLID.test(e.fill)
    if (!opaque && overlap(f, pic) >= limits.overlay * area)
      return `a see-through shape ${e.id} over the picture would show as a rectangle`
  }
  for (const f of flat.slice(0, at))
    if (f.el.type === 'text' && overlap(f, pic) > 0)
      return `text ${f.el.id} under the picture would show`
  return null
}

/**
 * Why a flagged picture is left alone, or null; `subject` is its library subject, `scenes`
 * matches the subjects whose circle is the design (or that are no object on a ground) and
 * `patterns` the patterns and textures.
 * @param {any} pic
 * @param {string} check
 * @param {{ subject?: string, scenes?: RegExp, patterns?: RegExp }} [options]
 */
export function pictureProblem(pic, check, { subject = '', scenes, patterns } = {}) {
  const el = pic.el
  if (pic.rotated) return 'rotated'
  if (el.flipH || el.flipV) return 'flipped'
  if (el.stretch) return 'stretch crop'
  if (check === 'near-ground') {
    if (shaped(el)) return `a shaped picture (${el.mask ?? `radius ${el.radius}`})`
    if (scenes?.test(subject)) return `scene subject (${subject})`
    if (patterns?.test(subject)) return `a pattern or texture (${subject}), not an object`
  }
  if (check === 'masked-object') {
    if (!circleMasked(el)) return `not a circle or ellipse (${el.mask ?? `radius ${el.radius}`})`
    if (scenes?.test(subject)) return `scene subject (${subject}): the circle is the design`
  }
  if (check === 'circled-cutout' && el.mask && !circleMasked(el))
    return `not a circle mask (${el.mask})`
  return null
}

/** the crop (cover fit) that shows just the region {x0, y0, x1, y1} (fractions) of a picture */
export function regionCrop(region) {
  const fw = region.x1 - region.x0
  const fh = region.y1 - region.y0
  const at = (start, share) =>
    share < 0.9999 ? r4(Math.min(1, Math.max(0, start / (1 - share)))) : 0.5
  return { cropX: at(region.x0, fw), cropY: at(region.y0, fh), cropScale: r4(1 / Math.max(fw, fh)) }
}

/** the box in the parent's coordinates, whole pixels */
const local = (box, parent) => ({
  x: Math.round(box.x - parent.x),
  y: Math.round(box.y - parent.y),
  width: Math.max(1, Math.round(box.width)),
  height: Math.max(1, Math.round(box.height)),
})

/** keys every fixed picture loses */
const UNSET = ['mask', 'borderColor', 'borderWidth']

/**
 * A transparent picture out of its circle: the same picture, its box shrunk to the kept part
 * (`keep`, pixels of the picture imgW × imgH) where and as large as it showed it.
 * Returns the element edit and the object's box on the page.
 */
export function circledEdit(pic, keep, imgW, imgH) {
  const el = pic.el
  const placed = placeObject({ ...el, x: pic.x, y: pic.y }, keep, imgW, imgH)
  const crop = regionCrop({
    x0: keep.x / imgW,
    y0: keep.y / imgH,
    x1: (keep.x + keep.width) / imgW,
    y1: (keep.y + keep.height) / imgH,
  })
  /** @type {Record<string, any>} */
  const set = { ...local(placed, pic.parent), ...crop }
  if ('radius' in el) set.radius = 0
  if (!el.naturalAspect) set.naturalAspect = r4(imgW / imgH)
  return { set, unset: UNSET.filter((k) => k in el), box: placed }
}

/** one soft shadow straight below a photographed cut-out, by its height */
export function shadowFor(height) {
  return {
    x: 0,
    y: Math.max(2, Math.round(height * 0.025)),
    blur: Math.max(4, Math.round(height * 0.05)),
    color: 'rgba(0,0,0,0.28)',
  }
}

/**
 * A masked picture replaced by its cut-out (`name`, the part `keep` of the original
 * imgW × imgH) where the object showed. `photo`: the asset is a photograph.
 */
export function maskedEdit(pic, { name, keep, imgW, imgH, photo }) {
  const el = pic.el
  const placed = placeObject({ ...el, x: pic.x, y: pic.y }, keep, imgW, imgH)
  /** @type {Record<string, any>} */
  const set = {
    ...local(placed, pic.parent),
    src: `asset:${name}`,
    naturalAspect: r4(keep.width / keep.height),
    cropX: 0.5,
    cropY: 0.5,
    cropScale: 1,
  }
  if ('radius' in el) set.radius = 0
  if (photo && !el.shadow) set.shadow = shadowFor(placed.height)
  return { set, unset: UNSET.filter((k) => k in el), box: placed }
}

/** the alpha (0–255) of a grid at fractions u, v of it */
function alphaAt(grid, u, v) {
  const i = Math.min(grid.width - 1, Math.max(0, Math.floor(u * grid.width)))
  const j = Math.min(grid.height - 1, Math.max(0, Math.floor(v * grid.height)))
  return grid.data[j * grid.width + i]
}

const inside = (b, x, y) => x >= b.x && x <= b.x + b.width && y >= b.y && y <= b.y + b.height

/**
 * How the object fares in its new place. `grid` is the alpha of what the new element shows
 * (its whole box `box`, page coordinates); `old` is the element's old page box, whether a
 * circle cut it (`ellipse`) and whether it was opaque all over (`ground`: a picture with its
 * ground; else only the object showed). `texts` are text boxes on the page.
 * Returns the shares of the object off the page and hidden before, and the text box the
 * object newly covers most (its id and the share of its area).
 */
export function assessPlacement({ grid, box, old, texts, pageWidth, pageHeight }) {
  const oldShows = (x, y) => {
    if (!inside(old, x, y)) return false
    if (!old.ellipse) return true
    const dx = (x - old.x - old.width / 2) / (old.width / 2)
    const dy = (y - old.y - old.height / 2) / (old.height / 2)
    return dx * dx + dy * dy <= 1
  }
  const opaqueAt = (x, y) =>
    inside(box, x, y) && alphaAt(grid, (x - box.x) / box.width, (y - box.y) / box.height) >= 128
  let object = 0
  let off = 0
  let hidden = 0
  for (let j = 0; j < grid.height; j++)
    for (let i = 0; i < grid.width; i++) {
      if (grid.data[j * grid.width + i] < 128) continue
      object++
      const x = box.x + ((i + 0.5) / grid.width) * box.width
      const y = box.y + ((j + 0.5) / grid.height) * box.height
      if (x < 0 || y < 0 || x > pageWidth || y > pageHeight) off++
      if (!oldShows(x, y)) hidden++
    }
  let text = { id: null, share: 0 }
  for (const t of texts) {
    if (t.x > box.x + box.width || t.x + t.width < box.x) continue
    if (t.y > box.y + box.height || t.y + t.height < box.y) continue
    const n = 24
    let added = 0
    for (let j = 0; j < n; j++)
      for (let i = 0; i < n; i++) {
        const x = t.x + ((i + 0.5) / n) * t.width
        const y = t.y + ((j + 0.5) / n) * t.height
        if (opaqueAt(x, y) && !(oldShows(x, y) && (old.ground || opaqueAt(x, y)))) added++
      }
    if (added / (n * n) > text.share) text = { id: t.id, share: r4(added / (n * n)) }
  }
  return {
    object,
    offPage: object ? r4(off / object) : 0,
    revealed: object ? r4(hidden / object) : 0,
    text,
  }
}

/** why the assessed placement is skipped, or null */
export function placementProblem(a, limits = LIMITS) {
  if (!a.object) return 'no object'
  if (a.offPage > limits.offPage)
    return `${Math.round(a.offPage * 100)} % of the object off the page`
  if (a.text.share >= limits.textCover)
    return `newly covers ${Math.round(a.text.share * 100)} % of text ${a.text.id}`
  if (a.revealed > limits.revealed)
    return `${Math.round(a.revealed * 100)} % of the object was hidden (the circle showed a detail)`
  if ((a.dropped ?? 0) > limits.dropped)
    return `the cut-out drops ${Math.round(a.dropped * 100)} % of what the picture showed that is not ground`
  return null
}

/** sRGB 0–255 → CIE L*a*b* (D65) */
function rgbLab(r, g, b) {
  const hex = `#${[r, g, b].map((v) => v.toString(16).padStart(2, '0')).join('')}`
  return hexToLab(hex)
}

/**
 * The share of the old circle (or box) the cut-out drops although it is not ground: pixels
 * the model left transparent (alpha < 32) whose colour is more than ΔE 20 from the median
 * colour of the dropped rim. `rgba` is the model's result at the original's size (the
 * dropped pixels keep the original colours), `region` the part of the picture the element
 * showed (fractions), `ellipse` whether a circle cut it.
 */
export function droppedContent(rgba, width, height, region, ellipse) {
  const x0 = Math.floor(region.x0 * width)
  const y0 = Math.floor(region.y0 * height)
  const w = Math.max(1, Math.round((region.x1 - region.x0) * width))
  const h = Math.max(1, Math.round((region.y1 - region.y0) * height))
  const step = Math.max(1, Math.ceil(Math.max(w, h) / 160))
  const rim = []
  const dropped = []
  let inner = 0
  for (let y = y0; y < Math.min(height, y0 + h); y += step)
    for (let x = x0; x < Math.min(width, x0 + w); x += step) {
      const dx = (x + 0.5 - x0 - w / 2) / (w / 2)
      const dy = (y + 0.5 - y0 - h / 2) / (h / 2)
      const d = ellipse ? Math.hypot(dx, dy) : Math.max(Math.abs(dx), Math.abs(dy))
      if (d > 1) continue
      const i = (y * width + x) * 4
      const lab = rgba[i + 3] < 128 ? rgbLab(rgba[i], rgba[i + 1], rgba[i + 2]) : null
      if (d > 0.85 && lab) rim.push(lab)
      if (d > 0.95) continue
      inner++
      if (lab && rgba[i + 3] < 32) dropped.push(lab)
    }
  if (!inner || !dropped.length) return 0
  const ground = rim.length ? rim : dropped
  const median = (k) => ground.map((l) => l[k]).sort((p, q) => p - q)[ground.length >> 1]
  const g = [median(0), median(1), median(2)]
  return r4(dropped.filter((l) => deltaE(l, g) > 20).length / inner)
}

/** the sides of a picture the object runs into (more than `share` of the side opaque) */
export function cutSides(alpha, width, height, share = LIMITS.cutSide) {
  const count = (len, at) => {
    let n = 0
    for (let k = 0; k < len; k++) if (at(k) >= 128) n++
    return n / len
  }
  const sides = []
  const band = (f) => Math.max(f(0), f(1))
  if (band((d) => count(width, (x) => alpha[d * width + x])) > share) sides.push('top')
  if (band((d) => count(height, (y) => alpha[y * width + width - 1 - d])) > share)
    sides.push('right')
  if (band((d) => count(width, (x) => alpha[(height - 1 - d) * width + x])) > share)
    sides.push('bottom')
  if (band((d) => count(height, (y) => alpha[y * width + d])) > share) sides.push('left')
  return sides
}

/**
 * The cut sides to fade: those whose place on the page is not on the page's edge. `box` is
 * where the whole kept part shows, `keep` that part in the picture's pixels.
 */
export function sidesToFade(sides, { box, keep, imgW, imgH, pageWidth, pageHeight }) {
  const onEdge = {
    top: keep.y === 0 && box.y <= 2,
    left: keep.x === 0 && box.x <= 2,
    bottom: keep.y + keep.height === imgH && box.y + box.height >= pageHeight - 2,
    right: keep.x + keep.width === imgW && box.x + box.width >= pageWidth - 2,
  }
  return sides.filter((s) => !onEdge[s])
}

/** the alpha faded out toward the named sides over `share` of the longer side (cutout.py) */
export function fadeAlpha(alpha, width, height, sides, share = LIMITS.fade) {
  const n = Math.max(1, Math.round(share * Math.max(width, height)))
  const out = Uint8Array.from(alpha)
  const ramp = (d) => Math.min(1, d / n)
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      let k = 1
      if (sides.includes('top')) k *= ramp(y)
      if (sides.includes('bottom')) k *= ramp(height - 1 - y)
      if (sides.includes('left')) k *= ramp(x)
      if (sides.includes('right')) k *= ramp(width - 1 - x)
      if (k < 1) out[y * width + x] = Math.round(out[y * width + x] * k)
    }
  return out
}

/**
 * The pixels of a picture (imgW × imgH) an element shows on the page: its cover crop, less
 * what lies off the page.
 */
export function shownPixels(pic, imgW, imgH, pageWidth, pageHeight) {
  const el = pic.el
  // where the whole picture lies on the page
  const whole = placeObject(
    { ...el, x: pic.x, y: pic.y },
    { x: 0, y: 0, width: imgW, height: imgH },
    imgW,
    imgH,
  )
  const kx = whole.width / imgW
  const ky = whole.height / imgH
  const x0 = Math.max(pic.x, 0)
  const y0 = Math.max(pic.y, 0)
  const x1 = Math.min(pic.x + pic.width, pageWidth)
  const y1 = Math.min(pic.y + pic.height, pageHeight)
  const px = (v) => Math.min(imgW, Math.max(0, Math.round((v - whole.x) / kx)))
  const py = (v) => Math.min(imgH, Math.max(0, Math.round((v - whole.y) / ky)))
  return { x: px(x0), y: py(y0), width: px(x1) - px(x0), height: py(y1) - py(y0) }
}

/** the part `box` of an RGBA picture `width` pixels wide */
export function subImage(rgba, width, box) {
  const out = new Uint8Array(box.width * box.height * 4)
  for (let y = 0; y < box.height; y++) {
    const from = ((box.y + y) * width + box.x) * 4
    out.set(rgba.subarray(from, from + box.width * 4), y * box.width * 4)
  }
  return out
}

/** the share of the object (alpha ≥ 128) that lies outside `box` */
export function hiddenShare(alpha, width, height, box) {
  let all = 0
  let out = 0
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      if (alpha[y * width + x] < 128) continue
      all++
      if (x < box.x || x >= box.x + box.width || y < box.y || y >= box.y + box.height) out++
    }
  return all ? r4(out / all) : 0
}

/** the first free name of a cut-out of `original`: <stem>-cut.webp, then -cut-2.webp and up */
export function cutoutName(original, taken) {
  const stem = original.replace(/\.[a-z]+$/i, '')
  for (let n = 1; ; n++) {
    const name = `${stem}-cut${n > 1 ? `-${n}` : ''}.webp`
    if (!taken.has(name)) return name
  }
}

/** an alpha plane (or the part `box` of it) shrunk to at most `side` cells a side (max of each cell) */
export function alphaGrid(alpha, width, height, box = { x: 0, y: 0, width, height }, side = 160) {
  const k = Math.min(1, side / Math.max(box.width, box.height))
  const gw = Math.max(1, Math.round(box.width * k))
  const gh = Math.max(1, Math.round(box.height * k))
  const data = new Uint8Array(gw * gh)
  for (let y = box.y; y < box.y + box.height; y++) {
    const j = Math.min(gh - 1, Math.floor(((y - box.y) / box.height) * gh))
    for (let x = box.x; x < box.x + box.width; x++) {
      const i = Math.min(gw - 1, Math.floor(((x - box.x) / box.width) * gw))
      const a = alpha[y * width + x]
      if (a > data[j * gw + i]) data[j * gw + i] = a
    }
  }
  return { width: gw, height: gh, data }
}

/* ---- the shaped-pictures look ---- */

export const SHAPED_LOOK = 'shaped-pictures'
export const SHAPED_TAG = 'shaped pictures'

/**
 * The tag that names the shaped-pictures look in each language: the look's names
 * (looks/i18n/<lang>.json) and, from templates whose translated tags line up with the
 * English ones, the tag at the English tag's index (seen in two templates or more).
 */
export function shapedTagNames(templates, lookNames = {}) {
  const seen = new Map()
  const names = new Map()
  const add = (lang, name, n = 2) => {
    const key = `${lang}\u0000${String(name).trim().toLowerCase()}`
    seen.set(key, (seen.get(key) ?? 0) + n)
    if (seen.get(key) >= 2) {
      if (!names.has(lang)) names.set(lang, new Set())
      names.get(lang).add(String(name).trim().toLowerCase())
    }
  }
  for (const [lang, list] of Object.entries(lookNames)) for (const name of list) add(lang, name)
  for (const t of templates) {
    const k = (t.tags ?? []).findIndex((tag) => tag.trim().toLowerCase() === SHAPED_TAG)
    if (k < 0) continue
    for (const [lang, tr] of Object.entries(t.i18n ?? {}))
      if (Array.isArray(tr.tags) && tr.tags.length === t.tags.length) add(lang, tr.tags[k], 1)
  }
  return names
}

/** the edits that drop the shaped-pictures look and its tags, when no picture keeps a shape */
export function lookEdits(t, tagNames) {
  if (!(t.looks ?? []).includes(SHAPED_LOOK)) return []
  let left = false
  t.pages.forEach((page, p) => {
    for (const f of flattenPage(page, p)) if (f.el.type === 'image' && shaped(f.el)) left = true
  })
  if (left) return []
  const ops = [{ removeItems: ['looks'], names: [SHAPED_LOOK] }]
  if ((t.tags ?? []).some((tag) => tag.trim().toLowerCase() === SHAPED_TAG))
    ops.push({ removeItems: ['tags'], names: [SHAPED_TAG] })
  for (const [lang, tr] of Object.entries(t.i18n ?? {})) {
    const names = tagNames.get(lang)
    if (!names || !Array.isArray(tr.tags)) continue
    if (tr.tags.some((tag) => names.has(String(tag).trim().toLowerCase())))
      ops.push({ removeItems: ['i18n', lang, 'tags'], names: [...names] })
  }
  return ops
}

/* ---- template edits: the same operations on the text and on the parsed template ---- */

/** the path of the element `id` on page `page` (1-based) */
export function elementPath(t, page, id) {
  const hit = flattenPage(t.pages[page - 1], page - 1).find((f) => f.el.id === id)
  if (!hit) throw new Error(`${t.id}: no element "${id}" on page ${page}`)
  return hit.path
}

const matches = (names) => {
  const set = new Set(names.map((n) => String(n).trim().toLowerCase()))
  return (v) => typeof v === 'string' && set.has(v.trim().toLowerCase())
}

/**
 * The template's text with the operations applied, touching only what they change:
 *   { page, id, set: {key: value}, unset: [key] }  edit an element (a new key goes last)
 *   { page, id, remove: true }                     delete an element
 *   { removeItems: path, names: [...] }            delete the strings of an array named in names (any case)
 * Throws unless the result parses to the template applyEdits gives.
 */
export function editText(text, ops) {
  let out = text
  for (const op of ops) {
    const t = JSON.parse(out)
    if (op.removeItems) {
      const list = valueAt(t, op.removeItems) ?? []
      const hit = matches(op.names)
      for (let i = list.length - 1; i >= 0; i--)
        if (hit(list[i])) out = deleteAt(out, [...op.removeItems, i])
      continue
    }
    const path = elementPath(t, op.page, op.id)
    if (op.remove) {
      out = deleteAt(out, path)
      continue
    }
    const el = valueAt(t, path)
    for (const [k, v] of Object.entries(op.set ?? {})) out = setAt(out, [...path, k], v)
    for (const k of op.unset ?? []) if (k in el) out = deleteAt(out, [...path, k])
  }
  const expected = applyEdits(JSON.parse(text), ops)
  if (JSON.stringify(JSON.parse(out)) !== JSON.stringify(expected))
    throw new Error('the edited text does not match the edited template')
  return out
}

/** the same operations on a parsed template (a copy) */
export function applyEdits(template, ops) {
  const t = structuredClone(template)
  for (const op of ops) {
    if (op.removeItems) {
      const list = valueAt(t, op.removeItems)
      if (!Array.isArray(list)) continue
      const hit = matches(op.names)
      for (let i = list.length - 1; i >= 0; i--) if (hit(list[i])) list.splice(i, 1)
      continue
    }
    const path = elementPath(t, op.page, op.id)
    if (op.remove) {
      valueAt(t, path.slice(0, -1)).splice(path.at(-1), 1)
      continue
    }
    const el = valueAt(t, path)
    Object.assign(el, op.set ?? {})
    for (const k of op.unset ?? []) delete el[k]
  }
  return t
}
