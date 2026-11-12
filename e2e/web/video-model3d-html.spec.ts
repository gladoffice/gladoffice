// SPDX-License-Identifier: Apache-2.0
// A 3D clip in a video's HTML export (docs/spec/video.md, 12): the moving cube of
// video-model3d.spec.ts plays live in the exported single HTML file, on the scene's clock,
// over its poster, with the website viewer inlined; nothing is requested from outside.
import { execFileSync } from 'node:child_process'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { expect, test } from '@playwright/test'
import { createModel3d } from '../../packages/artboard/src/model3d/camera'
import { createDocument, createShape } from '../../packages/artboard/src/utils/factory'
import { dropFile, editor, fallbackFileApis, repoRoot } from './helpers'

test.setTimeout(180_000)

test('a 3D model in a video plays live in the exported HTML file', async ({
  page,
  context,
}, testInfo) => {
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
  await dropFile(
    page,
    'Moving cube.glad',
    Buffer.from(JSON.stringify(doc)),
    'application/vnd.gladoffice+json',
  )
  const frame = await editor(page, 'design')
  await frame.locator('.gladoffice-file-menu-trigger').click()
  await frame.getByRole('menuitem', { name: /^Export design/ }).click()
  const dialog = frame.getByRole('dialog', { name: 'Export' })
  await dialog.getByTitle('Export as HTML').click()
  const next = page.waitForEvent('download')
  await dialog.getByRole('button', { name: 'Export', exact: true }).click()
  const download = await next
  expect(download.suggestedFilename()).toMatch(/\.html$/)
  const path = testInfo.outputPath(download.suggestedFilename())
  await download.saveAs(path)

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
