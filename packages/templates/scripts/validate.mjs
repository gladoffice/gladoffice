#!/usr/bin/env node
// SPDX-License-Identifier: MIT
// From the design editor (MIT, same author as GladOffice); see NOTICE.
/**
 * Template validator CLI. Checks every templates/*.json against the document
 * schema, catalog constraints (fonts, shapes, categories), script/font coverage,
 * layout sanity, a video's motion (motion-gate.mjs), a website's first view
 * (first-view-gate.mjs), the pieces of joined paths
 * (tools/fix-winding.ts --check, run by Bun) and figures as the library draws them
 * (tools/figure-check.ts --check), and the fields the reader keeps
 * (tools/stray-fields-check.ts), and websites' rows below the design width
 * (tools/row-overflow.ts, a warning for now). The actual rules live in validate-core.mjs (shared
 * with the test suite).
 * Exits non-zero with a report.
 *
 *   node scripts/validate.mjs                 # all templates
 *   node scripts/validate.mjs poster-x.json   # only the named files
 *   node scripts/validate.mjs --strict        # stale translations fail too
 *
 * Stale translations (an item whose source changed since it was translated;
 * template-semantics.md, Translations, Source hashes) are a warning with a count per
 * language: `node tools/translations.mjs stale` lists them.
 */
import { spawnSync } from 'node:child_process'
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import { loadCatalog, validateTemplate } from './validate-core.mjs'
import { checkStylePictures, stimuliNotImported } from './style-pictures-core.mjs'
import { checkLibrary, pictureUses } from './picture-records.mjs'
import { MEASURE_VERSION } from './picture-measure.mjs'
import { libraryPaths, librarySources } from './build-library.mjs'
import { checkPartlyRestylable } from './partly-restylable.mjs'
import { chineseScriptProblems, readFamilies, readTranslation } from './build-translations.mjs'
import { pendingMetaProblems, readPendingMeta } from './pending-meta.mjs'
import { staleCounts, staleTranslations } from './translation-sources.mjs'
import { TRANSLATED_LANGS, drawProblems } from './translations-core.mjs'
import { motionGate } from './motion-gate.mjs'
import { firstViewGate } from './first-view-gate.mjs'
import { REPO_ROOT, readLock, status } from '../../../tools/packs/packs-lib.mjs'

const here = dirname(fileURLToPath(import.meta.url))
const templatesDir = join(here, '..', 'templates')
// the Bun checks below read these templates too: a linked tools/ folder would find another checkout's
process.env.TEMPLATES_DIR = templatesDir
const catalog = loadCatalog()

// optional CLI args: validate only the named files
const args = process.argv.slice(2)
const strict = args.includes('--strict')
const only = args
  .filter((a) => a !== '--strict')
  .map((a) => /** @type {string} */ (a.split('/').pop()).replace(/\.json$/, ''))
const allFiles = readdirSync(templatesDir).filter((f) => f.endsWith('.json'))
const files = only.length
  ? allFiles.filter((f) => only.includes(f.replace(/\.json$/, '')))
  : allFiles

const errors = []
const notes = []
const unknownEffort = []
const seenIds = new Set()
const parsed = []
for (const fname of files) {
  let t
  try {
    t = JSON.parse(readFileSync(join(templatesDir, fname), 'utf8'))
  } catch (e) {
    errors.push(`${fname}: invalid JSON: ${/** @type {Error} */ (e).message}`)
    continue
  }
  parsed.push(t)
  if (seenIds.has(t.id)) errors.push(`${fname}: duplicate id`)
  seenIds.add(t.id)
  const own = []
  for (const msg of validateTemplate(t, fname, catalog, own)) errors.push(`${fname}: ${msg}`)
  for (const msg of own) notes.push(`${fname}: ${msg}`)
  if (typeof t.author === 'string' && t.author.endsWith(' unknown')) unknownEffort.push(fname)
}

// video templates' motion (docs/spec/motion/checker.md, Wiring): a fail blocks, warnings print
const motion = motionGate(parsed)
errors.push(...motion.errors)
if (motion.notes.length)
  console.warn(
    `! motion, ${motion.checked} video template(s) checked:\n  ${motion.notes.join('\n  ')}`,
  )

// websites' first view (docs/spec/motion/camera-and-web.md, 6.1): its entrances end within
// 1.5 s and last at least 300 ms; a fail blocks
errors.push(...firstViewGate(parsed).errors)

// pieces of one path (svg-asset-library.md, 13): joined shapes whose pieces cancel. The check
// needs the editor's path code (TypeScript), so Bun runs it, as import-delivery does
const windingIds = only.length ? files.map((f) => f.replace(/\.json$/, '')) : []
const winding = spawnSync('bun', ['tools/fix-winding.ts', '--check', ...windingIds], {
  cwd: join(here, '..'),
  encoding: 'utf8',
  maxBuffer: 64 * 1024 * 1024,
})
if (winding.status !== 0) {
  const lines = (winding.stdout ?? '').split('\n').filter(Boolean)
  errors.push(
    ...(lines.length
      ? lines
      : [`fix-winding --check failed: ${winding.error?.message ?? winding.stderr}`]),
  )
}

// figures as the library draws them (svg-asset-library.md, 13): checked where the git-ignored
// asset library is
const figures = spawnSync('bun', ['tools/figure-check.ts', '--check', ...windingIds], {
  cwd: join(here, '..'),
  encoding: 'utf8',
  maxBuffer: 64 * 1024 * 1024,
})
if (figures.status !== 0) {
  const lines = (figures.stdout ?? '').split('\n').filter(Boolean)
  errors.push(
    ...(lines.length
      ? lines
      : [`figure-check --check failed: ${figures.error?.message ?? figures.stderr}`]),
  )
}

// fly-throughs as the reader keeps them (docs/spec/fly-through.md, 4.1): TypeScript, so Bun
const flyThroughs = spawnSync('bun', ['tools/fly-through-check.ts', ...windingIds], {
  cwd: join(here, '..'),
  encoding: 'utf8',
  maxBuffer: 16 * 1024 * 1024,
})
if (flyThroughs.status !== 0) {
  const lines = (flyThroughs.stdout ?? '').split('\n').filter(Boolean)
  errors.push(
    ...(lines.length
      ? lines
      : [`fly-through-check failed: ${flyThroughs.error?.message ?? flyThroughs.stderr}`]),
  )
}

// pages and elements as the reader keeps them (docs/spec/editors/design.md, Strict fields): a field
// the model does not know, a picture's `filters` on its group, would make the design unreadable.
// TypeScript (the reader's own check), so Bun
const strayFields = spawnSync('bun', ['tools/stray-fields-check.ts', ...windingIds], {
  cwd: join(here, '..'),
  encoding: 'utf8',
  maxBuffer: 16 * 1024 * 1024,
})
if (strayFields.status !== 0) {
  const lines = (strayFields.stdout ?? '').split('\n').filter(Boolean)
  errors.push(
    ...(lines.length
      ? lines
      : [`stray-fields-check failed: ${strayFields.error?.message ?? strayFields.stderr}`]),
  )
}

// websites' rows in the desktop range (auto-layout.md, The desktop range): an element that runs
// past the window or out of its row at 1024, 1280 or 1366 px. The layout engine is TypeScript,
// so Bun runs it. A warning until the library is clean, then an error
const rowOverflow = spawnSync('bun', ['tools/row-overflow.ts', ...windingIds], {
  cwd: join(here, '..'),
  encoding: 'utf8',
  maxBuffer: 64 * 1024 * 1024,
})
if (rowOverflow.status !== 0) {
  const lines = (rowOverflow.stdout ?? '').split('\n').filter(Boolean)
  if (!lines.length)
    errors.push(`row-overflow failed: ${rowOverflow.error?.message ?? rowOverflow.stderr}`)
  else {
    const sites = new Set(lines.map((l) => l.split(':')[0])).size
    const shown = only.length ? lines : lines.slice(0, 10)
    console.warn(
      `! ${lines.length} element(s) in ${sites} website(s) run out of their row below the design width (bun tools/row-overflow.ts lists them):\n  ${shown.join('\n  ')}${shown.length < lines.length ? `\n  and ${lines.length - shown.length} more` : ''}`,
    )
  }
}

// Chinese is written in Simplified Chinese (template-semantics.md, Translations)
for (const t of parsed)
  for (const msg of await chineseScriptProblems(t)) errors.push(`${t.id}.json: ${msg}`)

// `EN: ` metadata only on templates listed as pending (template-semantics.md, Translations)
errors.push(...pendingMetaProblems(parsed, readPendingMeta(), { full: !only.length }))

// the style pictures of the image library (IMAGES.md, Style pictures), on a full run
let stylePictures = 0
if (!only.length) {
  const stimuli = join(here, '..', '..', 'stylepick', 'stimuli', 'manifest.json')
  errors.push(...checkStylePictures(catalog.STYLES, catalog.ASSETS))
  if (existsSync(stimuli))
    errors.push(
      ...stimuliNotImported(JSON.parse(readFileSync(stimuli, 'utf8')), catalog.ASSETS.manifest),
    )
  // every picture's library record (IMAGES.md §12)
  const libraryFile = libraryPaths().library
  if (!existsSync(libraryFile))
    errors.push('assets/library.json is missing: run node scripts/build-library.mjs')
  else
    errors.push(
      ...checkLibrary(
        catalog.ASSETS.manifest,
        JSON.parse(readFileSync(libraryFile, 'utf8')),
        pictureUses(parsed),
        { measure: MEASURE_VERSION, ...librarySources() },
      ),
    )
  // templates whose decoration is painted into a picture (template-semantics.md, Visual styles)
  const readJson = (file) => JSON.parse(readFileSync(join(here, '..', file), 'utf8'))
  errors.push(
    ...checkPartlyRestylable(
      readJson('partly-restylable.json'),
      parsed,
      readJson('assets/library-exclude.json'),
    ),
  )
  stylePictures = Object.values(catalog.ASSETS.manifest).filter(
    (m) => m.origin === 'stylepick',
  ).length
}

// pictures live in release packs (IMAGES.md, Pictures outside git): one only on this
// disk builds here and breaks every other checkout
const pictures = status(REPO_ROOT, readLock(REPO_ROOT), { hash: false, groups: ['img'] })
for (const rel of pictures.unpacked)
  errors.push(`${rel}: not in packs.json (run \`bun run assets:pack\`)`)
if (pictures.missing.length)
  errors.push(
    `${pictures.missing.length} template picture(s) are not fetched (run \`bun run assets:fetch\`)`,
  )

// named templates only: translations.test.ts reads every translation of the library
if (only.length)
  for (const t of parsed)
    for (const lang of TRANSLATED_LANGS) {
      const tr = readTranslation(lang, t.id)
      if (tr)
        errors.push(
          ...drawProblems(t, tr, lang, readFamilies()).map((p) => `${t.id} (${lang}): ${p}`),
        )
    }

// translations made from an earlier source (template-semantics.md, Translations, Source hashes)
const stale = staleTranslations({
  ids: only.length ? parsed.map((t) => t.id) : null,
  templates: new Map(parsed.map((t) => [t.id, t])),
})
if (stale.length) {
  const counts = Object.entries(staleCounts(stale))
    .filter(([, n]) => n)
    .map(([lang, n]) => `${lang} ${n}`)
    .join(', ')
  const templates = new Set(stale.map((s) => s.id)).size
  const line = `${stale.length} stale translation item(s) in ${templates} template(s) (${counts}): list them with node tools/translations.mjs stale; jobs with node tools/delivery/jobs.mjs prepare tr --stale`
  if (strict) errors.push(line)
  else console.warn(`! ${line}`)
}

if (errors.length) {
  console.error(`✗ ${errors.length} problem(s) across ${files.length} template(s):\n`)
  for (const e of errors) console.error('  - ' + e)
  process.exit(1)
}
if (notes.length) console.warn(`! ${notes.length} note(s):\n  ${notes.join('\n  ')}`)
if (unknownEffort.length)
  console.warn(
    `! ${unknownEffort.length} template(s) have an unknown author effort; fill it in:\n  ${unknownEffort.join('\n  ')}`,
  )
console.log(
  `✓ ${files.length} templates valid${stylePictures ? `, ${stylePictures} style pictures valid` : ''}`,
)
