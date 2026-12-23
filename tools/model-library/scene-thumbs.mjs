// SPDX-License-Identifier: Apache-2.0
/**
 * The sample scenes' thumbnails and contact sheet (docs/spec/scene3d.md, New from template,
 * (f)): each scene GLB opened by core's SceneDoc, posed at the entry's `thumbTime` when it
 * has one (core's Player), and drawn by core's `renderPicture` (Render image's look: the
 * scene's render camera, else framed; the ground shadow; the scene's background, else
 * white) at 480 × 270 in headless Chromium, written as a WebP at quality 82. Core is bundled for the page with esbuild (the CLI's build tool). Run through
 * `import.mjs scene-thumbs` and `import.mjs scene-sheet`; both wait while the 1-minute load
 * is above `maxLoad`.
 */
import { writeFileUnshared } from '../packs/unshared.mjs'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { FILES, REPO_ROOT } from './lib/catalogue.mjs'
import { inBrowser, waitForLoad } from './thumbs.mjs'

const WIDTH = 480
const HEIGHT = 270
const QUALITY = 0.82
/** the contact sheet's columns and each cell's caption height */
const COLUMNS = 6
const CAPTION = 28

const readScenes = () =>
  JSON.parse(readFileSync(join(REPO_ROOT, 'packages', 'model-library', 'scenes.json'), 'utf8'))

const PAGE = `<!doctype html>
<meta charset="utf-8">
<script type="module" src="/scene.js"></script>`

/** the page's script: a scene GLB to a WebP data URL, and the contact sheet */
const ENTRY = `
import { SceneDoc } from '@gladoffice/scene3d-core/doc'
import { renderPicture } from '@gladoffice/scene3d-core/render'
import { Player } from '@gladoffice/scene3d-core/anim'

const reencode = async (bytes, mimeType, width, height) => {
  const bitmap = await createImageBitmap(new Blob([bytes], { type: mimeType }))
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  canvas.getContext('2d').drawImage(bitmap, 0, 0, width, height)
  return canvas.toDataURL('image/webp', ${QUALITY})
}

globalThis.renderScene = async (url, thumbTime) => {
  const bytes = new Uint8Array(await (await fetch(url)).arrayBuffer())
  const doc = await SceneDoc.open(bytes, 'scene.glb')
  try {
    // an animated scene's chosen moment: the scene clip and the models' playing clips
    if (thumbTime !== undefined) {
      const player = new Player(doc)
      player.seek(thumbTime)
      player.dispose()
    }
    const { background, ambient, ambientColor, activeCamera } = doc.scene
    const picture = await renderPicture(
      {
        root: doc.root,
        camera: activeCamera ? doc.node(activeCamera) : null,
        ...(background ? { background } : {}),
        ambient,
        ambientColor,
      },
      { width: ${WIDTH}, height: ${HEIGHT}, format: 'png', ground: true },
    )
    return await reencode(picture.bytes, picture.mimeType, ${WIDTH}, ${HEIGHT})
  } finally {
    doc.dispose()
  }
}

globalThis.drawSheet = async (cells) => {
  const columns = Math.min(${COLUMNS}, cells.length)
  const rows = Math.ceil(cells.length / columns)
  const canvas = document.createElement('canvas')
  canvas.width = columns * ${WIDTH}
  canvas.height = rows * (${HEIGHT} + ${CAPTION})
  const context = canvas.getContext('2d')
  context.fillStyle = '#ffffff'
  context.fillRect(0, 0, canvas.width, canvas.height)
  context.font = '16px sans-serif'
  context.textBaseline = 'middle'
  for (const [index, { id, url }] of cells.entries()) {
    const x = (index % columns) * ${WIDTH}
    const y = Math.floor(index / columns) * (${HEIGHT} + ${CAPTION})
    if (url) {
      const bitmap = await createImageBitmap(await (await fetch(url)).blob())
      context.drawImage(bitmap, x, y, ${WIDTH}, ${HEIGHT})
    }
    context.fillStyle = url ? '#202124' : '#c5221f'
    context.fillText(url ? id : id + ' (no thumbnail)', x + 8, y + ${HEIGHT} + ${CAPTION} / 2)
  }
  return canvas.toDataURL('image/webp', ${QUALITY})
}
globalThis.ready = true
`

/** core and three.js as one ESM script for the page */
async function bundle() {
  const { build } = createRequire(join(REPO_ROOT, 'packages', 'cli', 'package.json'))('esbuild')
  const result = await build({
    stdin: { contents: ENTRY, resolveDir: join(REPO_ROOT, 'packages', 'scene3d-core') },
    bundle: true,
    format: 'esm',
    platform: 'browser',
    write: false,
    logLevel: 'warning',
  })
  return result.outputFiles[0].text
}

const webp = (data) => {
  const bytes = Buffer.from(data.slice(data.indexOf(',') + 1), 'base64')
  if (bytes.toString('ascii', 8, 12) !== 'WEBP') throw new Error('the page gave no WebP')
  return bytes
}

async function inScenePage(port, run) {
  return inBrowser({ port, page: PAGE, scripts: { '/scene.js': await bundle() } }, run)
}

/** `scene-thumbs`: the missing (or, with `force`, every) scene thumbnail */
export async function renderSceneThumbs({ force = false, port = 4890, maxLoad = 30, only = null }) {
  const { scenes } = readScenes()
  const todo = scenes
    .filter((entry) => existsSync(join(FILES, entry.file)))
    .filter((entry) => !only || only.includes(entry.id))
    .filter((entry) => force || !existsSync(join(FILES, entry.thumb)))
  if (!todo.length) return console.log('Every sample scene has its thumbnail.')
  await waitForLoad(maxLoad)
  let done = 0
  await inScenePage(port, async (page) => {
    for (const [index, entry] of todo.entries()) {
      if (index && index % 10 === 0) await waitForLoad(maxLoad)
      try {
        const bytes = webp(
          await page.evaluate(
            ([u, t]) => globalThis.renderScene(u, t ?? undefined),
            [`/files/${entry.file}`, entry.thumbTime ?? null],
          ),
        )
        mkdirSync(dirname(join(FILES, entry.thumb)), { recursive: true })
        writeFileUnshared(join(FILES, entry.thumb), bytes)
        done++
      } catch (error) {
        process.exitCode = 1
        console.warn(`  ${entry.id}: ${error.message}`)
      }
    }
  })
  const left = scenes.filter((entry) => !existsSync(join(FILES, entry.thumb))).length
  console.log(`Rendered ${done} scene thumbnail(s); ${left} scene(s) still have none.`)
}

/** `scene-sheet <out.webp>`: every scene's thumbnail in one grid, each with its id */
export async function writeSceneSheet(out, { port = 4890, maxLoad = 30 } = {}) {
  const { scenes } = readScenes()
  if (!scenes.length) return console.log('scenes.json lists no scene.')
  const cells = scenes.map((entry) => ({
    id: entry.id,
    ...(existsSync(join(FILES, entry.thumb)) ? { url: `/files/${entry.thumb}` } : {}),
  }))
  await waitForLoad(maxLoad)
  const data = await inScenePage(port, (page) =>
    page.evaluate((list) => globalThis.drawSheet(list), cells),
  )
  mkdirSync(dirname(out), { recursive: true })
  writeFileSync(out, webp(data))
  console.log(`Wrote ${out}: ${scenes.length} scene(s).`)
}
