// SPDX-License-Identifier: Apache-2.0
// The rules of docs/spec/svg-asset-library.md, sections 1-6, applied to one asset file.

import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { descendants, parseXml } from './xml.mjs'
import {
  angleDiff,
  applyMatrix,
  direction,
  emptyBox,
  isEmptyBox,
  parseMatrix,
  shapeBox,
  shapePoints,
  transformedBox,
  unionBox,
} from './geometry.mjs'
import { checkCraft } from './craft.mjs'
import { checkSkin } from './skin.mjs'
import { checkVehicle } from './vehicle.mjs'
import { checkStart, liftsOff, movesItself } from './parts.mjs'
import { checkJointsAndPoses } from './joints.mjs'
import { checkJointAudit } from './joint-audit.mjs'
import { checkProportions } from './proportions.mjs'
import { RIGS, boneTree } from './rig.mjs'
import { checkPixel, isPixel } from './pixel.mjs'
import { SET_STYLES } from './styles.mjs'

export { RIGS }

const NAMESPACE = 'https://gladoffice.com/ns/svg-asset/1'
const readJson = (relative) =>
  JSON.parse(readFileSync(fileURLToPath(new URL(relative, import.meta.url)), 'utf8'))

const SCALE_CHART = readJson('../scale-chart.json')

export const CATEGORIES = [
  'people',
  'animals',
  'objects',
  'vehicles',
  'buildings',
  'nature',
  'symbols',
]
export const STYLES = [
  'flat-cut',
  'mono-line',
  'rounded-cartoon',
  'shaded-game',
  ...Object.keys(SET_STYLES),
]
const VIEWS = ['side', 'front', 'three-quarter', 'top', 'icon']
const RIG_IDS = [...Object.keys(RIGS), 'parts', 'none']
/** Padding (1): a drawing without a standard rig spans this share of its box on one axis. */
const FILL = 0.8
/** Humanoid classes drawn to fill the box instead of 2 mm per unit: the least drawn height. */
const FREE_SCALE = { 'character-small': 600, 'character-large': 800 }
const TONES = ['shade', 'deep', 'light', 'rim']
const FIELDS = [
  'format',
  'id',
  'name',
  'tags',
  'category',
  'style',
  'view',
  'rig',
  'ground',
  'size',
  'swatches',
  'bones',
  'poses',
  'author',
]
/** Fields an asset may leave out (section 2). */
const OPTIONAL = ['start', 'schema', 'minor']
const REQUIRED_POSES = {
  'humanoid-v1': {
    side: ['walk-contact', 'walk-passing'],
    'three-quarter': ['walk-contact', 'walk-passing'],
    front: ['wave'],
  },
  'quadruped-v1': { side: ['trot-reach', 'trot-passing'] },
}

const SHAPES = new Set(['path', 'circle', 'ellipse', 'rect', 'line', 'polygon', 'polyline'])
const PAINT = [
  'fill',
  'stroke',
  'stroke-width',
  'stroke-linecap',
  'stroke-linejoin',
  'stroke-miterlimit',
  'stroke-dasharray',
  'opacity',
  'fill-opacity',
  'stroke-opacity',
  'fill-rule',
]
const GEOMETRY = {
  path: ['d'],
  circle: ['cx', 'cy', 'r'],
  ellipse: ['cx', 'cy', 'rx', 'ry'],
  rect: ['x', 'y', 'width', 'height', 'rx', 'ry'],
  line: ['x1', 'y1', 'x2', 'y2'],
  polygon: ['points'],
  polyline: ['points'],
}
const ALLOWED = {
  metadata: [],
  'gladoffice:asset': ['xmlns:gladoffice'],
  defs: [],
  linearGradient: ['id', 'x1', 'y1', 'x2', 'y2', 'gradientUnits'],
  stop: ['offset', 'stop-color', 'stop-opacity', 'data-gladoffice-swatch'],
  g: ['id', 'data-gladoffice-bone', 'data-gladoffice-swatch', ...PAINT],
}
for (const [name, geometry] of Object.entries(GEOMETRY))
  ALLOWED[name] = ['id', 'data-gladoffice-swatch', ...geometry, ...PAINT]
const NUMERIC = new Set([
  'd',
  'points',
  'cx',
  'cy',
  'r',
  'rx',
  'ry',
  'x',
  'y',
  'width',
  'height',
  'x1',
  'y1',
  'x2',
  'y2',
  'stroke-width',
])
const KEBAB = /^[a-z0-9]+(?:-[a-z0-9]+)*$/
const HEX = /^#[0-9a-fA-F]{6}$/
const TOO_PRECISE = /\d\.\d{2,}/

/** The metadata JSON of a parsed asset, or null when it cannot be read. */
function sniffMeta(root) {
  try {
    return JSON.parse(root.children[0]?.children[0]?.text ?? '')
  } catch {
    return null
  }
}

/** Size limit in bytes for an asset of this style and category. */
function sizeLimit(style, category) {
  const base = SET_STYLES[style]?.bytes ?? (style === 'shaded-game' ? 81920 : 40960)
  return category === 'buildings' ? Math.round(base * 1.5) : base
}

/**
 * Checks one asset. Returns `{ id, file, bytes, errors, warnings, meta }`; each problem
 * is `{ rule, message, line? }`. `partPosition`: the file is a part position (section 9),
 * where an asset with `start: "empty"` may be blank, and `moved` (its moved bones) may
 * declare a vehicle's lift-off.
 */
export function checkAsset(text, file = 'asset.svg', { partPosition = false, moved = [] } = {}) {
  const errors = []
  const warnings = []
  const error = (rule, message, line) => errors.push({ rule, message, line })
  const warn = (rule, message, line) => warnings.push({ rule, message, line })
  const bytes = Buffer.byteLength(text, 'utf8')
  const result = { id: null, file, bytes, errors, warnings, meta: null }

  let doc
  try {
    doc = parseXml(text)
  } catch (e) {
    error('xml', `not well-formed XML: ${e.message}`)
    return result
  }
  const root = doc.root
  for (const comment of doc.comments)
    warn('comment', 'remove comments from delivered files', comment.line)

  // Pixel assets (15): read back, rebuilt by the .px converter, compared.
  const sniffed = sniffMeta(root)
  if (isPixel(sniffed)) {
    result.id = sniffed.id ?? null
    result.meta = sniffed
    result.pixel = checkPixel({ root, meta: sniffed, text, file, error, warn })
    return result
  }

  // Root and viewBox (1).
  if (root.name !== 'svg') error('root', `the root element is <${root.name}>, not <svg>`, root.line)
  const rootAttrs = [...root.attrs.keys()]
  for (const name of rootAttrs) {
    if (!['xmlns', 'viewBox', 'width', 'height'].includes(name))
      error(
        'root',
        `the root has the attribute ${name}; only xmlns, viewBox, width and height`,
        root.line,
      )
  }
  if (root.attrs.get('xmlns') !== 'http://www.w3.org/2000/svg')
    error('root', 'xmlns must be http://www.w3.org/2000/svg', root.line)
  const vb = /^0 0 (\d+) (\d+)$/.exec(root.attrs.get('viewBox') ?? '')
  let W = 1000
  let H = 1000
  if (!vb) error('viewbox', 'viewBox must be "0 0 W H" with whole numbers', root.line)
  else {
    W = Number(vb[1])
    H = Number(vb[2])
    if (Math.max(W, H) !== 1000)
      error('viewbox', `the longer side of the viewBox is ${Math.max(W, H)}, not 1000`, root.line)
    if (Math.min(W, H) < 250)
      error('viewbox', `the shorter side of the viewBox is ${Math.min(W, H)}, below 250`, root.line)
    if (root.attrs.get('width') !== String(W) || root.attrs.get('height') !== String(H))
      error('viewbox', `width and height must be ${W} and ${H}, as the viewBox`, root.line)
  }

  // Metadata (1, 2).
  const first = root.children[0]
  let meta = null
  if (!first || first.name !== 'metadata')
    error(
      'metadata',
      'the first child of <svg> must be <metadata> with <gladoffice:asset>',
      root.line,
    )
  else {
    const inner = first.children
    if (inner.length !== 1 || inner[0].name !== 'gladoffice:asset')
      error('metadata', '<metadata> must hold exactly one <gladoffice:asset>', first.line)
    else if (inner[0].attrs.get('xmlns:gladoffice') !== NAMESPACE)
      error('metadata', `<gladoffice:asset> needs xmlns:gladoffice="${NAMESPACE}"`, inner[0].line)
    else {
      try {
        meta = JSON.parse(inner[0].text)
      } catch (e) {
        error('metadata', `the metadata is not valid JSON: ${e.message}`, inner[0].line)
      }
    }
    if (first.text.trim())
      error('metadata', '<metadata> holds text outside <gladoffice:asset>', first.line)
  }
  if (meta && (typeof meta !== 'object' || Array.isArray(meta))) {
    error('metadata', 'the metadata must be a JSON object')
    meta = null
  }
  result.meta = meta
  const m = meta ?? {}
  if (meta) checkFields(m, file, error, warn)
  result.id = typeof m.id === 'string' ? m.id : null
  const style = STYLES.includes(m.style) ? m.style : null
  const rig = RIGS[m.rig] ?? null
  // A declared blank start (section 2): its part positions need no drawing.
  const mayBeBlank = partPosition && m.start === 'empty'
  // An aircraft's declared take-off, flight or retract (section 6): off the ground.
  const offGround = partPosition && liftsOff(m, moved)
  // A grounded root that moves itself by its own hint (section 6): the object leaves or rocks.
  const selfMoved = partPosition && movesItself(m, moved)

  // Swatches (3).
  const swatchColours = new Map()
  const swatchUse = new Map()
  if (meta) {
    const swatches = Array.isArray(m.swatches) ? m.swatches : []
    if (!Array.isArray(m.swatches)) error('swatches', 'swatches must be a list')
    else {
      const [lo, hi] = m.style === 'mono-line' ? [2, 4] : [4, 6]
      if (swatches.length < lo || swatches.length > hi)
        error(
          'swatches',
          `${swatches.length} swatches; ${m.style === 'mono-line' ? 'a mono-line asset has 2 to 4' : 'an asset has 4 to 6'}`,
        )
    }
    for (const s of swatches) {
      if (!s || typeof s.id !== 'string' || !KEBAB.test(s.id)) {
        error('swatches', `a swatch needs a lower-case kebab-case id (${JSON.stringify(s?.id)})`)
        continue
      }
      if (swatchColours.has(s.id)) error('swatches', `the swatch ${s.id} is listed twice`)
      if (!HEX.test(s.color ?? '')) error('swatches', `the swatch ${s.id} needs a #rrggbb color`)
      swatchColours.set(s.id, String(s.color).toLowerCase())
      swatchUse.set(s.id, 0)
      for (const key of Object.keys(s))
        if (!['id', 'color', 'tones'].includes(key))
          error('swatches', `the swatch ${s.id} has an unknown field ${key}`)
      for (const [tone, colour] of Object.entries(s.tones ?? {})) {
        if (!TONES.includes(tone))
          error(
            'swatches',
            `the swatch ${s.id} has the tone ${tone}; tones are ${TONES.join(', ')}`,
          )
        if (!HEX.test(colour)) error('swatches', `the tone ${s.id}.${tone} needs a #rrggbb color`)
        swatchColours.set(`${s.id}.${tone}`, String(colour).toLowerCase())
      }
    }
  }

  // Markup (1): elements, attributes, colours, swatches, bone groups.
  const ids = new Set()
  const gradients = new Set()
  const usedGradients = []
  const boneBoxes = new Map()
  // In a part position: each bone group's matrix (null when the group does not move).
  const boneMatrices = new Map()
  const overall = emptyBox()
  const strokeWidths = new Set()
  const fillSwatches = new Set()
  const strokeSwatches = new Set()
  let gradientCount = 0
  let filledAndStroked = 0
  let unbound = 0
  const shapes = []
  const bodyChildren = root.children.slice(meta || first?.name === 'metadata' ? 1 : 0)
  const all = []
  for (const child of bodyChildren) {
    all.push(child, ...descendants(child))
  }
  for (const el of all) {
    if (el.name === 'linearGradient' && el.attrs.has('id')) gradients.add(el.attrs.get('id'))
  }
  for (const el of all) {
    const at = (name) => el.attrs.get(name)
    if (el.name === 'metadata' || el.name === 'gladoffice:asset') {
      error('metadata', 'only one <metadata>, as the first child of <svg>', el.line)
      continue
    }
    if (!ALLOWED[el.name]) {
      error('element', `<${el.name}> is not allowed`, el.line)
      continue
    }
    if (el.text.trim() && el.name !== 'gladoffice:asset')
      error('text', `<${el.name}> contains text`, el.line)
    if (el.name === 'defs' && el.parent !== root)
      error('element', '<defs> must be a child of <svg>', el.line)
    if (el.name === 'linearGradient') {
      gradientCount++
      if (el.parent?.name !== 'defs')
        error('gradient', '<linearGradient> must be inside <defs>', el.line)
      if (at('gradientUnits') !== 'userSpaceOnUse')
        error('gradient', 'a gradient needs gradientUnits="userSpaceOnUse"', el.line)
      if (!at('id')) error('gradient', 'a gradient needs an id', el.line)
      for (const c of el.children)
        if (c.name !== 'stop') error('gradient', `<${c.name}> inside a gradient`, c.line)
    }
    if (el.name === 'defs')
      for (const c of el.children)
        if (c.name !== 'linearGradient')
          error('element', `<${c.name}> inside <defs>; only linear gradients`, c.line)
    if (el.name === 'stop' && el.parent?.name !== 'linearGradient')
      error('gradient', '<stop> outside a gradient', el.line)
    for (const [name, value] of el.attrs) {
      if (name === 'transform') {
        // A part position (`--part … --out`) carries a matrix on each moved bone group (section 9).
        const moved =
          partPosition && el.name === 'g' && at('data-gladoffice-bone') && parseMatrix(value)
        if (!moved)
          error('transform', 'no transform attributes: write absolute coordinates', el.line)
      } else if (name === 'style' || name === 'class')
        error('attribute', `no ${name} attributes: use presentation attributes`, el.line)
      else if (name.startsWith('on'))
        error('attribute', `event attribute ${name} is not allowed`, el.line)
      else if (name.includes('href')) error('reference', `${name} is not allowed`, el.line)
      else if (!ALLOWED[el.name].includes(name))
        error('attribute', `<${el.name}> may not have ${name}`, el.line)
      if (NUMERIC.has(name) && TOO_PRECISE.test(value))
        error('decimals', `${name} has numbers with more than one decimal`, el.line)
      if (/url\(/.test(value) && !/^url\(#[\w-]+\)$/.test(value))
        error('reference', `${name}="${value}": only url(#id) of a gradient in this file`, el.line)
    }
    if (el.attrs.has('id')) {
      const id = at('id')
      if (!KEBAB.test(id)) error('id', `id "${id}" is not lower-case kebab-case`, el.line)
      if (ids.has(id)) error('id', `id "${id}" is used twice`, el.line)
      ids.add(id)
    }
    // Colours and swatches.
    const swatch = at('data-gladoffice-swatch')
    const colours = []
    for (const name of ['fill', 'stroke', 'stop-color']) {
      const value = at(name)
      if (value === undefined || value === 'none') continue
      const ref = /^url\(#([\w-]+)\)$/.exec(value)
      if (ref) {
        if (name === 'stop-color') error('colour', 'stop-color must be a colour', el.line)
        usedGradients.push(ref[1])
        if (!gradients.has(ref[1]))
          error(
            'reference',
            `${name} refers to #${ref[1]}, which is not a gradient in this file`,
            el.line,
          )
        continue
      }
      if (!HEX.test(value)) {
        error('colour', `${name}="${value}": colours are #rrggbb, none or url(#gradient)`, el.line)
        continue
      }
      colours.push([name, value.toLowerCase()])
    }
    if (swatch !== undefined && !swatchColours.has(swatch))
      error(
        'swatch',
        `data-gladoffice-swatch="${swatch}" is not a swatch or tone of this asset`,
        el.line,
      )
    if (colours.length && swatch === undefined)
      error(
        'swatch',
        `<${el.name}> has a colour (${colours.map((c) => c[1]).join(', ')}) but no data-gladoffice-swatch`,
        el.line,
      )
    if (swatch !== undefined && swatchColours.has(swatch)) {
      swatchUse.set(swatch.split('.')[0], (swatchUse.get(swatch.split('.')[0]) ?? 0) + 1)
      const expected = swatchColours.get(swatch)
      const gradientFill = /^url\(/.test(at('fill') ?? '')
      const [fillColour, strokeColour] = [
        colours.find((c) => c[0] !== 'stroke'),
        colours.find((c) => c[0] === 'stroke'),
      ]
      if (fillColour && fillColour[1] !== expected)
        error(
          'swatch',
          `${fillColour[0]} ${fillColour[1]} is not the swatch ${swatch} (${expected})`,
          el.line,
        )
      if (strokeColour) {
        const outline = [...swatchColours]
          .filter(([k]) => k === 'outline' || k.startsWith('outline.'))
          .map(([, v]) => v)
        if (
          fillColour || gradientFill
            ? !(strokeColour[1] === expected || outline.includes(strokeColour[1]))
            : strokeColour[1] !== expected
        )
          error(
            'swatch',
            `stroke ${strokeColour[1]} is neither the swatch ${swatch} (${expected}) nor an outline tone`,
            el.line,
          )
      }
      if (fillColour && fillColour[0] === 'fill') fillSwatches.add(swatch.split('.')[0])
      if (strokeColour)
        strokeSwatches.add(fillColour || gradientFill ? 'outline' : swatch.split('.')[0])
    }
    if (el.name === 'g' && el.attrs.has('data-gladoffice-bone')) {
      if (partPosition)
        boneMatrices.set(
          el.attrs.get('data-gladoffice-bone'),
          el.attrs.has('transform') ? parseMatrix(el.attrs.get('transform')) : null,
        )
      for (let p = el.parent; p; p = p.parent) {
        if (p.attrs?.has('data-gladoffice-bone')) {
          error(
            'bone-group',
            `a bone group (${at('data-gladoffice-bone')}) inside another bone group (${p.attrs.get('data-gladoffice-bone')})`,
            el.line,
          )
          break
        }
      }
    }
    if (!SHAPES.has(el.name)) continue
    // Shapes: paint, stroke widths, boxes, binding.
    const paint = (name) => {
      for (let p = el; p && p !== root; p = p.parent)
        if (p.attrs.has(name)) return p.attrs.get(name)
      return undefined
    }
    const fill = paint('fill')
    const stroke = paint('stroke')
    if (fill === undefined && el.name !== 'line' && el.name !== 'polyline')
      error(
        'colour',
        `<${el.name}> has no fill (it would draw black): give fill or fill="none"`,
        el.line,
      )
    const stroked = stroke !== undefined && stroke !== 'none'
    const width = Number(paint('stroke-width') ?? 1)
    if (stroked) strokeWidths.add(width)
    if (stroked && fill !== undefined && fill !== 'none' && el.name !== 'line') filledAndStroked++
    let bone = null
    // In a part position the bone group's matrix puts the shape where it is measured (section 9).
    let matrix = null
    for (let p = el.parent; p && p !== root; p = p.parent) {
      if (p.attrs.has('data-gladoffice-bone')) {
        bone = p.attrs.get('data-gladoffice-bone')
        if (partPosition && p.attrs.has('transform')) matrix = parseMatrix(p.attrs.get('transform'))
        break
      }
    }
    let box
    try {
      box = matrix ? transformedBox(el, matrix) : shapeBox(el)
    } catch (e) {
      error('geometry', `<${el.name}>: ${e.message}`, el.line)
      continue
    }
    if (stroked && !isEmptyBox(box)) {
      box.minX -= width / 2
      box.minY -= width / 2
      box.maxX += width / 2
      box.maxY += width / 2
    }
    unionBox(overall, box)
    const swatchRef = el.attrs.get('data-gladoffice-swatch') ?? null
    try {
      const pad = stroked ? width / 2 : 0
      shapes.push({
        el,
        bone,
        swatch: swatchRef,
        stroked,
        filled: fill !== undefined && fill !== 'none',
        pad,
        points: matrix
          ? shapePoints(el).map(([x, y]) => applyMatrix(matrix, x, y))
          : shapePoints(el),
      })
    } catch {
      // geometry errors are reported above
    }
    if (bone === null) unbound++
    else {
      if (!boneBoxes.has(bone)) boneBoxes.set(bone, { box: emptyBox(), line: el.line })
      unionBox(boneBoxes.get(bone).box, box)
    }
  }
  for (const [id, uses] of swatchUse)
    if (uses === 0 && meta && !mayBeBlank) warn('swatches', `the swatch ${id} is never used`)

  // Style rules (4).
  if (style) {
    if (gradientCount && style !== 'shaded-game' && !SET_STYLES[style]?.gradients)
      error('style', `gradients are for shaded-game only, not ${style}`)
    // Set styles with base flat-cut follow flat-cut's outline rules (lib/styles.mjs).
    if (style === 'flat-cut' || SET_STYLES[style]?.base === 'flat-cut') {
      if (filledAndStroked)
        error(
          'style',
          `${style} has no outlines around filled shapes (${filledAndStroked} shapes have both)`,
        )
      if (strokeWidths.size > 3)
        error(
          'style',
          `${style} uses at most three stroke widths (${[...strokeWidths].join(', ')})`,
        )
    }
    if (style === 'mono-line') {
      if (strokeWidths.size > 1)
        error('style', `mono-line uses one stroke width (${[...strokeWidths].join(', ')})`)
      if (strokeWidths.size === 0 && !mayBeBlank)
        error('style', 'mono-line draws with lines, but nothing is stroked')
      const lineSwatches = [...strokeSwatches].filter((s) => s !== 'outline')
      if (lineSwatches.length)
        error(
          'style',
          `mono-line strokes are all in the outline swatch (also: ${lineSwatches.join(', ')})`,
        )
      // A paper (background) under-fill on limb segments does not count (owner, 2026-11-17).
      const fills = [...fillSwatches].filter(
        (s) => s !== 'outline' && s !== 'light' && s !== 'paper',
      )
      if (fills.length > 2)
        error(
          'style',
          `mono-line has at most two fill swatches besides outline (${fills.join(', ')})`,
        )
    }
    if (style === 'rounded-cartoon') {
      if (!swatchColours.has('outline')) error('style', 'rounded-cartoon needs an outline swatch')
      if (strokeWidths.size > 3)
        error(
          'style',
          `rounded-cartoon uses at most three stroke widths (${[...strokeWidths].join(', ')})`,
        )
      if (strokeWidths.size && Math.max(...strokeWidths) < 12)
        warn(
          'style',
          `the thickest outline is ${Math.max(...strokeWidths)}; rounded-cartoon silhouettes are 14-18`,
        )
    }
    if (style === 'shaded-game' && gradientCount === 0)
      warn('style', 'shaded-game usually shades with linear gradients; none found')
  }
  for (const id of gradients)
    if (!usedGradients.includes(id)) warn('gradient', `the gradient ${id} is never used`)

  // Size (1).
  if (style && CATEGORIES.includes(m.category)) {
    const limit = sizeLimit(style, m.category)
    if (bytes > limit)
      error(
        'size',
        `${bytes} bytes; the limit for ${style}${m.category === 'buildings' ? ' buildings' : ''} is ${limit}`,
      )
    else if (bytes > limit / 2) warn('size', `${bytes} bytes, over half the limit of ${limit}`)
  }

  // Bounds and ground (1, 2).
  if (!isEmptyBox(overall)) {
    if (
      overall.minX < -0.5 ||
      overall.minY < -0.5 ||
      overall.maxX > W + 0.5 ||
      overall.maxY > H + 0.5
    )
      error('bounds', `the drawing goes outside the viewBox (${fmtBox(overall)})`)
    if (
      typeof m.ground === 'number' &&
      !offGround &&
      !selfMoved &&
      Math.abs(overall.maxY - m.ground) > 3
    )
      error(
        'ground',
        `the lowest painted point is at y ${overall.maxY.toFixed(1)}, not on the ground line ${m.ground}`,
      )
    if (
      !rig &&
      !mayBeBlank &&
      overall.maxX - overall.minX < FILL * W &&
      overall.maxY - overall.minY < FILL * H
    )
      error(
        'padding',
        `the drawing spans ${(overall.maxX - overall.minX).toFixed(0)} × ${(overall.maxY - overall.minY).toFixed(0)} of ${W} × ${H}; on at least one axis it spans ${FILL * 100} % or more (fit the box to the subject)`,
      )
  } else if (!mayBeBlank) error('empty', 'nothing is drawn')

  // Rig (2, 6).
  if (meta)
    checkRig({ m, rig, boneBoxes, boneMatrices, overall, unbound, error, warn, W, H, style })
  if (meta && rig) checkJointsAndPoses({ m, rig, shapes, error, warn })
  if (meta) {
    checkCraft({ m, shapes, error, warn, box: [W, H] })
    const colours = new Map()
    for (const sw of Array.isArray(m.swatches) ? m.swatches : []) {
      colours.set(sw?.id, sw?.color)
      for (const [tone, colour] of Object.entries(sw?.tones ?? {}))
        colours.set(`${sw.id}.${tone}`, colour)
    }
    checkSkin({ m, shapes, colours, warn })
    checkVehicle({ m, shapes, warn, groundLine: !offGround })
    checkStart({ m, shapes, error })
  }
  if (meta && rig) {
    checkProportions({ m, shapes, warn })
    checkJointAudit({ m, shapes, error, warn })
  }
  result.shapes = shapes
  return result
}

function fmtBox(b) {
  return `x ${b.minX.toFixed(0)}-${b.maxX.toFixed(0)}, y ${b.minY.toFixed(0)}-${b.maxY.toFixed(0)}`
}

function checkFields(m, file, error, warn) {
  for (const key of Object.keys(m))
    if (!FIELDS.includes(key) && !OPTIONAL.includes(key)) error('metadata', `unknown field ${key}`)
  for (const key of FIELDS) if (!(key in m)) error('metadata', `missing field ${key}`)
  const legacy = m.format === 1 && m.schema === undefined
  if (!legacy && (m.format !== 'glad-svg-asset' || m.schema !== 1))
    error('metadata', 'format must be glad-svg-asset and schema must be 1')
  if (m.minor !== undefined && (!Number.isInteger(m.minor) || m.minor < 0))
    error('metadata', 'minor must be a whole number of 0 or more')
  if (typeof m.id !== 'string' || !KEBAB.test(m.id) || m.id.length > 64)
    error('id', 'id: lower-case letters, digits and single -, at most 64 characters')
  else {
    const base = file.split(/[\\/]/).pop()
    if (base !== `${m.id}.svg`) error('id', `the file is ${base}; it must be ${m.id}.svg`)
    if (CATEGORIES.includes(m.category) && !m.id.startsWith(`${m.category}-`))
      error('id', `the id must start with its category: ${m.category}-`)
    if (STYLES.includes(m.style) && !m.id.endsWith(`-${m.style}`))
      error('id', `the id must end with its style: -${m.style}`)
  }
  if (typeof m.name !== 'string' || !m.name.trim() || m.name.length > 40)
    error('name', 'name: English, at most 40 characters')
  else if (m.name[0] !== m.name[0].toUpperCase()) warn('name', 'name: sentence case')
  if (!Array.isArray(m.tags) || m.tags.length < 3 || m.tags.length > 8)
    error('tags', 'tags: 3 to 8 search words')
  else {
    if (new Set(m.tags).size !== m.tags.length) error('tags', 'tags repeat')
    for (const tag of m.tags)
      if (typeof tag !== 'string' || tag !== tag.toLowerCase() || !tag.trim() || tag.length > 24)
        error('tags', `tag "${tag}": lower case, at most 24 characters`)
  }
  if (!CATEGORIES.includes(m.category))
    error('category', `category must be one of ${CATEGORIES.join(', ')}`)
  if (!STYLES.includes(m.style)) error('style', `style must be one of ${STYLES.join(', ')}`)
  if (!VIEWS.includes(m.view) && !(legacy && m.view === 'top-down'))
    error('view', `view must be one of ${VIEWS.join(', ')}`)
  if (!RIG_IDS.includes(m.rig)) error('rig', `rig must be one of ${RIG_IDS.join(', ')}`)
  if (m.ground !== null && typeof m.ground !== 'number')
    error('ground', 'ground is a y coordinate or null')
  if (m.size === null) {
    if (m.category !== 'symbols' && m.view !== 'icon')
      error('size', 'size may be null only for symbols and icon views')
  } else if (!m.size || typeof m.size !== 'object')
    error('size', 'size is { class, height } or null')
  else {
    const range = SCALE_CHART.classes[m.size.class]
    if (!range) error('size', `size class "${m.size.class}" is not in the scale chart`)
    else if (
      typeof m.size.height !== 'number' ||
      m.size.height < range[0] ||
      m.size.height > range[1]
    )
      error(
        'size',
        `height ${m.size.height} mm is outside ${m.size.class} (${range[0]}-${range[1]} mm)`,
      )
    for (const key of Object.keys(m.size))
      if (!['class', 'height'].includes(key)) error('size', `unknown size field ${key}`)
  }
  if (typeof m.author !== 'string' || !m.author.trim())
    error('metadata', 'author: the model and effort that drew it')
  if (!m.bones || typeof m.bones !== 'object' || Array.isArray(m.bones))
    error('bones', 'bones must be an object')
  if (!m.poses || typeof m.poses !== 'object' || Array.isArray(m.poses))
    error('poses', 'poses must be an object')
}

const isPoint = (p) =>
  Array.isArray(p) && p.length === 2 && p.every((v) => typeof v === 'number' && Number.isFinite(v))

function checkRig({ m, rig, boneBoxes, boneMatrices, overall, unbound, error, warn, W, H, style }) {
  const declared = m.bones && typeof m.bones === 'object' ? m.bones : {}
  const tree = boneTree(m)
  for (const bone of boneBoxes.keys())
    if (!(bone in declared))
      error(
        'bone-group',
        `a bone group names "${bone}", which is not in bones`,
        boneBoxes.get(bone).line,
      )
  if (m.rig === 'none') {
    if (Object.keys(declared).length) error('bones', 'rig "none" has no bones')
    if (Object.keys(m.poses ?? {}).length) error('poses', 'rig "none" has no poses')
    return
  }
  if (rig && unbound)
    error(
      'bone-group',
      `${unbound} painted shapes are outside any bone group; on a standard rig every shape belongs to a bone`,
    )
  for (const [id, b] of Object.entries(declared)) {
    if (!b || typeof b !== 'object') {
      error('bones', `bone ${id} must be an object`)
      continue
    }
    if (!isPoint(b.pivot)) error('bones', `bone ${id} needs pivot [x, y]`)
    else if (b.pivot[0] < 0 || b.pivot[1] < 0 || b.pivot[0] > W || b.pivot[1] > H)
      error('pivot', `the pivot of ${id} is outside the viewBox`)
    if (b.tip !== undefined && !isPoint(b.tip)) error('bones', `the tip of ${id} must be [x, y]`)
    const allowed =
      rig && !id.startsWith('x-') ? ['pivot', 'tip'] : ['parent', 'pivot', 'tip', 'hint']
    for (const key of Object.keys(b))
      if (!allowed.includes(key))
        error(
          'bones',
          `bone ${id} has the field ${key}${rig && key === 'parent' ? ' (parents come from the rig)' : ''}`,
        )
    if (rig) {
      if (id.startsWith('x-')) {
        if (!KEBAB.test(id)) error('bones', `extra bone ${id}: x- then lower-case kebab-case`)
        if (!(b.parent in declared))
          error('bones', `extra bone ${id} hangs from "${b.parent}", which is not a bone here`)
        if (!isPoint(b.tip)) error('bones', `extra bone ${id} needs a tip`)
      } else if (!rig.bones[id])
        error('bones', `${id} is not a bone of ${rig.id}; extra bones start with x-`)
      else if (rig.bones[id].tip && !isPoint(b.tip)) error('bones', `${id} needs a tip (${rig.id})`)
    } else {
      if (!KEBAB.test(id)) error('bones', `bone id ${id}: lower-case kebab-case`)
      if (b.parent !== null && b.parent !== undefined && !(b.parent in declared))
        error('bones', `bone ${id} hangs from "${b.parent}", which is not a bone here`)
      if (b.hint !== undefined && typeof b.hint !== 'string')
        error('bones', `the hint of ${id} is a short text`)
    }
  }
  // Cycles.
  for (const id of Object.keys(tree)) {
    const seen = new Set()
    for (let p = id; p; p = tree[p]?.parent) {
      if (seen.has(p)) {
        error('bones', `the bone tree has a cycle through ${id}`)
        break
      }
      seen.add(p)
    }
  }
  if (rig) {
    for (const [id, def] of Object.entries(rig.bones)) {
      if (def.required && !(id in declared)) error('bones', `${rig.id} needs the bone ${id}`)
      if (id in declared && def.parent && !(def.parent in declared))
        error('bones', `${id} needs its parent ${def.parent}`)
      if (def.parts && id in declared && !boneBoxes.has(id))
        error('parts', `nothing is drawn on ${id}; ${rig.id} needs parts there`)
    }
    if (!rig.views.includes(m.view))
      error('view', `${rig.id} is for the views ${rig.views.join(', ')}`)
  }
  // Setup directions and pivots on the drawing.
  const boxOf = (id) => boneBoxes.get(id)?.box
  for (const [id, b] of Object.entries(tree)) {
    if (!isPoint(b.pivot)) continue
    const def = b.def
    if (def && def.dir !== undefined) {
      const end = def.next && isPoint(tree[def.next]?.pivot) ? tree[def.next].pivot : b.tip
      if (isPoint(end)) {
        const len = Math.hypot(end[0] - b.pivot[0], end[1] - b.pivot[1])
        const front = m.view === 'front'
        const want = front && def.dirFront !== undefined ? def.dirFront : def.dir
        const tol = front && def.tolFront !== undefined ? def.tolFront : def.tol
        if (len < 2)
          error(
            'setup',
            `${id} has no length: its end (${def.next ? `the pivot of ${def.next}` : 'its tip'}) is on its pivot`,
          )
        else {
          const got = direction(b.pivot[0], b.pivot[1], end[0], end[1])
          const off = angleDiff(got, want)
          if (Math.abs(off) > tol)
            error(
              'setup',
              `${id} points ${got.toFixed(0)}° in the setup pose; ${rig?.id ?? 'the rig'} wants ${want}° ± ${tol}° (${direction90(want)})`,
            )
        }
      }
    }
    if (b.parent === null || b.parent === undefined) continue
    const near = emptyBox()
    for (const other of [id, b.parent, ...Object.keys(tree).filter((k) => tree[k].parent === id)]) {
      const box = boxOf(other)
      if (box) unionBox(near, box)
    }
    if (!isEmptyBox(near)) {
      const pad = 30
      // In a part position the pivot moves with its bone group (or the nearest ancestor's),
      // as the shapes it joins do.
      let matrix = null
      for (let p = id, n = 0; p && n < 64; p = tree[p]?.parent, n++)
        if (boneMatrices.has(p)) {
          matrix = boneMatrices.get(p)
          break
        }
      const [x, y] = matrix
        ? applyMatrix(matrix, b.pivot[0], b.pivot[1]).map((v) => Math.round(v))
        : b.pivot
      if (x < near.minX - pad || x > near.maxX + pad || y < near.minY - pad || y > near.maxY + pad)
        error(
          'pivot',
          `the pivot of ${id} (${x}, ${y}) is not on the parts it joins (${fmtBox(near)})`,
        )
    }
  }
  // Poses (2, 6).
  const poses = m.poses && typeof m.poses === 'object' ? m.poses : {}
  for (const [poseId, override] of Object.entries(poses)) {
    if (rig && !rig.poses[poseId])
      error('poses', `${poseId} is not a pose of ${rig.id} (${Object.keys(rig.poses).join(', ')})`)
    else if (rig && !rig.poses[poseId].views.includes(m.view))
      error('poses', `${poseId} is not for the ${m.view} view`)
    if (!override || typeof override !== 'object') {
      error('poses', `pose ${poseId} must be an object`)
      continue
    }
    for (const [key, value] of Object.entries(override)) {
      const bone = key.replace(/\.y$/, '')
      if (!(bone in declared) || typeof value !== 'number')
        error('poses', `pose ${poseId}: "${key}" must name a bone of this asset with a number`)
    }
  }
  const required = REQUIRED_POSES[m.rig]?.[m.view] ?? []
  for (const poseId of required)
    if (!(poseId in poses))
      error('poses', `a ${m.view}-view ${m.rig} asset ships the pose ${poseId}`)
  // Scale and proportions (5).
  if (m.rig === 'humanoid-v1' && !isEmptyBox(overall))
    checkHuman({ m, boneBoxes, overall, tree, error, warn, W, H, style })
  if (rig) {
    for (const [a, b] of limbPairs(m.rig)) {
      const la = chainLength(tree, a)
      const lb = chainLength(tree, b)
      if (la && lb && Math.abs(la - lb) / Math.max(la, lb) > 0.12)
        warn('proportions', `${a.join('/')} and ${b.join('/')} differ in length by more than 12 %`)
    }
  }
}

function direction90(deg) {
  return (
    { 0: 'forward, along +x', 90: 'down', [-90]: 'up', [-45]: 'up and forward' }[deg] ?? `${deg}°`
  )
}

function limbPairs(rigId) {
  if (rigId === 'humanoid-v1')
    return [
      [
        ['upper-arm-l', 'forearm-l'],
        ['upper-arm-r', 'forearm-r'],
      ],
      [
        ['thigh-l', 'shin-l'],
        ['thigh-r', 'shin-r'],
      ],
    ]
  if (rigId === 'quadruped-v1')
    return [
      [
        ['upper-front-l', 'lower-front-l'],
        ['upper-front-r', 'lower-front-r'],
      ],
      [
        ['upper-hind-l', 'lower-hind-l'],
        ['upper-hind-r', 'lower-hind-r'],
      ],
    ]
  return []
}

function chainLength(tree, ids) {
  let total = 0
  for (const id of ids) {
    const b = tree[id]
    const end = b?.next ? tree[b.next]?.pivot : b?.tip
    if (!isPoint(b?.pivot) || !isPoint(end)) return 0
    total += Math.hypot(end[0] - b.pivot[0], end[1] - b.pivot[1])
  }
  return total
}

function checkHuman({ m, boneBoxes, overall, tree, error, warn, W, H, style }) {
  if (W !== 1000 || H !== 1000 || m.ground !== 940)
    error('scale', 'a humanoid is drawn in a 1000 × 1000 box with ground 940')
  const height = 940 - overall.minY
  const fill = FREE_SCALE[m.size?.class]
  if (fill) {
    // Fantasy characters are drawn to fill the box (stylised proportions); their real
    // height is in size, and hosts place them in scale from that.
    if (height < fill)
      error(
        'scale',
        `a ${m.size.class} humanoid fills the box: drawn ${height.toFixed(0)} units tall, at least ${fill}`,
      )
  } else if (m.size?.height) {
    const want = m.size.height / 2
    if (Math.abs(height - want) / want > 0.05)
      error(
        'scale',
        `drawn ${height.toFixed(0)} units tall; at 2 mm per unit ${m.size.height} mm is ${want.toFixed(0)} units (± 5 %)`,
      )
  }
  const head = boneBoxes.get('head')?.box
  const chart = SCALE_CHART.humanProportions
  const child = ['person-child', 'person-toddler', 'character-small'].includes(m.size?.class)
  if (head && style && chart[style] && m.view !== 'top') {
    const share = (head.maxY - head.minY) / height
    const extra = child ? chart.childExtra : [0, 0]
    const [lo, hi] = [chart[style][0], chart[style][1] + extra[1]]
    if (share < lo || share > hi)
      warn(
        'proportions',
        `the head is ${(share * 100).toFixed(0)} % of the height (${(1 / share).toFixed(1)} heads); ${style}${child ? ' child' : ''} is ${(lo * 100).toFixed(0)}-${(hi * 100).toFixed(0)} %`,
      )
  }
  const hips = tree.hips?.pivot
  if (isPoint(hips) && style && chart.legShare[style] && !child) {
    const share = (940 - hips[1]) / height
    const [lo, hi] = chart.legShare[style]
    if (share < lo || share > hi)
      warn(
        'proportions',
        `the legs (hips to ground) are ${(share * 100).toFixed(0)} % of the height; ${style} is ${(lo * 100).toFixed(0)}-${(hi * 100).toFixed(0)} %`,
      )
  }
  if (m.view === 'side') {
    for (const [a, b] of [
      ['upper-arm-l', 'upper-arm-r'],
      ['thigh-l', 'thigh-r'],
    ]) {
      const pa = tree[a]?.pivot
      const pb = tree[b]?.pivot
      if (isPoint(pa) && isPoint(pb) && Math.hypot(pa[0] - pb[0], pa[1] - pb[1]) > 40)
        warn(
          'pivot',
          `in a side view the pivots of ${a} and ${b} lie within 40 units of each other`,
        )
    }
  }
  if (m.view === 'front') {
    const l = tree['upper-arm-l']?.pivot
    const r = tree['upper-arm-r']?.pivot
    if (isPoint(l) && isPoint(r) && !(r[0] < l[0]))
      error('setup', "in a front view the character's right arm (-r) is on the viewer's left")
  }
}
