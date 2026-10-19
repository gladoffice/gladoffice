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
import {
  checkColor,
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
  const categoriesSource = readFileSync(join(here, '..', 'src', 'categories.ts'), 'utf8')
  const CATEGORIES = new Set([...categoriesSource.matchAll(/id: '([a-z-]+)'/g)].map((m) => m[1]))
  // the style vocabulary (AUTHORING.md, Styles): byeskills' styles plus our own media and
  // layouts; old spellings live in aliases.json so the error can name the right id
  const STYLES = new Set(
    JSON.parse(readFileSync(join(here, '..', 'styles', 'styles.json'), 'utf8')).map((s) => s.id),
  )
  const STYLE_ALIASES = JSON.parse(readFileSync(join(here, '..', 'styles', 'aliases.json'), 'utf8'))
  return { FONTS, FONT_SCRIPTS, SHAPE_IDS, CATEGORIES, STYLES, STYLE_ALIASES, ASSETS: loadAssets() }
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
  if (t.styles !== undefined) {
    if (!Array.isArray(t.styles)) errors.push('styles must be an array of style ids')
    else
      for (const id of t.styles) {
        if (cat.STYLES?.has(id)) continue
        const alias = cat.STYLE_ALIASES?.[id]
        errors.push(
          alias
            ? `style "${id}" is spelled "${alias}" (styles/styles.json)`
            : `unknown style "${id}": use an id from styles/styles.json`,
        )
      }
  }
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
    },
  )
  // Templates must also pass the layout and font-quality checks.
  errors.push(...pages.errors, ...pages.warnings.map(({ message }) => message))
  if (!Array.isArray(t.pages) || !t.pages.length) return errors
  let assetBytes = 0
  for (const name of usedAssets) assetBytes += cat.ASSETS?.files.get(name)?.bytes ?? 0
  if (assetBytes > ASSET_LIMITS.templateBytes)
    errors.push(`template assets total ${assetBytes} bytes > ${ASSET_LIMITS.templateBytes}`)
  return errors
}

/** Validate one saved design document (.glad content), separating errors from warnings. */
export function validateDocument(doc, cat) {
  return validateDocumentRules(doc, { checkAsset, ...cat })
}
