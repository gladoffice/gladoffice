// SPDX-License-Identifier: Apache-2.0
// The 3D editor's video export (docs/spec/scene3d.md, Phase 2: video export): a scene whose
// cube moves for two seconds exports as a WebM of the asked size and length.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, test, type Page } from '@playwright/test'
import { SceneDoc } from '../../packages/scene3d-core/src/doc/index'
import { dropFile, fallbackFileApis, repoRoot } from './helpers'

/** Mediabunny's browser bundle, put into the test page to read the file back */
const MEDIABUNNY = readFileSync(
  join(repoRoot, 'node_modules/mediabunny/dist/bundles/mediabunny.min.cjs'),
  'utf8',
)

test.setTimeout(180_000)
// the page reads the file back with Mediabunny's bundle, put in as an inline script
test.use({ bypassCSP: true })

test.beforeEach(async ({ page, browserName }) => {
  // Playwright's WebKit has no WebCodecs VideoEncoder: its dialog offers only GIF
  test.skip(browserName === 'webkit', 'WebKit in Playwright cannot encode WebM')
  await fallbackFileApis(page)
})

/** a scene with a cube that moves 2 m in two seconds, a light and a camera, as GLB */
async function movingCube(): Promise<Buffer> {
  const doc = SceneDoc.create()
  await doc.apply([
    { op: 'add', id: 'cube', node: { kind: 'primitive', shape: 'box' } },
    { op: 'add', node: { kind: 'light', light: 'directional', position: [3, 5, 4] } },
    { op: 'add', id: 'cam', node: { kind: 'camera', camera: 'perspective', position: [0, 2, 6] } },
    { op: 'scene', activeCamera: 'cam' },
    { op: 'duration', seconds: 2, fps: 30 },
    { op: 'key', id: 'cube', property: 'position', time: 0, value: [-1, 0, 0] },
    { op: 'key', id: 'cube', property: 'position', time: 2, value: [1, 0, 0] },
  ])
  const bytes = Buffer.from(await doc.save())
  doc.dispose()
  return bytes
}

/** the 3D editor's page, once it shows its viewport */
async function sceneEditor(page: Page) {
  const root = page.locator('.editor-panel:not([hidden]) .editor-page[data-editor-kind="scene3d"]')
  await expect(root.locator('.s3-viewport canvas')).toBeVisible()
  return root
}

/** the video's size and length, read back in the page with Mediabunny */
async function readBack(page: Page, bytes: Buffer) {
  await page.addScriptTag({ content: MEDIABUNNY })
  return page.evaluate(async (b64) => {
    const mb = (window as unknown as { Mediabunny: typeof import('mediabunny') }).Mediabunny
    const bin = atob(b64)
    const data = new Uint8Array(bin.length)
    for (let i = 0; i < bin.length; i++) data[i] = bin.charCodeAt(i)
    const input = new mb.Input({ source: new mb.BufferSource(data), formats: mb.ALL_FORMATS })
    const track = (await input.getPrimaryVideoTrack())!
    const stats = await track.computePacketStats()
    return {
      mime: await input.getMimeType(),
      width: track.displayWidth,
      height: track.displayHeight,
      duration: await input.computeDuration(),
      frames: stats.packetCount,
    }
  }, bytes.toString('base64'))
}

test.fixme('a two-second animation exports as a WebM with the asked size and length', async ({
  page,
}) => {
  // reason: needs the editor toolbar entry (Export video) from the editor lane
  await page.goto('/')
  await page.evaluate(() => localStorage.setItem('gladoffice-model-editor', 'scene3d'))
  await dropFile(page, 'moving.glb', await movingCube(), 'model/gltf-binary')
  const root = await sceneEditor(page)
  await root.getByRole('button', { name: 'Export video', exact: true }).click()
  const dialog = root.getByRole('dialog')
  await expect(dialog).toBeVisible()
  await dialog.locator('[data-testid="video-preset"]').selectOption('custom')
  await dialog.locator('[data-testid="video-width"]').fill('640')
  await dialog.locator('[data-testid="video-height"]').fill('360')
  await expect(dialog.locator('[data-testid="video-fps"]')).toHaveValue('30')
  await dialog.locator('[data-testid="video-format"]').selectOption('webm')
  const download = page.waitForEvent('download')
  await dialog.locator('[data-testid="video-start"]').click()
  await expect(dialog.locator('[data-testid="video-progress"]')).toBeVisible()
  const file = await download
  expect(file.suggestedFilename()).toMatch(/\.webm$/)
  const bytes = readFileSync((await file.path())!)
  // a WebM starts with the EBML header
  expect([...bytes.subarray(0, 4)]).toEqual([0x1a, 0x45, 0xdf, 0xa3])
  const video = await readBack(page, bytes)
  expect(video.mime).toContain('video/webm')
  expect(video).toMatchObject({ width: 640, height: 360, frames: 60 })
  expect(video.duration).toBeCloseTo(2, 1)
})
