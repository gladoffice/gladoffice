#!/usr/bin/env node
// SPDX-License-Identifier: Apache-2.0
// Imports approved SVG assets into the library folder's bundles (docs/spec/svg-asset-library.md,
// 14. Import into the library). Run by a developer, never at runtime.
//   node tools/svg-assets/import.mjs --approved <file> --from <folder>... --batch <P2>
//     [--provenance <provenance.json>...] [--waivers <file>] [--out apps/svg/library]
//     [--sources apps/svg/pixel-sources] [--dry-run]
//   node tools/svg-assets/import.mjs --reindex [--out apps/svg/library] [--dry-run]
//     rebuilds index.json from the bundles alone, keeping every batch; refuses when the
//     bundles miss an asset of the index
// An asset of a set style (section 4, Set styles) needs a CC0 record of its own set in a
// --provenance file; the import keeps it in apps/svg/library-provenance.json and lists it in
// ASSET-MODIFICATIONS.md (section 14, Provenance of the set styles). An asset the owner
// accepted with named diagnostics has them waived by apps/svg/library-waivers.json (section 14,
// Waivers).
// Delivered files are data: they are parsed and checked, never run. Exit code 1 when an
// approved id was refused.

import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync } from 'node:fs'
import { basename, dirname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { TARGETS } from '../model-library/translate.mjs'
import { writeFileUnshared } from '../packs/unshared.mjs'
import { collectFiles } from './check.mjs'
import { CATEGORIES, STYLES, checkAsset } from './lib/rules.mjs'
import { SET_STYLES } from './lib/styles.mjs'
import { PIXEL_CATEGORIES } from './lib/pixel.mjs'
import { readLibraryIndex, writeLibraryIndex } from './lib/library-index.mjs'
import { compilePx, loadPalettes } from './pixel/px.mjs'
import { parseXml } from './lib/xml.mjs'
import { assetColours } from './lib/colours.mjs'
import { claudeNameProblem } from '../author-names.mjs'

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..')
const DEFAULT_OUT = join(REPO_ROOT, 'apps/svg/library')
/** Where the `.px` sources of pixel assets are kept, in git (section 15). */
const DEFAULT_SOURCES = join(REPO_ROOT, 'apps/svg/pixel-sources')
/** The provenance of the set styles' assets, in git (section 14) */
const DEFAULT_PROVENANCE = join(REPO_ROOT, 'apps/svg/library-provenance.json')
/** The asset modification record whose set-style list the import keeps */
const DEFAULT_MODIFICATIONS = join(REPO_ROOT, 'ASSET-MODIFICATIONS.md')
/** The owner's per-asset waivers of named checker diagnostics, in git (section 14) */
const DEFAULT_WAIVERS = join(REPO_ROOT, 'apps/svg/library-waivers.json')
const LIST_START = '<!-- svg-set-styles:start -->'
const LIST_END = '<!-- svg-set-styles:end -->'
/**
 * The most files the library folder holds, whatever its size: a bundle per category and
 * style (the pixel style's categories included, section 15), the index, and the
 * translations (the translated languages, zh-TW and pending).
 */
export const MAX_LIBRARY_FILES =
  CATEGORIES.length * STYLES.length + PIXEL_CATEGORIES.length + 1 + TARGETS.length + 2
/** the library's licence (owner, 2026-11-17), in its index and translations */
const LICENSE = 'CC0-1.0'
const PENDING_COMMENT = `SPDX-License-Identifier: ${LICENSE}. Languages whose SVG library names and tags are not translated yet (docs/spec/svg-asset-library.md, 14); tools/model-library/translate.mjs merge takes a language off once it is complete.`

/** The ids of an approval file: one per line, blank lines and `#` comments skipped. */
export function readApproved(text) {
  return text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line && !line.startsWith('#'))
}

/** The metadata and viewBox size of an asset's text (entities decoded by the parser). */
function readAsset(text) {
  const root = parseXml(text).root
  const [, width, height] = /^0 0 (\d+) (\d+)$/.exec(root.attrs.get('viewBox') ?? '') ?? []
  const meta = JSON.parse(root.children[0].children[0].text)
  return { meta, width: Number(width), height: Number(height), text }
}

/** One index entry, its fields in the spec's order. */
function indexEntry({ meta, width, height, text }, batch) {
  return {
    id: meta.id,
    name: meta.name,
    tags: meta.tags,
    category: meta.category,
    style: meta.style,
    view: meta.view,
    rig: meta.rig,
    author: meta.author,
    size: meta.size,
    width,
    height,
    swatches: meta.swatches.length,
    colours: assetColours(text),
    poses: Object.keys(meta.poses ?? {}),
    ...(meta.motions ? { motions: Object.keys(meta.motions) } : {}),
    batch,
  }
}

const compare = (a, b) => (a < b ? -1 : a > b ? 1 : 0)
const byOrder = (a, b) =>
  compare(a.category, b.category) || compare(a.style, b.style) || compare(a.id, b.id)
const json = (value) => `${JSON.stringify(value, null, 2)}\n`
const readJson = (path, fallback) =>
  existsSync(path) ? JSON.parse(readFileSync(path, 'utf8')) : fallback

/** Writes `text` unless the file already holds it; returns whether it wrote. */
function writeIfChanged(path, text) {
  if (existsSync(path) && readFileSync(path, 'utf8') === text) return false
  mkdirSync(dirname(path), { recursive: true })
  writeFileUnshared(path, text)
  return true
}

/** A bundle's file name: one per category and style */
const bundleName = ({ category, style }) => `${category}--${style}.json`

/** Every asset's text in the bundles of `bundlesDir`, by id */
function readBundles(bundlesDir) {
  const texts = new Map()
  for (const name of readdirSync(bundlesDir).sort())
    if (name.endsWith('.json'))
      for (const [id, text] of Object.entries(readJson(join(bundlesDir, name), {}).assets ?? {}))
        texts.set(id, text)
  return texts
}

/**
 * Writes the bundles of `texts` (id → text) into `bundlesDir`, ids in code-point order,
 * and deletes a bundle left with no asset. Returns the names it wrote.
 */
function writeBundles(bundlesDir, texts) {
  const groups = new Map()
  for (const id of [...texts.keys()].sort(compare)) {
    const name = bundleName(readAsset(texts.get(id)).meta)
    if (!groups.has(name)) groups.set(name, {})
    groups.get(name)[id] = texts.get(id)
  }
  const wrote = []
  for (const [name, assets] of groups)
    if (writeIfChanged(join(bundlesDir, name), json({ version: 1, assets }))) wrote.push(name)
  if (existsSync(bundlesDir))
    for (const name of readdirSync(bundlesDir))
      if (name.endsWith('.json') && !groups.has(name)) rmSync(join(bundlesDir, name))
  return wrote
}

/** The index of every asset in `texts` (id → text) */
function buildIndex(texts, batches) {
  const assets = [...texts.values()].map((text) => {
    const asset = readAsset(text)
    return indexEntry(asset, batches.get(asset.meta.id) ?? null)
  })
  return writeLibraryIndex(assets.sort(byOrder), LICENSE)
}

/**
 * The pending languages: every translated language when an asset is new or its name or
 * tags changed against `before` (the previous index), else the list as it was.
 */
function pendingLanguages(index, before, pending) {
  const old = new Map(before.assets.map((entry) => [entry.id, entry]))
  const changed = index.assets.some((entry) => {
    const was = old.get(entry.id)
    return !was || was.name !== entry.name || was.tags.join('\n') !== entry.tags.join('\n')
  })
  return changed ? [...TARGETS].sort() : pending
}

/** The records of the delivery provenance files, by id (the last file wins). */
function readProvenance(files) {
  const records = new Map()
  for (const file of files)
    for (const [id, record] of Object.entries(JSON.parse(readFileSync(file, 'utf8'))))
      records.set(id, record)
  return records
}

/**
 * A set-style asset's provenance entry from its delivery record, or the reasons to refuse it:
 * the record names the style's own set, CC0-1.0, its source files and an https page.
 */
function provenanceEntry(meta, record, batch) {
  const style = SET_STYLES[meta.style]
  const why = (text) => ({ reasons: [`[provenance]: ${text}`] })
  if (!record || typeof record !== 'object') return why(`no provenance record for ${meta.id}`)
  if (record.set !== style.source)
    return why(`the record names the set ${record.set}, not ${style.source} (${meta.style})`)
  if (record.licence !== 'CC0-1.0') return why(`the licence is ${record.licence}, not CC0-1.0`)
  const files = record.source_files
  if (!Array.isArray(files) || !files.length || !files.every((f) => typeof f === 'string' && f))
    return why('the record names no source file')
  if (typeof record.source_url !== 'string' || !/^https:\/\/[^\s]+$/.test(record.source_url))
    return why(`the source page ${record.source_url} is not an https URL`)
  return {
    entry: {
      style: meta.style,
      set: style.set,
      author: style.author,
      licence: record.licence,
      url: record.source_url,
      files,
      batch,
      changes: typeof record.changes === 'string' ? record.changes : '',
    },
  }
}

/**
 * Words a set-style name keeps capitalised (section 14, Names of the set styles): the sets' names
 * and the names of peoples, faiths and holidays; add to it when a batch needs one.
 */
const PROPER_NOUNS = new Set([
  'Humaaans',
  'Peeps',
  'Kenney',
  'African',
  'American',
  'Asian',
  'Buddhist',
  'Christian',
  'Christmas',
  'Easter',
  'European',
  'Halloween',
  'Hindu',
  'Indian',
  'Jewish',
  'Latina',
  'Latino',
  'Muslim',
  'Santa',
  'Sikh',
  'Viking',
])

/**
 * `name` in sentence case: the first word as it is, every later word (and each later part of a
 * hyphenated word) in lower case unless it is a proper noun or an abbreviation: a capital after
 * its first letter (`DJ`, `iPhone`), a single capital before a hyphen (`T-shirt`), or a word
 * of PROPER_NOUNS.
 */
export function sentenceCase(name) {
  let words = 0
  const part = (text, i, parts, firstWord) =>
    (firstWord && i === 0) ||
    /[A-Z]/.test(text.slice(1)) ||
    (/^[A-Z]$/.test(text) && i < parts.length - 1) ||
    PROPER_NOUNS.has(text)
      ? text
      : text.toLowerCase()
  return String(name).replace(/[A-Za-z]+(?:-[A-Za-z]+)*/g, (word) => {
    const firstWord = words++ === 0
    return word
      .split('-')
      .map((text, i, parts) => part(text, i, parts, firstWord))
      .join('-')
  })
}

/** The tags of the Open Peeps covid-19 figures (owner decision, 2026-11-22) */
const COVID_TAGS = ['mask', 'medical']

/** A delivered id with a source number in its subject (`people-standing-02-humaaans`) */
const isNumbered = (id) => /(^|-)\d+(-|$)/.test(id)

/** The id a set-style asset gets from its name (section 14, Ids of the set styles) */
function idFromName({ category, name, style }) {
  const words = String(name)
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((word) => word && !['a', 'an', 'the'].includes(word))
  return `${category}-${words.join('-')}-${style}`
}

/**
 * The renamed asset (`{ id, text }`), or the reasons to refuse it: only the metadata's
 * `"id":"<delivered>"` changes.
 */
function renamed(text, meta) {
  const id = idFromName(meta)
  if (id.length > 64) return { reasons: [`[id]: ${id} (from the name) is over 64 characters`] }
  const from = `"id":"${meta.id}"`
  if (text.split(from).length !== 2)
    return { reasons: [`[id]: the metadata does not hold ${from} once`] }
  return { id, text: text.replace(from, `"id":"${id}"`) }
}

/** One line of ASSET-MODIFICATIONS.md's set-style list */
function modificationLine(id, p) {
  const palette = SET_STYLES[p.style]?.palette ? ', coloured with its official palette' : ''
  const files = p.files.map((f) => `\`${f}\``).join(', ')
  const batch = p.delivered ? `${p.batch}, delivered as \`${p.delivered}\`` : p.batch
  return `- \`${id}\` (${batch}): ${p.set} by ${p.author} (${p.url}, ${p.licence}), ${files}; re-cut and rigged for GladOffice${palette}.`
}

/**
 * Writes the provenance file with `entries` (id → entry; an asset already recorded keeps its
 * batch) and the set-style list of the modification record from it. Returns the paths written.
 */
function writeProvenance(provenanceFile, modificationsFile, entries) {
  const assets = { ...readJson(provenanceFile, { assets: {} }).assets }
  for (const [id, entry] of entries)
    assets[id] = { ...entry, batch: assets[id]?.batch ?? entry.batch }
  const sorted = Object.fromEntries(
    Object.keys(assets)
      .sort(compare)
      .map((id) => [id, assets[id]]),
  )
  const wrote = []
  if (writeIfChanged(provenanceFile, json({ version: 1, assets: sorted })))
    wrote.push(provenanceFile)
  const text = readFileSync(modificationsFile, 'utf8')
  const start = text.indexOf(LIST_START)
  const end = text.indexOf(LIST_END)
  if (start === -1 || end < start)
    throw new Error(`${modificationsFile} has no ${LIST_START} … ${LIST_END} list`)
  // a blank line on each side of the list, as Prettier writes Markdown
  const lines = Object.entries(sorted).map(([id, p]) => modificationLine(id, p))
  const list = lines.length ? `\n${lines.join('\n')}\n\n` : ''
  const next = `${text.slice(0, start + LIST_START.length)}\n${list}${text.slice(end)}`
  if (writeIfChanged(modificationsFile, next)) wrote.push(modificationsFile)
  return wrote
}

/**
 * Imports the approved ids into their bundles, beside the assets already there. Returns
 * `{ added, replaced, unchanged, refused, pending }`; `refused` holds `{ id, reasons }`.
 */
export async function importAssets({
  approved,
  from,
  out = DEFAULT_OUT,
  sources = DEFAULT_SOURCES,
  provenance = [],
  provenanceFile = DEFAULT_PROVENANCE,
  modificationsFile = DEFAULT_MODIFICATIONS,
  waiversFile = DEFAULT_WAIVERS,
  batch,
  dryRun = false,
  log = console.log,
}) {
  const bundlesDir = join(out, 'bundles')
  const translationsDir = join(out, 'translations')
  const would = dryRun ? 'would ' : ''
  // the last folder wins
  const found = new Map()
  for (const folder of from)
    for (const file of collectFiles([folder])) found.set(basename(file, '.svg'), file)

  const indexPath = join(out, 'index.json')
  // only a folder of one's own may start empty
  const isNew = out !== DEFAULT_OUT && !existsSync(indexPath) && !existsSync(bundlesDir)
  const { previous, texts } = isNew
    ? { previous: writeLibraryIndex([], LICENSE), texts: new Map() }
    : readWholeLibrary(out)
  const batches = new Map(previous.assets.map((entry) => [entry.id, entry.batch]))
  const result = { added: [], replaced: [], unchanged: [], refused: [], pending: [] }
  const pixelSources = new Map()
  const records = readProvenance(provenance)
  const recorded = new Map()
  const refuse = (id, reasons) => {
    result.refused.push({ id, reasons })
    log(`refused ${id}:\n  ${reasons.join('\n  ')}`)
  }

  const stored = readJson(provenanceFile, { assets: {} }).assets
  const taken = new Map()
  const waivers = readJson(waiversFile, { assets: {} }).assets
  const said = new Set()
  const logOnce = (line) => said.has(line) || (said.add(line), log(line))
  /**
   * The checker's result for a delivered asset, without the diagnostics its waiver names
   * (rule and a part of the message); each waived one and each unused entry is logged once.
   */
  const checkOf = (delivered, text, file) => {
    const check = checkAsset(text, file)
    const waiver = waivers[delivered]
    if (!waiver) return check
    const used = new Set()
    const keep = (kind) => (d) => {
      const entry = waiver.waive.find((w) => w.rule === d.rule && d.message.includes(w.match))
      if (!entry) return true
      used.add(entry)
      logOnce(`waived ${delivered} [${d.rule}]: ${d.message} (${kind}; ${waiver.decision})`)
      return false
    }
    const waived = {
      ...check,
      errors: check.errors.filter(keep('error')),
      warnings: check.warnings.filter(keep('warning')),
    }
    for (const w of waiver.waive)
      if (!used.has(w)) logOnce(`unused waiver of ${delivered}: [${w.rule}] ${w.match}`)
    return waived
  }
  const checkErrors = (check) =>
    check.errors.map((e) => `[${e.rule}]${e.line ? ` line ${e.line}` : ''}: ${e.message}`)
  for (const delivered of approved) {
    const source = found.get(delivered)
    if (!source) {
      refuse(delivered, ['not found in any --from folder'])
      continue
    }
    let id = delivered
    let text = readFileSync(source, 'utf8')
    let check = checkOf(delivered, text, source)
    if (check.errors.length) {
      refuse(delivered, checkErrors(check))
      continue
    }
    // a Claude model is named in full, with its effort (docs/spec/author-names.md)
    const authorProblem = claudeNameProblem(check.meta?.author ?? '')
    if (authorProblem) {
      refuse(delivered, [`[author]: ${authorProblem}`])
      continue
    }
    // a set-style name is put in sentence case (section 14, Names of the set styles)
    const name = SET_STYLES[check.meta?.style] ? sentenceCase(check.meta.name) : check.meta?.name
    if (name !== check.meta?.name) {
      const from = `"name":${JSON.stringify(check.meta.name)}`
      if (text.split(from).length !== 2) {
        refuse(delivered, [`[name]: the metadata does not hold ${from} once`])
        continue
      }
      text = text.replace(from, () => `"name":${JSON.stringify(name)}`)
      log(`name of ${delivered}: ${check.meta.name} → ${name}`)
      check = checkOf(delivered, text, source)
      if (check.errors.length) {
        refuse(delivered, checkErrors(check))
        continue
      }
    }
    // the Open Peeps covid-19 figures are tagged mask and medical (section 14)
    const covid =
      check.meta?.style === 'open-peeps' &&
      (records.get(delivered)?.source_files ?? []).some((f) => /^Templates\/covid-19\//.test(f))
    if (covid) {
      const was = check.meta.tags
      const tags = [...was, ...COVID_TAGS.filter((tag) => !was.includes(tag))]
      const from = `"tags":${JSON.stringify(was)}`
      const reasons =
        tags.length > 8
          ? [`[tags]: ${tags.join(', ')} are more than 8 tags`]
          : text.split(from).length !== 2
            ? [`[tags]: the metadata does not hold ${from} once`]
            : null
      if (reasons) {
        refuse(delivered, reasons)
        continue
      }
      if (tags.length !== was.length) {
        text = text.replace(from, () => `"tags":${JSON.stringify(tags)}`)
        log(`tags of ${delivered}: + ${tags.slice(was.length).join(', ')}`)
        check = checkOf(delivered, text, source)
        if (check.errors.length) {
          refuse(delivered, checkErrors(check))
          continue
        }
      }
    }
    // a numbered set-style id is renamed from the asset's name (section 14)
    if (SET_STYLES[check.meta?.style] && isNumbered(delivered)) {
      const next = renamed(text, check.meta)
      const owner = next.id && (stored[next.id]?.delivered ?? (texts.has(next.id) ? next.id : null))
      const reasons =
        next.reasons ??
        (taken.has(next.id)
          ? [`[id]: ${next.id} is also the new id of ${taken.get(next.id)}`]
          : owner && owner !== delivered
            ? [`[id]: ${next.id} is already the library's (delivered as ${owner})`]
            : null)
      if (reasons) {
        refuse(delivered, reasons)
        continue
      }
      ;({ id, text } = next)
      check = checkOf(delivered, text, join(dirname(source), `${id}.svg`))
      if (check.errors.length) {
        refuse(delivered, checkErrors(check))
        continue
      }
      taken.set(id, delivered)
      log(`rename ${delivered} → ${id}`)
    }
    if (check.meta?.style === 'pixel') {
      const pxFile = join(dirname(source), `${id}.px`)
      const px = existsSync(pxFile) ? readFileSync(pxFile, 'utf8') : null
      const built = px === null ? null : compilePx(px, loadPalettes(), { expectId: id }).svg
      if (built !== text) {
        refuse(id, [
          px === null
            ? `[pixel-source]: ${id}.px is not beside the SVG`
            : `[pixel-source]: the SVG is not the build of ${id}.px`,
        ])
        continue
      }
      pixelSources.set(id, px)
    }
    if (SET_STYLES[check.meta?.style]) {
      const { entry, reasons } = provenanceEntry(check.meta, records.get(delivered), batch)
      if (reasons) {
        refuse(delivered, reasons)
        continue
      }
      recorded.set(id, id === delivered ? entry : { ...entry, delivered })
    }
    const exists = texts.has(id)
    if (texts.get(id) === text) {
      result.unchanged.push(id)
      continue
    }
    texts.set(id, text)
    if (!batches.has(id)) batches.set(id, batch)
    ;(exists ? result.replaced : result.added).push(id)
    log(`${would}${exists ? 'replace' : 'add'} ${id} (${source})`)
  }

  const index = buildIndex(texts, batches)
  const pendingPath = join(translationsDir, 'pending.json')
  const pendingFile = {
    ...readJson(pendingPath, { pending: [] }),
    $comment: PENDING_COMMENT,
  }
  result.pending = pendingLanguages(index, previous, pendingFile.pending)
  if (dryRun) {
    log(`would write an index of ${index.assets.length} assets`)
    return result
  }
  for (const [id, px] of pixelSources)
    if (writeIfChanged(join(sources, `${id}.px`), px)) log(`wrote the source ${id}.px`)
  if (recorded.size)
    for (const path of writeProvenance(provenanceFile, modificationsFile, recorded))
      log(`wrote ${path}`)
  if (index.assets.length || existsSync(bundlesDir)) {
    for (const name of writeBundles(bundlesDir, texts)) log(`wrote bundles/${name}`)
    if (writeIfChanged(indexPath, json(index)))
      log(`wrote index.json: ${index.assets.length} assets`)
    if (writeIfChanged(pendingPath, json({ ...pendingFile, pending: result.pending })))
      log(`pending translations: ${result.pending.join(', ') || 'none'}`)
  }
  return result
}

/**
 * The index (`previous`) and the assets' texts of the library in `out`. Throws unless both are
 * there and hold the same assets: an index written from half a library drops the other half.
 */
function readWholeLibrary(out) {
  const indexPath = join(out, 'index.json')
  const bundlesPath = join(out, 'bundles')
  // an unfetched folder would write an empty index that a later fetch keeps (packs.mjs skips a
  // file on disk), and a half-fetched one would drop entries and their batches
  const refuse = (why) => {
    throw new Error(
      `${out}: ${why}: fetch the library first (bun run assets:fetch); nothing written`,
    )
  }
  if (!existsSync(indexPath)) refuse('no index.json')
  const previous = readLibraryIndex(readJson(indexPath))
  if (!previous) throw new Error(`${indexPath}: unsupported SVG library index`)
  if (!existsSync(bundlesPath)) refuse('no bundles folder')
  const texts = readBundles(bundlesPath)
  // the files are there but do not agree: the index is stale (an older fetch, an edit) and a
  // plain fetch keeps it; the pinned one comes back with --replace
  const stale = (why) => {
    throw new Error(
      `${indexPath} does not match ${bundlesPath}: ${why}; restore the pinned files with ` +
        `node tools/packs/packs.mjs fetch --replace --only svg-library; nothing written`,
    )
  }
  const few = (ids) => `${ids.slice(0, 3).join(', ')}${ids.length > 3 ? ', …' : ''}`
  // the writer takes each id from the SVG's metadata, so a key must be its asset's own id
  const misfiled = [...texts].filter(([id, text]) => readAsset(text).meta.id !== id)
  if (misfiled.length)
    stale(`${misfiled.length} bundle keys hold another asset (${few(misfiled.map(([id]) => id))})`)
  const ids = previous.assets.map((entry) => entry.id)
  const twice = ids.filter((id, at) => ids.indexOf(id) !== at)
  if (twice.length) stale(`the index names ${few([...new Set(twice)])} more than once`)
  const missing = ids.filter((id) => !texts.has(id))
  if (missing.length)
    stale(
      `${missing.length} of the index's ${ids.length} assets are not in the bundles (${few(missing)})`,
    )
  if (texts.size !== ids.length)
    stale(`the bundles hold ${texts.size} assets, the index ${ids.length}`)
  return { previous, texts }
}

/**
 * Rebuilds `index.json` from the bundles alone (svg-asset-library.md, 14, `--reindex`): every
 * entry read again from its file (so a new field such as `colours` fills in), every asset
 * keeping the batch the index had for it (`null` for one it did not know).
 */
export async function reindexLibrary({
  out = DEFAULT_OUT,
  dryRun = false,
  log = console.log,
} = {}) {
  const indexPath = join(out, 'index.json')
  const { previous, texts } = readWholeLibrary(out)
  const batches = new Map(previous.assets.map((entry) => [entry.id, entry.batch ?? null]))
  const index = buildIndex(texts, batches)
  if (dryRun) log(`would write index.json: ${index.assets.length} assets`)
  else if (writeIfChanged(indexPath, json(index)))
    log(`wrote index.json: ${index.assets.length} assets`)
  return index
}

const REINDEX_USAGE = 'usage: import.mjs --reindex [--out apps/svg/library] [--dry-run]'

async function main(argv) {
  const args = [...argv]
  const takeAll = (flag) => {
    const values = []
    for (let i = args.indexOf(flag); i !== -1; i = args.indexOf(flag)) {
      const [, value] = args.splice(i, 2)
      if (!value || value.startsWith('--')) throw new Error(`${flag} needs a value`)
      values.push(value)
    }
    return values
  }
  // option values are read in the order given, before --dry-run is taken out
  const dryRun = args.includes('--dry-run')
  const dropDryRun = () => {
    for (let i = args.indexOf('--dry-run'); i !== -1; i = args.indexOf('--dry-run'))
      args.splice(i, 1)
  }
  if (args.includes('--reindex')) {
    args.splice(args.indexOf('--reindex'), 1)
    const out = takeAll('--out').at(-1)
    dropDryRun()
    if (args.length) {
      console.error(REINDEX_USAGE)
      return 2
    }
    await reindexLibrary({ out: out ? resolve(out) : DEFAULT_OUT, dryRun })
    return 0
  }
  const approvedFile = takeAll('--approved').at(-1)
  const from = takeAll('--from')
  const out = takeAll('--out').at(-1)
  const batch = takeAll('--batch').at(-1)
  const sources = takeAll('--sources').at(-1)
  const provenance = takeAll('--provenance')
  const waivers = takeAll('--waivers').at(-1)
  dropDryRun()
  if (!approvedFile || !from.length || !batch || args.length) {
    console.error(
      'usage: import.mjs --approved <file> --from <folder>... --batch <P2> [--provenance <provenance.json>...] [--waivers <file>] [--out apps/svg/library] [--sources apps/svg/pixel-sources] [--dry-run]',
    )
    return 2
  }
  const result = await importAssets({
    approved: readApproved(readFileSync(approvedFile, 'utf8')),
    from: from.map((folder) => resolve(folder)),
    out: out ? resolve(out) : DEFAULT_OUT,
    sources: sources ? resolve(sources) : DEFAULT_SOURCES,
    provenance: provenance.map((file) => resolve(file)),
    ...(waivers ? { waiversFile: resolve(waivers) } : {}),
    batch,
    dryRun,
  })
  const counts = ['added', 'replaced', 'unchanged', 'refused'].map(
    (key) => `${result[key].length} ${key}`,
  )
  console.log(`${dryRun ? 'Dry run: ' : ''}${counts.join(', ')}.`)
  return result.refused.length ? 1 : 0
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  try {
    process.exitCode = await main(process.argv.slice(2))
  } catch (e) {
    console.error(e.message)
    process.exitCode = 2
  }
}
