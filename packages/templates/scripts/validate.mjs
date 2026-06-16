#!/usr/bin/env node
/**
 * Template validator. Checks every templates/*.json against the document
 * schema, catalog constraints (fonts, shapes, categories) and layout sanity
 * (elements roughly inside the page). Exits non-zero with a report.
 */
import { readFileSync, readdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

const here = dirname(fileURLToPath(import.meta.url))
const templatesDir = join(here, '..', 'templates')
const editorSrc = join(here, '..', '..', 'editor', 'src')

// shape ids straight from the editor source
const shapesSource = readFileSync(join(editorSrc, 'data', 'shapes.ts'), 'utf8')
const SHAPE_IDS = new Set([...shapesSource.matchAll(/id: '([a-z0-9-]+)'/g)].map((m) => m[1]))

// font families from the baked catalog
const catalog = JSON.parse(readFileSync(join(editorSrc, 'fonts', 'catalog.json'), 'utf8'))
const FONTS = new Set(catalog.map((f) => f.f))

const categoriesSource = readFileSync(join(here, '..', 'src', 'categories.ts'), 'utf8')
const CATEGORIES = new Set([...categoriesSource.matchAll(/id: '([a-z-]+)'/g)].map((m) => m[1]))

const COLOR_RE = /^(#[0-9a-fA-F]{3,8}|rgba?\([\d.,\s%]+\)|transparent)$/
const CAPS = new Set(['none', 'arrow', 'triangle', 'circle', 'square', 'bar'])
const STROKE_STYLES = new Set(['solid', 'dashed', 'dotted'])
const ALIGNS = new Set(['left', 'center', 'right', 'justify'])

let errors = []
let fileCount = 0
const seenIds = new Set()

function err(file, msg) {
  errors.push(`${file}: ${msg}`)
}

function checkColor(file, c, where) {
  if (typeof c !== 'string' || !COLOR_RE.test(c)) err(file, `invalid color "${c}" in ${where}`)
}

function checkFill(file, fill, where) {
  if (typeof fill === 'string') return checkColor(file, fill, where)
  if (typeof fill === 'object' && fill) {
    if (!['linear', 'radial'].includes(fill.type)) err(file, `bad gradient type in ${where}`)
    if (typeof fill.angle !== 'number') err(file, `gradient angle missing in ${where}`)
    if (!Array.isArray(fill.stops) || fill.stops.length < 2)
      return err(file, `gradient needs >=2 stops in ${where}`)
    for (const s of fill.stops) {
      checkColor(file, s.color, `${where} stop`)
      if (typeof s.offset !== 'number' || s.offset < 0 || s.offset > 1)
        err(file, `gradient stop offset out of range in ${where}`)
    }
    return
  }
  err(file, `invalid fill in ${where}`)
}

function checkElement(file, el, W, H, path) {
  const where = `${path}#${el.id ?? '?'}`
  if (!el.id) err(file, `element missing id at ${where}`)
  for (const k of ['x', 'y', 'width', 'height', 'rotation', 'opacity']) {
    if (typeof el[k] !== 'number' || Number.isNaN(el[k])) err(file, `${where}: ${k} must be a number`)
  }
  if (el.opacity < 0 || el.opacity > 1) err(file, `${where}: opacity out of [0,1]`)
  if (el.width <= 0 || el.height <= 0) err(file, `${where}: non-positive size`)
  // layout sanity: allow bleed of 60% page size for decorative shapes
  if (el.x + el.width < -0.6 * W || el.x > 1.6 * W || el.y + el.height < -0.6 * H || el.y > 1.6 * H)
    err(file, `${where}: completely off-page (x=${el.x}, y=${el.y})`)

  switch (el.type) {
    case 'text': {
      if (typeof el.text !== 'string' || !el.text.length) err(file, `${where}: empty text`)
      if (!FONTS.has(el.fontFamily)) err(file, `${where}: unknown font "${el.fontFamily}"`)
      if (typeof el.fontSize !== 'number' || el.fontSize < 6 || el.fontSize > 600)
        err(file, `${where}: fontSize out of range`)
      if (typeof el.fontWeight !== 'number') err(file, `${where}: fontWeight must be numeric`)
      for (const k of ['italic', 'underline', 'strike']) {
        if (typeof el[k] !== 'boolean') err(file, `${where}: ${k} must be boolean`)
      }
      if (!ALIGNS.has(el.align)) err(file, `${where}: bad align`)
      if (typeof el.lineHeight !== 'number' || el.lineHeight < 0.5 || el.lineHeight > 4)
        err(file, `${where}: lineHeight out of range`)
      if (typeof el.letterSpacing !== 'number') err(file, `${where}: letterSpacing must be number`)
      checkColor(file, el.color, where)
      // crude overflow check: per-script width estimate (CJK glyphs are full-width,
      // Arabic is cursive-compact; latin averages ~0.62em)
      const lineWidth = (line) => {
        let w = 0
        for (const ch of line) {
          if (/[぀-ヿ㐀-䶿一-鿿豈-﫿가-힯]/.test(ch)) w += 1.0
          else if (/[؀-ۿ]/.test(ch)) w += 0.5
          else w += 0.62
        }
        return w * el.fontSize * (1 + (el.letterSpacing || 0))
      }
      const estWidth = Math.max(...el.text.split('\n').map(lineWidth))
      if (estWidth > el.width * 1.45)
        err(file, `${where}: text likely overflows its box (est ${Math.round(estWidth)}px vs ${el.width}px wide)`)
      break
    }
    case 'shape': {
      if (!SHAPE_IDS.has(el.shapeId)) err(file, `${where}: unknown shapeId "${el.shapeId}"`)
      checkFill(file, el.fill, where)
      if (typeof el.strokeWidth !== 'number') err(file, `${where}: strokeWidth must be number`)
      if (el.strokeWidth > 0 && el.stroke) checkColor(file, el.stroke, where)
      break
    }
    case 'line': {
      checkColor(file, el.stroke, where)
      if (typeof el.strokeWidth !== 'number' || el.strokeWidth < 1)
        err(file, `${where}: strokeWidth must be >= 1`)
      if (!STROKE_STYLES.has(el.strokeStyle)) err(file, `${where}: bad strokeStyle`)
      if (!CAPS.has(el.startCap) || !CAPS.has(el.endCap)) err(file, `${where}: bad line cap`)
      break
    }
    case 'image': {
      if (typeof el.src !== 'string') err(file, `${where}: src must be a string`)
      if (el.src && !el.src.startsWith('data:'))
        err(file, `${where}: image src must be empty (placeholder) or a data URL — no remote URLs in templates`)
      for (const k of ['cropX', 'cropY', 'cropScale']) {
        if (typeof el[k] !== 'number') err(file, `${where}: ${k} must be number`)
      }
      if (!el.filters || typeof el.filters !== 'object') err(file, `${where}: filters object required`)
      break
    }
    case 'group': {
      if (!Array.isArray(el.children) || !el.children.length)
        err(file, `${where}: group needs children`)
      else el.children.forEach((c) => checkElement(file, c, el.width, el.height, where))
      break
    }
    default:
      err(file, `${where}: unknown element type "${el.type}"`)
  }
}

// optional CLI args: validate only the named files (e.g. `validate.mjs poster-x.json`)
const only = process.argv.slice(2).map((a) => a.split('/').pop().replace(/\.json$/, ''))
const allFiles = readdirSync(templatesDir).filter((f) => f.endsWith('.json'))
const files = only.length ? allFiles.filter((f) => only.includes(f.replace(/\.json$/, ''))) : allFiles

for (const fname of files) {
  fileCount++
  let t
  try {
    t = JSON.parse(readFileSync(join(templatesDir, fname), 'utf8'))
  } catch (e) {
    err(fname, `invalid JSON: ${e.message}`)
    continue
  }
  const expectedId = fname.replace(/\.json$/, '')
  if (t.id !== expectedId) err(fname, `id "${t.id}" must equal filename "${expectedId}"`)
  if (seenIds.has(t.id)) err(fname, `duplicate id`)
  seenIds.add(t.id)
  if (typeof t.name !== 'string' || t.name.length < 3) err(fname, 'name required')
  if (!CATEGORIES.has(t.category)) err(fname, `unknown category "${t.category}"`)
  // author is auto-stamped by scripts/stamp-author.mjs; optional here so freshly
  // generated files validate before stamping, but if present it must be a real string
  if (t.author !== undefined && (typeof t.author !== 'string' || t.author.length < 2))
    err(fname, 'author must be a non-empty string')
  if (!Array.isArray(t.tags) || t.tags.length < 3) err(fname, 'at least 3 tags required')
  if (typeof t.width !== 'number' || typeof t.height !== 'number' || t.width < 50 || t.height < 50)
    err(fname, 'bad dimensions')
  if (!Array.isArray(t.palette) || t.palette.length < 2) err(fname, 'palette of >=2 colors required')
  else t.palette.forEach((c) => checkColor(fname, c, 'palette'))
  // localized metadata (zh + fr required so search works in every UI language)
  if (typeof t.i18n !== 'object' || t.i18n === null) {
    err(fname, 'i18n object with zh and fr entries required')
  } else {
    for (const loc of ['zh', 'fr']) {
      const entry = t.i18n[loc]
      if (!entry) {
        err(fname, `i18n.${loc} missing`)
        continue
      }
      if (typeof entry.name !== 'string' || entry.name.length < 2)
        err(fname, `i18n.${loc}.name required`)
      if (!Array.isArray(entry.tags) || entry.tags.length < 3)
        err(fname, `i18n.${loc}.tags needs >=3 entries`)
    }
  }
  if (!Array.isArray(t.pages) || !t.pages.length) {
    err(fname, 'pages required')
    continue
  }
  for (let i = 0; i < t.pages.length; i++) {
    const p = t.pages[i]
    if (!p.id) err(fname, `page ${i} missing id`)
    checkFill(fname, p.background, `page ${i} background`)
    if (!Array.isArray(p.elements) || p.elements.length < 2)
      err(fname, `page ${i}: needs at least 2 elements`)
    else p.elements.forEach((el) => checkElement(fname, el, t.width, t.height, `page${i}`))
  }
}

if (errors.length) {
  console.error(`✗ ${errors.length} problem(s) across ${fileCount} template(s):\n`)
  for (const e of errors) console.error('  - ' + e)
  process.exit(1)
}
console.log(`✓ ${fileCount} templates valid`)
