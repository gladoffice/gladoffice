#!/usr/bin/env node
// SPDX-License-Identifier: Apache-2.0
/**
 * The model library's import tool (docs/spec/scene3d.md, Model library). Run by a
 * developer, never at runtime; run from anywhere.
 *
 *   node tools/model-library/import.mjs kenney [<kit>...]
 *       Downloads the Kenney kits of picks.mjs (all, or the named ones), checks each
 *       kit's License.txt says CC0, packs the picked models into GLBs.
 *   node tools/model-library/import.mjs polyhaven [--limit <n>]
 *       Takes up to <n> (default 60) more Poly Haven models of the categories in
 *       picks.mjs whose 1k glTF fits the limits, most downloaded first.
 *   node tools/model-library/import.mjs gladoffice
 *       Makes GladOffice's own models (sources/gladoffice.mjs: code, no download) and puts
 *       them in the catalogue as the `gladoffice-originals` pack.
 *   node tools/model-library/import.mjs thumbs [--limit <n>] [--force] [--port <p>] [--max-load <l>]
 *       [--only <id,...>]
 *       Renders the missing 256 px WebP thumbnails in headless Chromium (thumbs.mjs) on
 *       127.0.0.1:<p> (default 4890), waiting while the 1-minute load is over <l> (30).
 *   node tools/model-library/import.mjs scene-thumbs [--force] [--port <p>] [--max-load <l>]
 *       [--only <id,...>]
 *       Renders the sample scenes' missing 480 × 270 WebP thumbnails with core's
 *       renderPicture (scene-thumbs.mjs; scene3d.md, New from template), the same way.
 *   node tools/model-library/import.mjs scene-sheet <out.webp> [--port <p>] [--max-load <l>]
 *       Writes every scene thumbnail in one grid with its id, for a look over the samples.
 *   node tools/model-library/import.mjs sources
 *       Writes SOURCES.md from the catalogue again.
 *
 * Downloads go to GLADOFFICE_MODEL_LIBRARY_WORK (default ../tmp/model-library/ beside
 * the checkout), a folder per pack or model; a second run downloads nothing it has.
 * Models go to packages/model-library/files/ (git ignores it; `bun run assets:pack`
 * packs it), entries to catalogue.json, licence texts to licences/. Requests go one at
 * a time with a generic User-Agent; HTTP 403 or 429 stops the run.
 */
import { mkdirSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { packGlb, parseGlb, scaleGltf } from './lib/glb.mjs'
import {
  MAX_BYTES,
  REPO_ROOT,
  kebab,
  putModel,
  putPack,
  readCatalogue,
  writeCatalogue,
  writeSources,
} from './lib/catalogue.mjs'
import { StopError } from './lib/net.mjs'
import { KENNEY, POLYHAVEN } from './picks.mjs'
import * as gladoffice from './sources/gladoffice.mjs'
import * as kenney from './sources/kenney.mjs'
import * as polyhaven from './sources/polyhaven.mjs'

const [command, ...rest] = process.argv.slice(2)
const option = (name, fallback) => {
  const at = rest.indexOf(name)
  return at >= 0 && rest[at + 1] ? rest[at + 1] : fallback
}
const work = resolve(
  process.env.GLADOFFICE_MODEL_LIBRARY_WORK || join(REPO_ROOT, '..', 'tmp', 'model-library'),
)
const today = new Date().toISOString().slice(0, 10)

async function importKenney(kits) {
  const catalogue = readCatalogue()
  const chosen = kits.length ? KENNEY.filter((k) => kits.includes(k.kit)) : KENNEY
  for (const name of kits)
    if (!KENNEY.some((k) => k.kit === name)) throw new Error(`${name} is not in picks.mjs`)
  for (const kit of chosen) {
    const dir = join(work, `kenney-${kit.kit}`)
    mkdirSync(dir, { recursive: true })
    const zip = await kenney.downloadKit(kit.kit, dir)
    const files = await kenney.readKit(zip)
    const licenceText = kenney.kitLicence(files)
    const packId = `kenney-${kit.kit}`
    const previous = catalogue.packs.find((p) => p.id === packId)
    putPack(catalogue, {
      id: packId,
      name: kit.name,
      source: 'kenney',
      url: kenney.kitUrl(kit.kit),
      licenceText,
      downloaded: previous?.downloaded ?? today,
    })
    const models = kenney.kitModels(files)
    let taken = 0
    for (const [stem, name, tags, category] of kit.models) {
      const path = models.get(stem)
      const id = `kenney-${kit.short}-${kebab(stem)}`
      try {
        if (!path) throw new Error('not in the kit')
        const resolveUri = kenney.kitResolver(files, path)
        const source = /\.glb$/i.test(path)
          ? parseGlb(files.get(path))
          : { json: JSON.parse(files.get(path).toString('utf8')), bin: null }
        const json = scaleGltf(source.json, kit.scale ?? 1)
        const glb = packGlb({ json, bin: source.bin, resolve: resolveUri })
        putModel(catalogue, glb, {
          id,
          name,
          tags: [...tags.split(','), ...kit.tags, 'low poly'],
          category: category ?? kit.category,
          source: 'kenney',
          pack: packId,
          sourceId: stem,
          sourceUrl: kenney.kitUrl(kit.kit),
          author: 'Kenney',
        })
        taken++
      } catch (error) {
        console.warn(`  ${kit.kit}/${stem}: left out, ${error.message}`)
      }
    }
    console.log(`${kit.name}: ${taken} of ${kit.models.length} model(s)`)
    writeCatalogue(catalogue)
  }
  await writeSources(catalogue)
}

function polyhavenCategory(path) {
  for (const [prefix, category] of POLYHAVEN.categories)
    if (path.startsWith(prefix) || `${path}/`.startsWith(prefix)) return category
  return null
}

/** `polyhaven-<kebab>`; Poly Haven has `WoodenTable_02` and `wooden_table_02`, so a
 * second asset with the same kebab id keeps the asset's own word breaks instead. */
function polyhavenId(catalogue, assetId) {
  const id = `polyhaven-${kebab(assetId)}`
  const taken = catalogue.models.find((m) => m.id === id && m.sourceId !== assetId)
  return taken ? `polyhaven-${assetId.toLowerCase().replace(/[^a-z0-9]+/g, '-')}` : id
}

async function importPolyhaven(limit) {
  const catalogue = readCatalogue()
  const licenceText = await polyhaven.licenceText()
  const previous = catalogue.packs.find((p) => p.id === 'polyhaven')
  putPack(catalogue, {
    id: 'polyhaven',
    name: 'Poly Haven models',
    source: 'polyhaven',
    url: 'https://polyhaven.com/models',
    licenceText,
    downloaded: previous?.downloaded ?? today,
  })
  const assets = await polyhaven.listModels()
  const have = new Set(
    catalogue.models.filter((m) => m.source === 'polyhaven').map((m) => m.sourceId),
  )
  // per Poly Haven category, how many the library has: variety over one category
  const perCategory = new Map()
  for (const model of catalogue.models)
    if (model.source === 'polyhaven') {
      const path = assets[model.sourceId]?.category ?? ''
      perCategory.set(path, (perCategory.get(path) ?? 0) + 1)
    }
  const candidates = Object.entries(assets)
    .filter(([id, asset]) => !have.has(id) && polyhavenCategory(asset.category ?? ''))
    .filter(([, asset]) => (asset.polycount ?? Infinity) <= POLYHAVEN.maxTriangles)
    .sort(([, a], [, b]) => (b.download_count ?? 0) - (a.download_count ?? 0))
  let taken = 0
  for (const [id, asset] of candidates) {
    if (taken >= limit) break
    const path = asset.category ?? ''
    if ((perCategory.get(path) ?? 0) >= POLYHAVEN.perCategory) continue
    const files = await polyhaven.modelFiles(id)
    // the GLB holds the same bytes, plus a few hundred of its own
    if (!files || polyhaven.filesBytes(files) > MAX_BYTES - 4096) continue
    const dir = join(work, 'polyhaven', id)
    try {
      const { json, resolve: resolveUri } = await polyhaven.downloadModel(files, dir)
      const glb = packGlb({ json, resolve: resolveUri })
      const words = path
        .toLowerCase()
        .split(/[/&,]+/)
        .map((w) => w.trim())
      putModel(catalogue, glb, {
        id: polyhavenId(catalogue, id),
        name: asset.name,
        tags: [...(asset.tags ?? []).map(polyhaven.correctTag), ...words, 'realistic', 'pbr'],
        category: polyhavenCategory(path),
        source: 'polyhaven',
        pack: 'polyhaven',
        sourceId: id,
        sourceUrl: polyhaven.assetUrl(id),
        author: Object.keys(asset.authors ?? {}).join(', ') || 'Poly Haven',
      })
      perCategory.set(path, (perCategory.get(path) ?? 0) + 1)
      taken++
      console.log(`  ${id} (${path})`)
      writeCatalogue(catalogue)
    } catch (error) {
      if (error instanceof StopError) throw error
      console.warn(`  ${id}: left out, ${error.message}`)
    }
  }
  console.log(`Poly Haven: ${taken} model(s) taken`)
  writeCatalogue(catalogue)
  await writeSources(catalogue)
}

/** our own models: made here, the same bytes every run */
async function importGladoffice() {
  const catalogue = readCatalogue()
  const previous = catalogue.packs.find((p) => p.id === gladoffice.PACK.id)
  putPack(catalogue, { ...gladoffice.PACK, downloaded: previous?.downloaded ?? today })
  for (const model of gladoffice.MODELS) {
    putModel(catalogue, model.make(), {
      id: `${gladoffice.PACK.id}-${model.stem}`,
      name: model.name,
      tags: model.tags,
      category: model.category,
      source: 'gladoffice',
      pack: gladoffice.PACK.id,
      sourceId: model.stem,
      sourceUrl: gladoffice.PACK.url,
      author: 'GladOffice',
    })
    console.log(`  ${model.stem}`)
  }
  writeCatalogue(catalogue)
  await writeSources(catalogue)
}

try {
  if (command === 'gladoffice') await importGladoffice()
  else if (command === 'kenney') await importKenney(rest.filter((arg) => !arg.startsWith('--')))
  else if (command === 'polyhaven') await importPolyhaven(Number(option('--limit', '60')))
  else if (command === 'thumbs') {
    const { renderThumbs } = await import('./thumbs.mjs')
    await renderThumbs({
      limit: Number(option('--limit', 'Infinity')),
      force: rest.includes('--force'),
      port: Number(option('--port', '4890')),
      maxLoad: Number(option('--max-load', '30')),
      only: option('--only', '') ? option('--only', '').split(',') : null,
    })
  } else if (command === 'scene-thumbs') {
    const { renderSceneThumbs } = await import('./scene-thumbs.mjs')
    await renderSceneThumbs({
      force: rest.includes('--force'),
      port: Number(option('--port', '4890')),
      maxLoad: Number(option('--max-load', '30')),
      only: option('--only', '') ? option('--only', '').split(',') : null,
    })
  } else if (command === 'scene-sheet' && rest[0] && !rest[0].startsWith('--')) {
    const { writeSceneSheet } = await import('./scene-thumbs.mjs')
    await writeSceneSheet(resolve(rest[0]), {
      port: Number(option('--port', '4890')),
      maxLoad: Number(option('--max-load', '30')),
    })
  } else if (command === 'sources') await writeSources(readCatalogue())
  else {
    console.error(
      'Usage: import.mjs gladoffice | kenney [<kit>...] | polyhaven [--limit <n>] | thumbs [--limit <n>] [--force] [--port <p>] [--max-load <l>] [--only <id,...>] | scene-thumbs [--force] [--port <p>] [--max-load <l>] [--only <id,...>] | scene-sheet <out.webp> | sources',
    )
    process.exit(2)
  }
} catch (error) {
  console.error(error instanceof StopError ? `Stopped: ${error.message}` : error)
  process.exit(1)
}
