// SPDX-License-Identifier: Apache-2.0
// A 3D clip in a video's HTML export (docs/spec/video.md, 12): the moving cube of
// video-model3d.spec.ts plays live in the exported single HTML file, on the scene's clock,
// over its poster, with the website viewer inlined; nothing is requested from outside.
import { execFileSync, spawn } from 'node:child_process'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { expect, test, type Page } from '@playwright/test'
import { unzipSync } from 'fflate'
import { createModel3d } from '../../packages/artboard/src/model3d/camera'
import { createDocument, createShape } from '../../packages/artboard/src/utils/factory'
import {
  dropFile,
  editor,
  fallbackFileApis,
  featureVideo,
  featureVideoOff,
  lanePort,
  repoRoot,
} from './helpers'
import { GLAD_MIME, gladBytes } from './glad-file'

test.skip(!featureVideo, featureVideoOff)

test.setTimeout(180_000)

/** a 4 s video whose cube moves (scripts/moving-cube.ts), open in the editor */
async function openMovingCube(page: Page) {
  const glb = execFileSync('bun', [join(repoRoot, 'e2e/web/scripts/moving-cube.ts')], {
    maxBuffer: 16 * 1024 * 1024,
  })
  const doc = createDocument({ name: 'Moving cube', width: 1920, height: 1080 })
  doc.kind = 'video'
  const scene = doc.pages[0]!
  scene.advanceAfter = 4000
  scene.elements = [
    createShape({ id: 'back', x: 0, y: 0, width: 1920, height: 1080, fill: '#ffffff' }),
    {
      ...createModel3d({
        src: `data:model/gltf-binary;base64,${glb.toString('base64')}`,
        bounds: { center: [0, 0.5, 0], radius: 1.6 },
        x: 460,
        y: 140,
        width: 1000,
        height: 800,
        view: 'front',
        name: 'Moving cube',
      }),
      id: 'cube',
    },
  ]
  await fallbackFileApis(page)
  await page.goto('/')
  await dropFile(page, 'Moving cube.glad', gladBytes(doc), GLAD_MIME)
  return editor(page, 'design')
}

/** the Export dialog's file in `format` ('HTML' or 'HyperFrames (HTML)'), saved */
async function exportAs(page: Page, format: string, path: (name: string) => string) {
  const frame = await openMovingCube(page)
  await frame.locator('.gladoffice-file-menu-trigger').click()
  await frame.getByRole('menuitem', { name: /^Export (design|video)/ }).click()
  const dialog = frame.getByRole('dialog', { name: 'Export' })
  await dialog.getByTitle(`Export as ${format}`).click()
  const next = page.waitForEvent('download')
  await dialog.getByRole('button', { name: 'Export', exact: true }).click()
  const download = await next
  const saved = path(download.suggestedFilename())
  await download.saveAs(saved)
  return saved
}

test('a 3D model in a video plays live in the exported HTML file', async ({
  page,
  context,
}, testInfo) => {
  const path = await exportAs(page, 'HTML', (name) => testInfo.outputPath(name))
  expect(path).toMatch(/\.html$/)

  // the exported file alone; any request leaving the file fails the test
  const exported = await context.newPage()
  const outside: string[] = []
  exported.on('request', (r) => {
    if (!/^(file|data|blob):/.test(r.url())) outside.push(r.url())
  })
  await exported.goto(pathToFileURL(path).href)
  const box = exported.locator('[data-el-id="cube"] [data-model3d-clip]')
  await expect(box.locator('canvas')).toBeVisible({ timeout: 30_000 })
  // the clip plays on the scene's clock: the cube is somewhere else a second later
  const early = await box.screenshot()
  await exported.waitForTimeout(1000)
  await expect.poll(async () => (await box.screenshot()).equals(early)).toBe(false)
  expect(outside).toEqual([])
})

test('the HyperFrames export of a moving 3D model loads its GLB from its folder and draws the model after a seek', async ({
  page,
  context,
}, testInfo) => {
  const zip = await exportAs(page, 'HyperFrames (HTML)', (name) => testInfo.outputPath(name))
  expect(zip).toMatch(/-hyperframes\.zip$/)
  // the composition unzipped into a folder and served from it, as a composition is used
  const folder = testInfo.outputPath('composition')
  for (const [name, bytes] of Object.entries(unzipSync(new Uint8Array(readFileSync(zip))))) {
    if (name.endsWith('/')) continue
    mkdirSync(dirname(join(folder, name)), { recursive: true })
    writeFileSync(join(folder, name), bytes)
  }
  // tools/serve-static.mjs reads a Cloudflare-style _headers file; the composition has none
  writeFileSync(join(folder, '_headers'), '')
  const port = lanePort(60)
  const server = spawn(
    process.execPath,
    [join(repoRoot, 'tools/serve-static.mjs'), folder, `${port}`],
    {
      stdio: 'ignore',
    },
  )
  try {
    const origin = `http://127.0.0.1:${port}/`
    await expect
      .poll(async () => (await fetch(`${origin}index.html`).catch(() => null))?.ok ?? false)
      .toBe(true)
    const composition = await context.newPage()
    const requests: string[] = []
    composition.on('request', (r) => requests.push(r.url()))
    await composition.goto(`${origin}index.html`)
    const box = composition.locator('[data-model3d-clip]').first()
    await expect(box.locator('canvas')).toBeAttached({ timeout: 30_000 })
    // the GLB from the composition's own media/ folder; nothing from another origin
    await expect
      .poll(() => requests.filter((u) => /\/media\/model-\d+\.glb$/.test(u)))
      .toHaveLength(1)
    expect(
      requests.filter((u) => /\.glb$/.test(u)).every((u) => u.startsWith(`${origin}media/`)),
    ).toBe(true)
    expect(requests.filter((u) => !u.startsWith(origin) && !/^(data|blob):/.test(u))).toEqual([])

    // a seek as the HyperFrames runtime does for CSS animations: every animation paused at a
    // time (one scene from 0 s, so local and composition times agree)
    const seek = async (seconds: number) => {
      await composition.evaluate((ms) => {
        for (const a of document.getAnimations()) {
          a.pause()
          a.currentTime = ms
        }
      }, seconds * 1000)
      // the viewer draws on its next frames
      await composition.evaluate(
        () => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))),
      )
      return {
        shot: await box.screenshot(),
        canvas: await box.locator('canvas').evaluate((c) => getComputedStyle(c).visibility),
        poster: await box
          .locator('img')
          .first()
          .evaluate((img) => getComputedStyle(img).opacity)
          .catch(() => 'none'),
      }
    }
    const early = await seek(0.5)
    const late = await seek(3.5)
    // the model is drawn over a hidden poster, and it moved between the two seeks
    for (const at of [early, late]) {
      expect(at.canvas).toBe('visible')
      expect(['0', 'none']).toContain(at.poster)
    }
    expect(late.shot.equals(early.shot)).toBe(false)
  } finally {
    server.kill()
  }
})
