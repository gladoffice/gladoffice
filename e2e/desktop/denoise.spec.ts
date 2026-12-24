// SPDX-License-Identifier: Apache-2.0
// Smart Denoise in the desktop app (docs/spec/image-editor.md, Smart Denoise; docs/spec/desktop.md,
// What the app carries): the app carries no model, so its first use downloads the model's pieces
// from our site's `models/<sha>/` under the app page's CSP and cross-origin isolation, through the
// main process's request guard and the offline store, which checks each piece against the build's
// pinned list. A local stand-in for the site serves the pieces, cut from the `denoise` pack in the
// order the build lists them: no network, no deployed site. Needs the desktop build
// (`node apps/desktop/scripts/app-web.mjs --desktop`) with the pack; skips without them.
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test } from '@playwright/test'
import { noisyTga, openSmartDenoise, roughness } from '../web/denoise-helpers'
import { editor } from '../web/helpers'
import { serveDenoise, type DenoiseSite } from './denoise-site'
import { closeUpdateQuestion } from './desktop-helpers'
import { launchApp, type Launched } from './electron'

const SLOW = 240_000

test.setTimeout(300_000)

let launched: Launched
let site: DenoiseSite
let folder: string

test.beforeAll(async () => {
  const served = await serveDenoise()
  test.skip(typeof served === 'string', String(served))
  site = served as DenoiseSite
  folder = await mkdtemp(join(tmpdir(), 'gladoffice-denoise-'))
  const picture = join(folder, 'noisy.tga')
  await writeFile(picture, noisyTga())
  launched = await launchApp([], [picture], undefined, site.env)
})

test.afterAll(async () => {
  await launched?.close()
  site?.close()
  if (folder) await rm(folder, { recursive: true, force: true })
})

test('smart denoise downloads its model from our site in the app, checked and kept', async () => {
  const { page } = launched
  await expect(page.locator('.tab[aria-selected="true"]')).toContainText('noisy')
  await closeUpdateQuestion(page)
  const root = await editor(page, 'image')
  const dialog = await openSmartDenoise(root)
  expect(dialog, 'the desktop build has the denoise pack').not.toBeNull()

  // SLOW: 59 MB through the store, then the model's first run on WebAssembly
  await expect(dialog!.locator('[data-upscale-apply]')).toBeEnabled({ timeout: SLOW })
  await expect(dialog!.locator('[data-upscale-status]')).toHaveAttribute(
    'data-upscale-status',
    'ready',
  )
  const pieces = [...site.pieces.keys()].sort()
  expect(site.requested.sort()).toEqual(pieces)
  const kept = await page.evaluate(async () =>
    (await (await caches.open('gladoffice-models')).keys()).map((request) => request.url),
  )
  expect(kept.sort()).toEqual(pieces)

  const canvas = root.locator('[data-pe-canvas]')
  const noisy = await roughness(canvas)
  await dialog!.locator('[data-upscale-apply]').click()
  await expect(root.locator('[data-pe-panel="history"]').getByRole('button')).toHaveText(
    ['Open', 'Smart Denoise'],
    { timeout: SLOW },
  )
  await expect.poll(() => roughness(canvas)).toBeLessThan(noisy / 2)
})
