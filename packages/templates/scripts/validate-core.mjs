// SPDX-License-Identifier: MIT
// From artboard (MIT, same author as GladOffice); see NOTICE.
/**
 * Shared template-validation core. Used by both the CLI (scripts/validate.mjs)
 * and the per-template test suite (src/templates.test.ts) so the two can never
 * drift. `validateTemplate` returns an array of human-readable error strings
 * (empty = valid) for a single parsed template; it does NOT prefix the filename
 * (callers add their own context). `validateDocument` applies the same page and
 * element rules to a saved design (.oab), without the catalog metadata a
 * template needs (the gladoffice CLI's `design check`).
 */
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import { ASSET_LIMITS, checkAsset, loadAssets } from './assets-core.mjs'

const here = dirname(fileURLToPath(import.meta.url))
const editorSrc = join(here, '..', '..', 'artboard', 'src')

const COLOR_RE = /^(#[0-9a-fA-F]{3,8}|rgba?\([\d.,\s%]+\)|transparent)$/
const CAPS = new Set(['none', 'arrow', 'triangle', 'circle', 'square', 'bar'])
const STROKE_STYLES = new Set(['solid', 'dashed', 'dotted'])
const ALIGNS = new Set(['left', 'center', 'right', 'justify'])
const ANIMATION_EFFECTS = new Set([
  'fade',
  'fly-left',
  'fly-right',
  'fly-up',
  'fly-down',
  'zoom',
  'wipe',
  'typewriter',
])
const TRANSITIONS = new Set(['fade', 'push', 'zoom', 'wipe', 'split'])

// Writing-system coverage: which catalog `s` script tags satisfy each script a
// text run may contain. A font lacking the tag renders that text as tofu boxes.
const SCRIPT_CHECKS = [
  {
    re: /\p{Script=Han}/u,
    tags: ['chinese-simplified', 'chinese-traditional', 'japanese', 'korean'],
    name: 'Han',
  },
  { re: /\p{Script=Hiragana}|\p{Script=Katakana}/u, tags: ['japanese'], name: 'Kana' },
  { re: /\p{Script=Hangul}/u, tags: ['korean'], name: 'Hangul' },
  { re: /\p{Script=Arabic}/u, tags: ['arabic'], name: 'Arabic' },
  { re: /\p{Script=Thai}/u, tags: ['thai'], name: 'Thai' },
  { re: /\p{Script=Devanagari}/u, tags: ['devanagari'], name: 'Devanagari' },
  { re: /\p{Script=Hebrew}/u, tags: ['hebrew'], name: 'Hebrew' },
  { re: /\p{Script=Greek}/u, tags: ['greek'], name: 'Greek' },
  { re: /\p{Script=Cyrillic}/u, tags: ['cyrillic'], name: 'Cyrillic' },
]

/** Families left to the system on purpose (the system emoji font beats a 10 MB download). */
const SYSTEM_FONTS = ['Noto Color Emoji']

/** Load fonts, shapes and categories from the editor source + font manifest. */
export function loadCatalog() {
  const shapesSource = readFileSync(join(editorSrc, 'data', 'shapes.ts'), 'utf8')
  const SHAPE_IDS = new Set([...shapesSource.matchAll(/id: '([a-z0-9-]+)'/g)].map((m) => m[1]))
  // only self-hosted families (packages/artboard/fonts); a new family needs
  // `npm run fonts:fetch -w @gladoffice/templates` first
  const { families } = JSON.parse(
    readFileSync(join(editorSrc, '..', 'fonts', 'manifest.json'), 'utf8'),
  )
  const FONTS = new Set([...Object.keys(families), ...SYSTEM_FONTS])
  const FONT_SCRIPTS = new Map(Object.entries(families).map(([f, m]) => [f, new Set(m.subsets)]))
  const categoriesSource = readFileSync(join(here, '..', 'src', 'categories.ts'), 'utf8')
  const CATEGORIES = new Set([...categoriesSource.matchAll(/id: '([a-z-]+)'/g)].map((m) => m[1]))
  return { FONTS, FONT_SCRIPTS, SHAPE_IDS, CATEGORIES, ASSETS: loadAssets() }
}

function checkColor(errors, c, where) {
  if (typeof c !== 'string' || !COLOR_RE.test(c)) errors.push(`invalid color "${c}" in ${where}`)
}

function checkFill(errors, fill, where) {
  if (typeof fill === 'string') return checkColor(errors, fill, where)
  if (typeof fill === 'object' && fill) {
    if (!['linear', 'radial'].includes(fill.type)) errors.push(`bad gradient type in ${where}`)
    if (typeof fill.angle !== 'number') errors.push(`gradient angle missing in ${where}`)
    if (!Array.isArray(fill.stops) || fill.stops.length < 2)
      return errors.push(`gradient needs >=2 stops in ${where}`)
    for (const s of fill.stops) {
      checkColor(errors, s.color, `${where} stop`)
      if (typeof s.offset !== 'number' || s.offset < 0 || s.offset > 1)
        errors.push(`gradient stop offset out of range in ${where}`)
    }
    return
  }
  errors.push(`invalid fill in ${where}`)
}

function checkElement(errors, el, W, H, path, cat) {
  const where = `${path}#${el.id ?? '?'}`
  if (!el.id) errors.push(`element missing id at ${where}`)
  for (const k of ['x', 'y', 'width', 'height', 'rotation', 'opacity']) {
    if (typeof el[k] !== 'number' || Number.isNaN(el[k]))
      errors.push(`${where}: ${k} must be a number`)
  }
  if (el.opacity < 0 || el.opacity > 1) errors.push(`${where}: opacity out of [0,1]`)
  if (el.width <= 0 || el.height <= 0) errors.push(`${where}: non-positive size`)
  // layout sanity: allow bleed of 60% page size for decorative shapes
  if (el.x + el.width < -0.6 * W || el.x > 1.6 * W || el.y + el.height < -0.6 * H || el.y > 1.6 * H)
    errors.push(`${where}: completely off-page (x=${el.x}, y=${el.y})`)

  if (el.link !== undefined) {
    const l = el.link
    if (typeof l !== 'object' || l === null) errors.push(`${where}: link must be an object`)
    else if ('page' in l) {
      if (!cat.pageIds?.has(l.page))
        errors.push(`${where}: link points to missing page "${l.page}"`)
    } else if ('url' in l) {
      if (typeof l.url !== 'string' || !/^(https:\/\/|mailto:|tel:)/.test(l.url))
        errors.push(`${where}: link url must start with https://, mailto: or tel:`)
    } else errors.push(`${where}: link needs page or url`)
  }
  if (el.animation !== undefined) {
    const a = el.animation
    if (
      !a ||
      !ANIMATION_EFFECTS.has(a.effect) ||
      !(a.duration >= 100 && a.duration <= 5000) ||
      !(a.delay >= 0 && a.delay <= 10000) ||
      !['auto', 'click'].includes(a.trigger) ||
      !Number.isInteger(a.order)
    )
      errors.push(`${where}: invalid animation ${JSON.stringify(a)}`)
  }

  switch (el.type) {
    case 'text': {
      if (typeof el.text !== 'string' || !el.text.length) errors.push(`${where}: empty text`)
      if (!cat.FONTS.has(el.fontFamily)) errors.push(`${where}: unknown font "${el.fontFamily}"`)
      if (typeof el.fontSize !== 'number' || el.fontSize < 6 || el.fontSize > 600)
        errors.push(`${where}: fontSize out of range`)
      if (typeof el.fontWeight !== 'number') errors.push(`${where}: fontWeight must be numeric`)
      for (const k of ['italic', 'underline', 'strike']) {
        if (typeof el[k] !== 'boolean') errors.push(`${where}: ${k} must be boolean`)
      }
      if (!ALIGNS.has(el.align)) errors.push(`${where}: bad align`)
      if (el.verticalAlign !== undefined && !['top', 'middle', 'bottom'].includes(el.verticalAlign))
        errors.push(`${where}: bad verticalAlign`)
      if (typeof el.lineHeight !== 'number' || el.lineHeight < 0.5 || el.lineHeight > 4)
        errors.push(`${where}: lineHeight out of range`)
      if (typeof el.letterSpacing !== 'number')
        errors.push(`${where}: letterSpacing must be number`)
      checkColor(errors, el.color, where)
      // script/font coverage: a font that can't render the text's script = tofu
      const checkScripts = (family, text) => {
        const scripts = cat.FONT_SCRIPTS.get(family) ?? new Set()
        for (const c of SCRIPT_CHECKS) {
          if (c.re.test(text) && !c.tags.some((t) => scripts.has(t)))
            errors.push(`${where}: font "${family}" cannot render ${c.name} text "${text.slice(0, 24)}"`)
        }
      }
      if (el.paragraphs !== undefined) {
        // rich text (schema 2): runs override the base style and join to `text`
        for (const run of checkRuns(errors, el, where, cat))
          checkScripts(run.fontFamily ?? el.fontFamily, run.text)
      } else if (typeof el.text === 'string') checkScripts(el.fontFamily, el.text)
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
      const estWidth = Math.max(...String(el.text).split('\n').map(lineWidth))
      if (estWidth > el.width * 1.45)
        errors.push(
          `${where}: text likely overflows its box (est ${Math.round(estWidth)}px vs ${el.width}px wide)`,
        )
      break
    }
    case 'shape': {
      if (!cat.SHAPE_IDS.has(el.shapeId)) errors.push(`${where}: unknown shapeId "${el.shapeId}"`)
      checkFill(errors, el.fill, where)
      if (typeof el.strokeWidth !== 'number') errors.push(`${where}: strokeWidth must be number`)
      if (el.strokeWidth > 0 && el.stroke) checkColor(errors, el.stroke, where)
      break
    }
    case 'line': {
      checkColor(errors, el.stroke, where)
      if (typeof el.strokeWidth !== 'number' || el.strokeWidth < 1)
        errors.push(`${where}: strokeWidth must be >= 1`)
      if (!STROKE_STYLES.has(el.strokeStyle)) errors.push(`${where}: bad strokeStyle`)
      if (!CAPS.has(el.startCap) || !CAPS.has(el.endCap)) errors.push(`${where}: bad line cap`)
      break
    }
    case 'image': {
      if (typeof el.src !== 'string') errors.push(`${where}: src must be a string`)
      else if (el.src.startsWith('asset:')) {
        const name = el.src.slice('asset:'.length)
        for (const e of checkAsset(name, cat.ASSETS)) errors.push(`${where}: ${e}`)
        cat.usedAssets?.add(name)
      } else if (el.src && !el.src.startsWith('data:'))
        errors.push(
          `${where}: image src must be "" (placeholder), "asset:<file>" or a data URL — no remote/relative URLs`,
        )
      for (const k of ['cropX', 'cropY', 'cropScale']) {
        if (typeof el[k] !== 'number') errors.push(`${where}: ${k} must be number`)
      }
      if (!el.filters || typeof el.filters !== 'object')
        errors.push(`${where}: filters object required`)
      break
    }
    case 'group': {
      if (!Array.isArray(el.children) || !el.children.length)
        errors.push(`${where}: group needs children`)
      else el.children.forEach((c) => checkElement(errors, c, el.width, el.height, where, cat))
      break
    }
    default:
      errors.push(`${where}: unknown element type "${el.type}"`)
  }
}

/** Check a text element's runs; returns the valid runs (for the script check). */
function checkRuns(errors, el, where, cat) {
  const paras = el.paragraphs
  if (!Array.isArray(paras) || !paras.length) {
    errors.push(`${where}: paragraphs must be a non-empty array`)
    return []
  }
  const runs = []
  for (const p of paras) {
    if (!Array.isArray(p?.runs)) {
      errors.push(`${where}: every paragraph needs a runs array`)
      return []
    }
    for (const r of p.runs) {
      if (typeof r?.text !== 'string') {
        errors.push(`${where}: every run needs a text string`)
        return []
      }
      runs.push(r)
    }
  }
  const joined = paras.map((p) => p.runs.map((r) => r.text).join('')).join('\n')
  if (joined !== el.text) errors.push(`${where}: runs do not join to the element's text`)
  for (const r of runs) {
    if (r.fontFamily !== undefined && !cat.FONTS.has(r.fontFamily))
      errors.push(`${where}: unknown run font "${r.fontFamily}"`)
    if (r.color !== undefined) checkColor(errors, r.color, `${where} run`)
    if (r.fontSize !== undefined && !(typeof r.fontSize === 'number' && r.fontSize >= 2 && r.fontSize <= 800))
      errors.push(`${where}: run fontSize out of range`)
    if (r.fontWeight !== undefined && typeof r.fontWeight !== 'number')
      errors.push(`${where}: run fontWeight must be numeric`)
    if (r.letterSpacing !== undefined && typeof r.letterSpacing !== 'number')
      errors.push(`${where}: run letterSpacing must be a number`)
    for (const k of ['italic', 'underline', 'strike'])
      if (r[k] !== undefined && typeof r[k] !== 'boolean')
        errors.push(`${where}: run ${k} must be boolean`)
  }
  return runs
}

/**
 * Validate one parsed template. `fname` is the source filename (e.g.
 * `poster-x.json`) used only for the id==filename check. Returns error strings.
 */
export function validateTemplate(t, fname, cat) {
  const errors = []
  const expectedId = String(fname).replace(/\.json$/, '')
  if (t.id !== expectedId) errors.push(`id "${t.id}" must equal filename "${expectedId}"`)
  if (typeof t.name !== 'string' || t.name.length < 3) errors.push('name required')
  if (!cat.CATEGORIES.has(t.category)) errors.push(`unknown category "${t.category}"`)
  if (t.author !== undefined && (typeof t.author !== 'string' || t.author.length < 2))
    errors.push('author must be a non-empty string')
  if (!Array.isArray(t.tags) || t.tags.length < 3) errors.push('at least 3 tags required')
  if (typeof t.width !== 'number' || typeof t.height !== 'number' || t.width < 50 || t.height < 50)
    errors.push('bad dimensions')
  if (!Array.isArray(t.palette) || t.palette.length < 2)
    errors.push('palette of >=2 colors required')
  else t.palette.forEach((c) => checkColor(errors, c, 'palette'))
  if (typeof t.i18n !== 'object' || t.i18n === null) {
    errors.push('i18n object with zh and fr entries required')
  } else {
    for (const loc of ['zh', 'fr']) {
      const entry = t.i18n[loc]
      if (!entry) {
        errors.push(`i18n.${loc} missing`)
        continue
      }
      if (typeof entry.name !== 'string' || entry.name.length < 2)
        errors.push(`i18n.${loc}.name required`)
      if (!Array.isArray(entry.tags) || entry.tags.length < 3)
        errors.push(`i18n.${loc}.tags needs >=3 entries`)
    }
  }
  const usedAssets = new Set()
  errors.push(...validatePages(t, cat, { minElements: 2, usedAssets }))
  if (!Array.isArray(t.pages) || !t.pages.length) return errors
  let assetBytes = 0
  for (const name of usedAssets) assetBytes += cat.ASSETS?.files.get(name)?.bytes ?? 0
  if (assetBytes > ASSET_LIMITS.templateBytes)
    errors.push(`template assets total ${assetBytes} bytes > ${ASSET_LIMITS.templateBytes}`)
  return errors
}

/**
 * The page and element rules shared by templates and documents. `minElements`
 * is the template floor (a template page needs at least two elements; a
 * document page may be empty); `usedAssets` collects the `asset:` images.
 */
function validatePages(t, cat, { minElements, usedAssets = new Set() }) {
  const errors = []
  if (!Array.isArray(t.pages) || !t.pages.length) {
    errors.push('pages required')
    return errors
  }
  // per-document view of the catalog that records which assets the pages use
  const catWithUsage = { ...cat, usedAssets, pageIds: new Set(t.pages.map((p) => p.id)) }
  for (let i = 0; i < t.pages.length; i++) {
    const p = t.pages[i]
    if (!p.id) errors.push(`page ${i} missing id`)
    if (
      p.height !== undefined &&
      !(typeof p.height === 'number' && p.height >= 300 && p.height <= 20000)
    )
      errors.push(`page ${i}: height must be a number in 300–20000`)
    if (p.name !== undefined && (typeof p.name !== 'string' || !p.name.trim()))
      errors.push(`page ${i}: name must be a non-empty string`)
    if (
      p.transition !== undefined &&
      (!TRANSITIONS.has(p.transition?.effect) ||
        !(p.transition.duration >= 100 && p.transition.duration <= 3000))
    )
      errors.push(`page ${i}: invalid transition ${JSON.stringify(p.transition)}`)
    checkFill(errors, p.background, `page ${i} background`)
    if (!Array.isArray(p.elements) || p.elements.length < minElements)
      errors.push(
        minElements > 0
          ? `page ${i}: needs at least ${minElements} elements`
          : `page ${i}: elements must be an array`,
      )
    else
      p.elements.forEach((el) =>
        checkElement(errors, el, t.width, p.height ?? t.height, `page${i}`, catWithUsage),
      )
  }
  return errors
}

/** Validate one saved design document (.oab content). Returns error strings. */
export function validateDocument(doc, cat) {
  const errors = []
  // schema 2 added text runs, schema 3 vertical alignment and hidden slides; older
  // documents are read as they are
  if (![1, 2, 3].includes(doc?.schema)) errors.push('schema must be 1, 2 or 3')
  if (typeof doc?.name !== 'string') errors.push('name must be a string')
  if (
    typeof doc?.width !== 'number' ||
    typeof doc?.height !== 'number' ||
    doc.width < 1 ||
    doc.height < 1
  )
    errors.push('bad dimensions')
  if (doc?.kind !== undefined && !['deck', 'site', 'app', 'design'].includes(doc.kind))
    errors.push(`unknown kind "${doc.kind}"`)
  errors.push(...validatePages(doc ?? {}, cat, { minElements: 0 }))
  return errors
}
