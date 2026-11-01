// SPDX-License-Identifier: MIT
// From artboard (MIT, same author as GladOffice); see NOTICE.
// Modified by GladOffice.
/**
 * Shared template-validation core. Used by both the CLI (scripts/validate.mjs)
 * and the per-template test suite (src/templates.test.ts) so the two can never
 * drift. `validateTemplate` returns an array of human-readable error strings
 * (empty = valid) for a single parsed template; it does NOT prefix the filename
 * (callers add their own context). `validateDocument` applies the same page and
 * element rules to a saved design (.glad), without the catalog metadata a
 * template needs (the gladoffice CLI's `design check`). The rules themselves are in
 * validate-rules.mjs (no Node APIs, shared with the browser); this module adds the
 * catalog read from the sources and the template-asset checks.
 */
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import { ASSET_LIMITS, checkAsset, loadAssets } from './assets-core.mjs'
import { readAliases, readIdMap, readLooks, readStyles } from './style-names.mjs'
import { readOccasions } from './occasion-names.mjs'
import { readUses } from './use-names.mjs'
import { paletteGaps } from '../tools/import-delivery-core.mjs'
import { createdProblem } from '../tools/lib/created.mjs'
import {
  checkColor,
  navStateProblems,
  hoverMotionProblems,
  scaledTextProblems,
  SYSTEM_FONTS,
  validateDocument as validateDocumentRules,
  validatePages,
} from './validate-rules.mjs'

const here = dirname(fileURLToPath(import.meta.url))
const editorSrc = join(here, '..', '..', 'artboard', 'src')

/** Load fonts, shapes and categories from the editor source + font manifest. */
export function loadCatalog() {
  const shapesSource = readFileSync(join(editorSrc, 'data', 'shapes.ts'), 'utf8')
  // shape ids, not the ids of the shape groups (`{ id: 'organic', label: … }`)
  const SHAPE_IDS = new Set(
    [...shapesSource.matchAll(/id: '([a-z0-9-]+)'(?!, label:)/g)].map((m) => m[1]),
  )
  // only self-hosted families (packages/fonts/hosted); a new family needs
  // `bun run --filter @gladoffice/templates fonts:fetch` first
  const { families } = JSON.parse(
    readFileSync(join(here, '..', '..', 'fonts', 'hosted', 'manifest.json'), 'utf8'),
  )
  const FONTS = new Set([...Object.keys(families), ...SYSTEM_FONTS])
  const FONT_SCRIPTS = new Map(Object.entries(families).map(([f, m]) => [f, new Set(m.subsets)]))
  // the hosted variable axes besides wght (docs/spec/fonts.md, Italics and variable axes)
  const FONT_AXES = new Map(Object.entries(families).map(([f, m]) => [f, m.axes ?? {}]))
  const categoriesSource = readFileSync(join(here, '..', 'src', 'categories.ts'), 'utf8')
  const CATEGORIES = new Set([...categoriesSource.matchAll(/id: '([a-z-]+)'/g)].map((m) => m[1]))
  // the picker's styles and the templates' looks (template-semantics.md, Styles and looks):
  // stylepick's vocabulary less the looks and the ids its map names another id for; old
  // spellings live in aliases.json and the map, so the error can name the right id
  const idMap = readIdMap()
  const LOOKS = new Set(readLooks().map((s) => s.id))
  const STYLE_ALIASES = { ...readAliases() }
  for (const [id, entry] of Object.entries(idMap))
    if (entry.kind === 'alias') STYLE_ALIASES[id] = entry.to
  const STYLES = new Set(
    [
      ...readStyles().map((s) => s.id),
      ...Object.keys(idMap).filter((id) => idMap[id].kind === 'style'),
    ].filter((id) => !LOOKS.has(id) && !(id in STYLE_ALIASES)),
  )
  return {
    FONTS,
    FONT_SCRIPTS,
    FONT_AXES,
    SHAPE_IDS,
    CATEGORIES,
    STYLES,
    STYLE_ALIASES,
    LOOKS,
    // the days of the year a template is made for (template-semantics.md, Occasions)
    OCCASIONS: new Set(readOccasions().map((o) => o.id)),
    // what it is made for (template-semantics.md, Uses)
    USES: new Set(readUses().map((u) => u.id)),
    ASSETS: loadAssets(),
  }
}

/**
 * Why a template's `uses` breaks the rules (template-semantics.md, Uses): required, 0-3 ids
 * of the use vocabulary (`known`), no repeats.
 */
export function usesProblems(uses, known = new Set()) {
  const hint = 'use 0-3 ids from uses/uses.json, [] when none fits'
  if (uses === undefined) return [`uses required: ${hint}`]
  if (!Array.isArray(uses) || uses.length > 3)
    return [`uses must be an array of 0-3 use ids: ${hint}`]
  const errors = []
  if (new Set(uses).size !== uses.length) errors.push('uses repeats an id')
  for (const id of uses)
    if (!known.has(id)) errors.push(`unknown use "${id}": use an id from uses/uses.json`)
  return errors
}

/** reasoning efforts an author string may end with; `unknown` marks one to fill in later */
export const AUTHOR_EFFORTS = ['minimal', 'low', 'medium', 'high', 'xhigh', 'max', 'unknown']

/** models that have no effort setting: their author string is the model alone */
export const AUTHOR_NO_EFFORT = new Set([])

/**
 * The one author format (AUTHORING.md, File & identity): `<model> <effort>`, words separated
 * by single spaces, no commas, semicolons, brackets or hyphens; GPT models as
 * `GPT <version> <Name>` (`GPT 6 Astra xhigh`, `GPT 6.1 Sol max`). Returns why `author` breaks
 * it, or null. An `unknown` effort passes here; scripts/validate.mjs warns about it. A template
 * made before the move ends with ` O` (AUTHOR_OLD_BEFORE).
 */
/** templates made before this time (the move into this project) end their author with ` O` */
export const AUTHOR_OLD_BEFORE = '2026-10-08T18:42:00Z'

export function authorProblem(author) {
  if (author.endsWith(' O')) author = author.slice(0, -2)
  if (/[,;()[\]{}\-_]/.test(author) || /\s{2,}|^\s|\s$/.test(author))
    return 'use "<model> <effort>" with single spaces and no punctuation, e.g. "GPT 6 Astra xhigh"'
  if (/^gpt\b/i.test(author) && !/^GPT \d+(\.\d+)? [A-Z][a-z]+ /.test(`${author} `))
    return 'write GPT models as "GPT <version> <Name>", e.g. "GPT 6.1 Sol max"'
  const words = author.split(' ')
  const effort = words.at(-1)
  if (AUTHOR_EFFORTS.includes(effort)) return words.length > 1 ? null : 'name the model'
  if (AUTHOR_NO_EFFORT.has(author)) return null
  return `end with the effort (${AUTHOR_EFFORTS.join(', ')}); write unknown and fill it in later if it cannot be found`
}

/**
 * Validate one parsed template. `fname` is the source filename (e.g.
 * `poster-x.json`) used only for the id==filename check. Returns error strings; notes
 * that never fail a template (a field its kind ignores) go into `notes` when given.
 */
export function validateTemplate(t, fname, cat, notes = []) {
  const errors = []
  const expectedId = String(fname).replace(/\.json$/, '')
  if (t.id !== expectedId) errors.push(`id "${t.id}" must equal filename "${expectedId}"`)
  // template-semantics.md, Creation time
  const created = createdProblem(t.created)
  if (created) errors.push(created)
  if (typeof t.name !== 'string' || t.name.length < 3) errors.push('name required')
  if (!cat.CATEGORIES.has(t.category)) errors.push(`unknown category "${t.category}"`)
  if (t.author !== undefined && (typeof t.author !== 'string' || t.author.length < 2))
    errors.push('author must be a non-empty string')
  else if (t.author !== undefined) {
    const problem = authorProblem(t.author)
    if (problem) errors.push(`author "${t.author}": ${problem}`)
    else if (
      !created &&
      typeof t.created === 'string' &&
      t.created < AUTHOR_OLD_BEFORE !== t.author.endsWith(' O')
    )
      errors.push(
        `author "${t.author}": the old mark " O" belongs exactly on templates created before ${AUTHOR_OLD_BEFORE}`,
      )
  }
  if (!Array.isArray(t.tags) || t.tags.length < 3) errors.push('at least 3 tags required')
  errors.push(...gallerySourceProblems(t))
  if (t.styles !== undefined) {
    if (!Array.isArray(t.styles)) errors.push('styles must be an array of style ids')
    else
      for (const id of t.styles) {
        if (cat.STYLES?.has(id)) continue
        const alias = cat.STYLE_ALIASES?.[id]
        errors.push(
          cat.LOOKS?.has(id)
            ? `"${id}" is a look, not a style: put it in looks (looks/looks.json)`
            : alias
              ? `style "${id}" is spelled "${alias}" (styles/styles.json)`
              : `unknown style "${id}": use an id from styles/styles.json`,
        )
      }
  }
  if (t.looks !== undefined) {
    if (!Array.isArray(t.looks)) errors.push('looks must be an array of look ids')
    else
      for (const id of t.looks)
        if (!cat.LOOKS?.has(id))
          errors.push(
            cat.STYLES?.has(id)
              ? `"${id}" is a style, not a look: put it in styles (styles/styles.json)`
              : `unknown look "${id}": use an id from looks/looks.json`,
          )
  }
  if (t.occasions !== undefined) {
    if (!Array.isArray(t.occasions) || t.occasions.length > 2)
      errors.push('occasions must be an array of 0-2 occasion ids')
    else
      for (const id of t.occasions)
        if (!cat.OCCASIONS?.has(id))
          errors.push(`unknown occasion "${id}": use an id from occasions/occasions.json`)
  }
  errors.push(...usesProblems(t.uses, cat.USES))
  if (typeof t.width !== 'number' || typeof t.height !== 'number' || t.width < 50 || t.height < 50)
    errors.push('bad dimensions')
  if (!Array.isArray(t.palette) || t.palette.length < 2)
    errors.push('palette of >=2 colors required')
  else {
    t.palette.forEach((c) => checkColor(errors, c, 'palette'))
    // AUTHORING.md, Restylable templates rule 4: a palette swap maps every colour
    const gaps = Array.isArray(t.pages) ? paletteGaps(t) : []
    if (gaps.length)
      errors.push(
        `palette misses ${gaps.length} colour(s) its fills, strokes or text use: ${gaps.join(', ')} (node tools/complete-palettes.mjs)`,
      )
  }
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
  const pages = validatePages(
    t,
    { checkAsset, ...cat },
    {
      minElements: 2,
      usedAssets,
      // every template page says what its content is (docs/spec/template-semantics.md)
      requireRoles: true,
      // translations are keyed by page and element id
      uniqueIds: true,
      // the user's own properties come from their edits, never from a template
      noCustom: true,
    },
  )
  // Templates must also pass the layout and font-quality checks.
  errors.push(
    ...navStateProblems(t),
    ...hoverMotionProblems(t),
    ...scaledTextProblems(t),
    ...pages.errors,
    ...pages.warnings.filter((w) => w.code !== 'ignored').map(({ message }) => message),
  )
  notes.push(...pages.warnings.filter((w) => w.code === 'ignored').map(({ message }) => message))
  if (!Array.isArray(t.pages) || !t.pages.length) return errors
  let assetBytes = 0
  for (const name of usedAssets) assetBytes += cat.ASSETS?.files.get(name)?.bytes ?? 0
  if (assetBytes > ASSET_LIMITS.templateBytes)
    errors.push(`template assets total ${assetBytes} bytes > ${ASSET_LIMITS.templateBytes}`)
  return errors
}

const GALLERY_ID = /^website-([a-z0-9]+)-tg(\d\d)$/
const GALLERY_COPYRIGHT = 'Copyright (c) 2026 Kyle Provost'

/**
 * A template imported from TheGallery (docs/spec/template-semantics.md, Imported website
 * templates) carries `source`, its credit, and no other template does; `notes` are strings.
 */
export function gallerySourceProblems(t) {
  const errors = []
  const m = GALLERY_ID.exec(String(t.id))
  const s = t.source
  if (s !== undefined && !m)
    errors.push('source is only for templates imported from TheGallery (website-<site>-tg<NN>)')
  else if (m) {
    const site = m[1]
    const want = {
      collection: 'TheGallery',
      site,
      url: `https://github.com/GuyWithTwoCats/TheGallery/tree/main/sites/${site}`,
      license: 'MIT',
      copyright: GALLERY_COPYRIGHT,
    }
    const ok =
      s !== null &&
      typeof s === 'object' &&
      Object.keys(s).length === 5 &&
      Object.entries(want).every(([k, v]) => s[k] === v)
    if (!ok) errors.push(`source must credit TheGallery: ${JSON.stringify(want)}`)
  }
  if (
    t.notes !== undefined &&
    !(Array.isArray(t.notes) && t.notes.every((n) => typeof n === 'string' && n.trim()))
  )
    errors.push('notes must be a list of non-empty strings')
  return errors
}

/** Validate one saved design document (.glad content), separating errors from warnings. */
export function validateDocument(doc, cat) {
  return validateDocumentRules(doc, { checkAsset, ...cat })
}
