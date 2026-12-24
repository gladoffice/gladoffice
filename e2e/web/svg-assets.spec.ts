// SPDX-License-Identifier: Apache-2.0
// SVG assets (docs/spec/svg-editor.md, SVG assets; libraries.md, 5): the SVG vector asset library
// in insert mode places an asset as an SVG picture in Design and Video; an animated one plays on the canvas,
// is a still in a PNG export and moves in a video export. The assets are not templates: the
// gallery does not list them, and Home's SVG Vector card counts them and opens them.
import { existsSync, readFileSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import {
  expect,
  test,
  type FrameLocator,
  type Locator,
  type Page,
  type TestInfo,
} from '@playwright/test'
import { gladDocument } from './glad-file'
import { createDocument, createImage } from '../../packages/artboard/src/utils/factory'
import { recolourSwatch } from '../../packages/ui/src/swatches'
import { dropFile, editor, fallbackFileApis, featureSvg, featureSvgOff, repoRoot } from './helpers'
import { GLAD_MIME, gladBytes } from './glad-file'

test.setTimeout(240_000)

/** Mediabunny's browser bundle, put into the test page to read the video back */
const MEDIABUNNY = readFileSync(
  join(repoRoot, 'node_modules/mediabunny/dist/bundles/mediabunny.min.cjs'),
  'utf8',
)
// the test page reads the video back with Mediabunny's bundle, put in as an inline script
test.use({ bypassCSP: true })

const assets = (
  JSON.parse(readFileSync(join(repoRoot, 'apps/svg/samples/samples.json'), 'utf8')) as {
    samples: { id: string; name: string; animated: boolean }[]
  }
).samples
const BALL = assets.find((asset) => asset.id === 'svg-bouncing-ball')!

/**
 * The library pack (svg-asset-library.md, Import into the library): not in git, so a build
 * without `bun run assets:fetch` has an empty library. Its assets follow the samples in the
 * picker; Home's count is the samples' manifest alone.
 */
const LIBRARY_INDEX = join(repoRoot, 'apps/svg/library/index.json')
const library = existsSync(LIBRARY_INDEX)
  ? (
      JSON.parse(readFileSync(LIBRARY_INDEX, 'utf8')) as {
        assets: { id: string; name: string; category: string; style: string; rig: string }[]
      }
    ).assets
  : []
/**
 * the assets the picker counts with no search: the samples, then the library's assets (the
 * grid shows them a page at a time, so the status line holds the count)
 */
const pickerCount = assets.length + library.length

/** the pictures on the editing canvas */
const pictures = (frame: FrameLocator) =>
  frame.locator('.artboard-viewport [data-el-type="image"]:not([data-page-thumb] *)')

/**
 * Elements › SVG vector asset library: the shell's library dialog in insert mode for this
 * design (docs/spec/libraries.md, 5; the Uploads panel no longer holds the assets)
 */
async function assetLibrary(page: Page, frame: FrameLocator): Promise<Locator> {
  await frame.getByRole('button', { name: 'Elements', exact: true }).first().click()
  await frame.locator('[data-command="panel.elements.SVG vector asset library"]').click()
  const dialog = page.locator('#library-dialog')
  await expect(dialog).toHaveAttribute('data-library', 'svg-assets')
  await expect(page).toHaveURL(/#\/svg-lib\?insert=/)
  return dialog.locator('[data-svg-assets]')
}

/** the SVG asset library, search, choose the bouncing ball: its picture on the canvas */
async function insertBall(page: Page, frame: FrameLocator) {
  const picker = await assetLibrary(page, frame)
  await expect(picker.locator('[data-svg-assets-status]')).toContainText(
    `${pickerCount.toLocaleString('en')} `,
  )
  await picker.locator('[data-svg-assets-search]').fill('bouncing ball')
  const tile = picker.locator(`[data-svg-asset="${BALL.id}"]`)
  await expect(picker.locator('[data-svg-asset]')).toHaveCount(1)
  await expect(tile).toContainText(BALL.name)
  await expect(tile).toHaveAttribute('data-animated', '')
  await expect(tile.locator('img')).toHaveJSProperty('complete', true)
  await tile.click()
  await expect(pictures(frame)).toHaveCount(1)
  const img = pictures(frame).first().locator('img').first()
  await expect(img).toHaveAttribute('src', /^data:image\/svg\+xml;base64,/)
  // it plays: the browser runs the file's animation in the canvas's <img>
  await expect(img).toHaveJSProperty('complete', true)
  const first = await img.screenshot()
  await expect.poll(async () => (await img.screenshot()).equals(first)).toBe(false)
}

async function exportFile(
  page: Page,
  frame: FrameLocator,
  testInfo: TestInfo,
  as: string,
  options: string[],
) {
  await frame.locator('.gladoffice-file-menu-trigger').click()
  await frame
    .getByRole('menuitem', { name: /^Export/ })
    .first()
    .click()
  const dialog = frame.getByRole('dialog', { name: 'Export' })
  await dialog.getByTitle(`Export as ${as}`).click()
  for (const label of options)
    await dialog.getByRole('button', { name: label, exact: true }).click()
  const next = page.waitForEvent('download', { timeout: 200_000 })
  await dialog.getByRole('button', { name: 'Export', exact: true }).click()
  // a slow export asks for one more click to save (the browser's user activation ran out)
  const again = page.getByRole('button', { name: 'Save file', exact: true })
  const download = await Promise.race([
    next,
    again
      .waitFor({ timeout: 200_000 })
      .then(() => again.click())
      .then(() => next),
  ])
  const path = testInfo.outputPath(`${Date.now()}-${download.suggestedFilename()}`)
  await download.saveAs(path)
  expect(await download.failure()).toBeNull()
  await expect(dialog).toBeHidden()
  return readFile(path)
}

test.describe('the SVG assets source', () => {
  test('an animated SVG asset plays in a design and exports a still', async ({
    page,
  }, testInfo) => {
    expect(BALL.animated).toBe(true)
    await page.goto('/')
    await page.locator('.create-card.design').click()
    const frame = await editor(page, 'design')
    await insertBall(page, frame)
    // a still export: the un-animated drawing, the same whenever it is taken
    const one = await exportFile(page, frame, testInfo, 'PNG', ['1x'])
    expect([...one.subarray(0, 4)]).toEqual([0x89, 0x50, 0x4e, 0x47])
    await page.waitForTimeout(700)
    const two = await exportFile(page, frame, testInfo, 'PNG', ['1x'])
    expect(two.equals(one)).toBe(true)
  })

  test('an animated SVG asset moves in a video export', async ({ page, browserName }, testInfo) => {
    test.skip(browserName === 'webkit', 'WebKit in Playwright cannot decode the video back')
    await page.goto('/new/video')
    const frame = await editor(page, 'design')
    await expect(frame.locator('.gladoffice-artboard[data-kind="video"]').first()).toBeAttached()
    await insertBall(page, frame)
    const video = await exportFile(page, frame, testInfo, 'Video', ['WebM', '1080p', '30 fps'])
    // two moments of the video differ: the artwork is drawn at its clock, not frozen
    await page.addScriptTag({ content: MEDIABUNNY })
    const differs = await page.evaluate(async (b64) => {
      const mb = (window as unknown as { Mediabunny: typeof import('mediabunny') }).Mediabunny
      const bin = atob(b64)
      const data = new Uint8Array(bin.length)
      for (let i = 0; i < bin.length; i++) data[i] = bin.charCodeAt(i)
      const input = new mb.Input({ source: new mb.BufferSource(data), formats: mb.ALL_FORMATS })
      const sink = new mb.CanvasSink((await input.getPrimaryVideoTrack())!)
      const frameAt = async (t: number) => {
        const canvas = (await sink.getCanvas(t))!.canvas as HTMLCanvasElement
        return canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height).data
      }
      // the ball travels across its artboard: at 0.6 s and 1.4 s it is in other places
      const a = await frameAt(0.6)
      const b = await frameAt(1.4)
      let changed = 0
      for (let i = 0; i < a.length; i += 4)
        if (Math.max(...[0, 1, 2].map((c) => Math.abs(a[i + c]! - b[i + c]!))) > 40) changed++
      return changed
    }, video.toString('base64'))
    expect(differs).toBeGreaterThan(50)
  })
})

test.describe('SVG library assets go in as native elements', () => {
  test.skip(!featureSvg, featureSvgOff)

  test('a library asset inserts as native shapes and recolours by swatch', async ({ page }) => {
    const crate = readFileSync(
      join(repoRoot, 'packages/artboard/src/media/fixtures/objects-crate-shaded-game.svg'),
    )
    await page.goto('/')
    await page.locator('.create-card.design').click()
    const frame = await editor(page, 'design')
    await frame.getByRole('button', { name: 'Uploads', exact: true }).first().click()
    await frame.locator('[data-uploads-input]').setInputFiles({
      name: 'crate.svg',
      mimeType: 'image/svg+xml',
      buffer: crate,
    })
    await frame.locator('[data-upload="image"]').first().click()
    // four freeform shapes (the box, the lid, its knob, a rule), no picture
    const canvas = frame.locator('.artboard-viewport')
    const shapes = canvas.locator('[data-el-type="shape"]:not([data-page-thumb] *)')
    await expect(shapes).toHaveCount(4)
    await expect(pictures(frame)).toHaveCount(0)
    await expect(canvas.locator('[data-el-type="group"]:not([data-page-thumb] *)')).toHaveCount(2)
    // the asset group is selected: its swatches are in the toolbar
    const swatches = frame.locator('[data-asset-swatches]')
    await expect(swatches.locator('[data-asset-swatch]')).toHaveCount(4)
    await swatches.locator('[data-asset-swatch="wood"] button[title="wood"]').click()
    await frame.locator('.hex-input').fill('#2f6b57')
    // the box names wood's shade: it takes the shade of the new colour
    const shade = recolourSwatch(
      { id: 'wood', color: '#A0522D', tones: { shade: '#6B3410' } },
      '#2f6b57',
    ).tones!.shade!
    await expect(shapes.locator(`path[fill="${shade}"]`)).toHaveCount(1)
  })
})

/** a rigged humanoid of the library; without the pack the test below is skipped */
const humanoid = library.find((asset) => asset.rig === 'humanoid-v1')

test.describe('the SVG library in the SVG assets source', () => {
  test.skip(!featureSvg, featureSvgOff)
  test.skip(!humanoid, 'no rigged humanoid in apps/svg/library (run bun run assets:fetch)')

  test('a library asset inserts natively and opens rigged', async ({ page }) => {
    const asset = humanoid!
    // the library's bundles (svg-asset-library.md, 14): each loads once, and only for tiles
    // on show or the asset placed
    const bundles: string[] = []
    page.on('request', (request) => {
      const found = /\/svg\/library\/bundles\/([^/?#]+)/.exec(request.url())
      if (found) bundles.push(found[1]!)
    })
    await page.goto('/')
    await page.locator('.create-card.design').click()
    const frame = await editor(page, 'design')
    const picker = await assetLibrary(page, frame)
    // the grid shows the first 60; the filters below bring the asset into it
    await expect(picker.locator('[data-svg-asset]').first()).toBeVisible()
    // its style and category find it; a sample has no style (the rail's categories are links)
    await picker.locator('[data-svg-assets-style] [role="combobox"]').click()
    await picker
      .locator(`[data-svg-assets-style] [role="option"][data-value="${asset.style}"]`)
      .click()
    const category = asset.category[0]!.toUpperCase() + asset.category.slice(1)
    await picker
      .locator('aside nav')
      .getByRole('link', { name: new RegExp(`^${category}\\b`) })
      .click()
    await expect(picker.locator(`[data-svg-asset="${assets[0]!.id}"]`)).toHaveCount(0)
    await picker.locator('[data-svg-assets-search]').fill(asset.name)
    const tile = picker.locator(`[data-svg-asset="${asset.id}"]`)
    await expect(tile).toContainText(asset.name)
    await expect(tile.locator('img')).toHaveJSProperty('complete', true)
    await tile.click()
    // native: the asset group of bone groups with freeform shapes, no picture
    const canvas = frame.locator('.artboard-viewport')
    await expect
      .poll(() => canvas.locator('[data-el-type="shape"]:not([data-page-thumb] *)').count())
      .toBeGreaterThan(4)
    await expect(pictures(frame)).toHaveCount(0)
    await expect(frame.locator('[data-asset-swatches] [data-asset-swatch]').first()).toBeVisible()
    expect(bundles).toContain(`${asset.category}--${asset.style}.json`)
    expect(new Set(bundles).size).toBe(bundles.length)
    expect(bundles.length).toBeLessThan(
      new Set(library.map((a) => `${a.category}--${a.style}`)).size,
    )

    // the SVG Vector editor opens it rigged: the rig's bones and the Motion menu
    await page.goto('/#/svg-lib')
    const dialog = page.getByRole('dialog', { name: 'SVG asset library' })
    await dialog.locator('[data-svg-assets-search]').fill(asset.name)
    await dialog.locator(`[data-svg-asset="${asset.id}"]`).click()
    const svg = await editor(page, 'svg')
    await expect(page.locator('.tab[aria-selected="true"]')).toContainText(asset.name)
    await svg.getByRole('tab', { name: 'Bones' }).click()
    for (const bone of ['root', 'hips', 'head'])
      await expect(svg.locator(`[data-bone-row="${bone}"]`)).toBeAttached()
    await expect(svg.getByRole('button', { name: 'Motion' })).toBeVisible()
  })
})

/** the pack a library bundle is pinned to in packs.json (svg-asset-library.md, 13 Provenance) */
const packOf = (bundle: string) =>
  (
    JSON.parse(readFileSync(join(repoRoot, 'packs.json'), 'utf8')) as {
      files: Record<string, [string, number, string]>
    }
  ).files[`apps/svg/library/bundles/${bundle}.json`]?.[2]?.replace(/\.tar$/, '')

test.describe('provenance of an inserted library asset', () => {
  test.skip(!featureSvg, featureSvgOff)
  test.skip(!library.length, 'no SVG library in apps/svg/library (run bun run assets:fetch)')

  test('a natively inserted library asset records its id and pack', async ({ page }, testInfo) => {
    const asset = library[0]!
    const pack = packOf(`${asset.category}--${asset.style}`)
    expect(pack).toMatch(/^svg-library-/)
    await page.goto('/')
    await page.locator('.create-card.design').click()
    const frame = await editor(page, 'design')
    const picker = await assetLibrary(page, frame)
    await expect(picker.locator('[data-svg-asset]').first()).toBeVisible()
    await picker.locator('[data-svg-assets-style] [role="combobox"]').click()
    await picker
      .locator(`[data-svg-assets-style] [role="option"][data-value="${asset.style}"]`)
      .click()
    await picker.locator('[data-svg-assets-search]').fill(asset.name)
    await picker.locator(`[data-svg-asset="${asset.id}"]`).click()
    await expect(frame.locator('[data-asset-swatches] [data-asset-swatch]').first()).toBeVisible()
    // the document as Ctrl+S writes it: the asset group carries both fields
    const next = page.waitForEvent('download')
    await frame.locator('.artboard-root').press('Control+s')
    const download = await next
    const path = testInfo.outputPath(download.suggestedFilename())
    await download.saveAs(path)
    const doc = await gladDocument(await readFile(path))
    const groups = doc.pages[0]!.elements.filter((el) => el.type === 'group')
    expect(groups).toHaveLength(1)
    expect(groups[0]).toMatchObject({ assetId: asset.id, assetPack: pack })
  })
})

test.describe('the SVG assets are not templates', () => {
  test.skip(!featureSvg, featureSvgOff)

  test('the template gallery no longer lists the SVG assets', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 })
    await page.goto('/#/templates')
    const gallery = page.locator('#template-gallery')
    const nav = gallery.locator('aside nav')
    await expect(nav).toBeVisible()
    // no SVG category in the list, Design last
    await expect(nav.getByRole('link', { name: /^SVG/ })).toHaveCount(0)
    await expect(nav.locator(':scope > ul > li > div > a').last()).toHaveText('Design')
    // search finds no asset
    await gallery.getByPlaceholder('Search by name, tag or style').fill(BALL.name)
    await expect(gallery.getByText(BALL.name, { exact: true })).toHaveCount(0)
  })

  test("Home's SVG Vector card counts assets and opens them", async ({ page }) => {
    await page.goto('/')
    const count = page.locator('.create-slot:has(.create-card.svg) a.card-templates')
    // the samples and the library (svg-editor.md, SVG assets), at the library's address
    // (libraries.md, 1)
    await expect(count).toHaveText(`${pickerCount.toLocaleString('en')} assets`)
    await expect(count).toHaveAttribute('href', '#/svg-lib')
    await count.click()
    const dialog = page.getByRole('dialog', { name: 'SVG asset library' })
    await expect(dialog.locator('[data-svg-assets-status]')).toContainText(
      `${pickerCount.toLocaleString('en')} `,
    )
    await dialog.locator(`[data-svg-asset="${BALL.id}"]`).click()
    await editor(page, 'svg')
    await expect(page.locator('.tab[aria-selected="true"]')).toContainText(BALL.name)
    // the old new link is rewritten to the library's address
    await page.goto('/#/new/svg?assets')
    await expect(page).toHaveURL(/#\/svg-lib$/)
    await expect(page.getByRole('dialog', { name: 'SVG asset library' })).toBeVisible()
  })
})

test.describe('Edit in the SVG Vector editor on any SVG picture', () => {
  test.skip(!featureSvg, featureSvgOff)

  test('a plain SVG icon in Slides is edited in the SVG Vector editor and the slide shows the change', async ({
    page,
  }) => {
    await fallbackFileApis(page)
    await page.goto('/')
    // a plain SVG: no SVG Vector editor metadata
    const icon = Buffer.from(
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="24" height="24">' +
        '<rect id="bell" x="4" y="4" width="16" height="16" fill="#1030e0"/></svg>',
    )
    const src = `data:image/svg+xml;base64,${icon.toString('base64')}`
    const doc = createDocument({ name: 'Deck', width: 1920, height: 1080 })
    doc.kind = 'deck'
    doc.pages[0]!.elements = [
      createImage({
        id: 'icon',
        name: 'Bell',
        src,
        naturalAspect: 1,
        x: 100,
        y: 100,
        width: 400,
        height: 400,
      }),
    ]
    await dropFile(page, 'Deck.glad', gladBytes(doc), GLAD_MIME)
    const frame = await editor(page, 'slides')
    const element = frame.locator('.artboard-page-shell [data-el-id="icon"]')
    await expect(element).toBeVisible()
    const shown = () => element.locator('img').first().getAttribute('src')
    await element.click()
    await element.click({ button: 'right' })
    await frame.getByRole('menuitem', { name: 'Edit in the SVG Vector editor' }).click()
    const svg = await editor(page, 'svg')
    await expect(page.locator('.tab[aria-selected="true"]')).toContainText('Bell.svg')
    await expect(svg.getByRole('img', { name: /artboard/ })).toBeVisible()
    // a change, a layer rename, then Save: the slide's picture is the editor's file
    await svg.getByRole('tab', { name: 'Layers' }).click()
    await svg.locator('.layer-row').first().dblclick()
    const name = svg.getByRole('textbox', { name: 'Layer name' })
    await name.fill('ringing bell')
    await name.press('Enter')
    await page.keyboard.press('Control+s')
    await expect(page.locator('#notices')).toContainText('Image updated from its editing tab')
    await expect.poll(shown).not.toBe(src)
    const edited = Buffer.from((await shown())!.split(',')[1]!, 'base64').toString('utf8')
    // now an SVG Vector editor file, with the change and the drawing's colour
    expect(edited).toContain('https://gladoffice.com/ns/svg/1')
    expect(edited).toContain('ringing bell')
    expect(edited.toLowerCase()).toContain('#1030e0')
  })
})
