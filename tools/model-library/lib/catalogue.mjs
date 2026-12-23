// SPDX-License-Identifier: Apache-2.0
/**
 * The model library's catalogue, files and SOURCES.md (docs/spec/scene3d.md, Model
 * library), as the import tool writes them.
 */
import { writeFileUnshared } from '../../packs/unshared.mjs'
import { existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { measureGlb } from './glb.mjs'

export const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..', '..')
const PACKAGE = join(REPO_ROOT, 'packages', 'model-library')
export const FILES = join(PACKAGE, 'files')
const CATALOGUE = join(PACKAGE, 'catalogue.json')

const CATEGORIES = [
  'furniture',
  'office',
  'electronics',
  'kitchen',
  'food',
  'buildings',
  'street',
  'nature',
  'vehicles',
  'space',
  'people',
  'animals',
  'props',
  'shapes',
]
/** phase 1 limits: bytes per GLB, pixels per picture side */
export const MAX_BYTES = 2_000_000
const MAX_PICTURE = 1024

/** Packs looked at and left out, with the reason (SOURCES.md) */
const LEFT_OUT = [
  {
    name: 'Quaternius (every pack)',
    url: 'https://quaternius.com/',
    reason:
      'The pack pages link CC0, but the licence page (Quaternius Asset License 1.0, updated 2026-08-28) covers the assets "regardless of the specific site or platform through which they were obtained" and forbids redistributing them "as a standalone asset, asset pack, stock file, template, or similar product". A model library is that. Unclear, so left out until the owner decides. Downloads are Google Drive folders.',
  },
  {
    name: 'Kenney Mini Characters: the other 12 characters',
    url: 'https://kenney.nl/assets/mini-characters',
    reason:
      'CC0, but rigged (skinned and animated); six characters are taken for people, the rest wait for phase 2 animation.',
  },
  {
    name: 'Poly Haven models over the limit',
    url: 'https://polyhaven.com/models',
    reason:
      'CC0, but their 1k glTF with its textures is over 2,000,000 bytes or 60,000 triangles; phase 1 takes only models that fit.',
  },
]

/** `chairModernCushion`, `tree_pineTallA`, `building-a` → `chair-modern-cushion`... */
export function kebab(text) {
  return text
    .replace(/([a-z0-9])([A-Z])/g, '$1-$2')
    .replace(/([A-Z])([A-Z][a-z])/g, '$1-$2')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
}

export function readCatalogue() {
  if (!existsSync(CATALOGUE)) return { version: 1, categories: CATEGORIES, packs: [], models: [] }
  return JSON.parse(readFileSync(CATALOGUE, 'utf8'))
}

/**
 * Sets each model's `bytes` to the size of its fetched file (a file that is not there keeps
 * its entry) and returns the ids that changed: a tool that rewrites GLBs calls this, the
 * catalogue test compares the two.
 */
export function syncBytes(catalogue, files = FILES) {
  const changed = []
  for (const entry of catalogue.models) {
    const path = join(files, entry.file)
    if (!existsSync(path)) continue
    const { size } = statSync(path)
    if (size === entry.bytes) continue
    entry.bytes = size
    changed.push(entry.id)
  }
  return changed
}

/** One pack and one model per line, in id order: diffs stay readable. */
export function writeCatalogue(catalogue) {
  catalogue.packs.sort((a, b) => a.id.localeCompare(b.id))
  catalogue.models.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
  const rows = (list) => list.map((item) => `    ${JSON.stringify(item)}`).join(',\n')
  writeFileSync(
    CATALOGUE,
    '{\n' +
      `  "version": 1,\n` +
      `  "categories": ${JSON.stringify(CATEGORIES)},\n` +
      `  "packs": [\n${rows(catalogue.packs)}\n  ],\n` +
      `  "models": [\n${rows(catalogue.models)}\n  ]\n` +
      '}\n',
  )
}

/** Adds or replaces a pack, writing its licence text to licences/<id>.txt. */
export function putPack(catalogue, { id, name, source, url, licenceText, downloaded }) {
  const licenceFile = `licences/${id}.txt`
  mkdirSync(join(PACKAGE, 'licences'), { recursive: true })
  writeFileSync(join(PACKAGE, licenceFile), licenceText.trimEnd() + '\n')
  const pack = { id, name, source, url, licence: 'CC0-1.0', licenceFile, downloaded }
  catalogue.packs = catalogue.packs.filter((p) => p.id !== id).concat(pack)
  return pack
}

/**
 * Checks and measures a packed GLB, writes it to files/models/<id>.glb and puts its
 * catalogue entry. Throws (and writes nothing) when it is over the phase 1 limits.
 */
export function putModel(catalogue, glb, fields) {
  if (glb.length > MAX_BYTES) throw new Error(`${glb.length} bytes, over ${MAX_BYTES}`)
  const { triangles, size, pictures } = measureGlb(glb)
  for (const picture of pictures) {
    if (!picture.size) throw new Error(`a picture of unknown size (${picture.mime})`)
    if (Math.max(...picture.size) > MAX_PICTURE)
      throw new Error(`a ${picture.size.join(' × ')} picture, over ${MAX_PICTURE} px`)
  }
  if (!triangles) throw new Error('no triangles')
  const { id } = fields
  const other = catalogue.models.find(
    (m) => m.id === id && (m.pack !== fields.pack || m.sourceId !== fields.sourceId),
  )
  if (other) throw new Error(`id ${id} is already ${other.pack}/${other.sourceId}`)
  if (!CATEGORIES.includes(fields.category)) throw new Error(`unknown category ${fields.category}`)
  const file = `models/${id}.glb`
  const thumb = `thumbs/${id}.webp`
  const path = join(FILES, file)
  // `thumbs` renders only what is missing
  if (existsSync(path) && !readFileSync(path).equals(glb))
    rmSync(join(FILES, thumb), { force: true })
  mkdirSync(join(FILES, 'models'), { recursive: true })
  writeFileUnshared(path, glb)
  const tags = [...new Set(fields.tags.map((tag) => tag.toLowerCase().trim()).filter(Boolean))]
  const entry = {
    id,
    name: fields.name,
    tags,
    category: fields.category,
    source: fields.source,
    pack: fields.pack,
    sourceId: fields.sourceId,
    sourceUrl: fields.sourceUrl,
    author: fields.author,
    licence: 'CC0-1.0',
    file,
    bytes: glb.length,
    triangles,
    size,
    thumb,
  }
  catalogue.models = catalogue.models.filter((m) => m.id !== id).concat(entry)
  return entry
}

const SOURCE_NAMES = { gladoffice: 'GladOffice', kenney: 'Kenney', polyhaven: 'Poly Haven' }

/** SOURCES.md from the catalogue: the packs taken, then the ones left out. */
export async function writeSources(catalogue) {
  const counts = new Map()
  for (const model of catalogue.models) counts.set(model.pack, (counts.get(model.pack) ?? 0) + 1)
  const lines = [
    '<!-- SPDX-License-Identifier: Apache-2.0 -->',
    '',
    '# Model library sources',
    '',
    'Every model of `catalogue.json` comes from one of these packs, each dedicated to the public',
    'domain with CC0 1.0 by its own licence text, kept in `licences/`. Written by',
    '`tools/model-library/import.mjs` (docs/spec/scene3d.md, Model library); do not edit by hand.',
    '',
    '## Packs taken',
    '',
    '| Pack | Name | Source | URL | Licence | Licence text | Downloaded | Models |',
    '| ---- | ---- | ------ | --- | ------- | ------------ | ---------- | -----: |',
    ...catalogue.packs.map(
      (pack) =>
        `| \`${pack.id}\` | ${pack.name} | ${SOURCE_NAMES[pack.source]} | ${pack.url} | CC0 1.0 | \`${pack.licenceFile}\` | ${pack.downloaded} | ${counts.get(pack.id) ?? 0} |`,
    ),
    '',
    `${catalogue.models.length} models in all.`,
    '',
    '## Packs left out',
    '',
    ...LEFT_OUT.flatMap((pack) => [`- **${pack.name}** (${pack.url}): ${pack.reason}`]),
    '',
  ]
  const path = join(PACKAGE, 'SOURCES.md')
  // formatted as `bun run format` would, so a second run changes nothing
  const prettier = await import('prettier')
  const options = (await prettier.resolveConfig(path)) ?? {}
  writeFileSync(path, await prettier.format(lines.join('\n'), { ...options, filepath: path }))
}
