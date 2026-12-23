// SPDX-License-Identifier: Apache-2.0
// The fly-through in a deck (docs/spec/fly-through.md, 8): a platformer played in Present
// and edited in Fly-through mode, a 3D model posed per slide and written to PowerPoint, and a depth
// road flying in the exported HTML. The decks are the catalogue's own fly-through templates.
import { expect, test, type Frame, type FrameLocator, type Page } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { strFromU8, unzipSync } from 'fflate'
import { expectBudget } from '../../tools/testing/perf-gate.mjs'
import {
  exportHtml,
  openTemplate,
  probeRows,
  seen,
  serveFolder,
  startProbes,
} from './fly-through-helpers'

const STRIP = 'presentation-the-lantern-below-g35380'
const MODEL = 'presentation-rough-ground-rover-g35377'
const ROAD = 'presentation-the-apricot-loop-g35374'
const CANVAS_ROAD = 'presentation-the-apricot-loop-canvas-g35374c'
/** a deck without a fly-through (a 3D space is chosen for it) */
const PLAIN = 'presentation-a-balcony-for-one-pot-g12009'
/** a 3D space deck over the Earth's cities to the Moon */
const GLOBE = 'presentation-one-moon-three-horizons-g35385'

/**
 * `press` starts a flight in `page`, stepped until the rows probed in `target` are `enough`.
 * The clock is paused meanwhile (the test installs it before the show or preview starts), so
 * the flight shows the same frames however busy the machine is (a slow one drew only the first
 * and last, 2026-12-14 and 2026-12-22).
 */
async function flyStepped(
  page: Page,
  target: Page | Frame,
  press: () => Promise<void>,
  enough: (rows: Awaited<ReturnType<typeof probeRows>>) => boolean,
) {
  await page.clock.pauseAt(await page.evaluate(() => Date.now() + 5_000))
  await press()
  for (let i = 0; i < 100 && !enough(await probeRows(target)); i++) await page.clock.runFor(50)
  await page.clock.resume()
}

/** Page mode → Fly-through mode from the status bar; the ribbon's markers, one a slide */
async function enterFlyThrough(frame: FrameLocator) {
  await frame.locator('[data-command="panel.status.fly-through"]').click()
  await expect(frame.locator('[data-fly-through-mode]')).toBeVisible()
  const markers = frame.locator('[data-fly-through-ribbon] [data-fly-through-marker]')
  await expect(markers.first()).toBeVisible()
  const ids = await markers.evaluateAll((all) =>
    all.map((m) => m.getAttribute('data-fly-through-marker')!),
  )
  return { markers, ids }
}

/** the ribbon's marker `i` taken: the editor shows that slide */
async function goToStop(frame: FrameLocator, i: number) {
  const marker = frame.locator('[data-fly-through-ribbon] [data-fly-through-marker]').nth(i)
  await marker.click()
  await expect(marker).toHaveAttribute('aria-current', 'step')
}

test('a platformer fly-through plays in Present: the hero walks to the next stop', async ({
  page,
}) => {
  const { frame, inner } = await openTemplate(page, STRIP)
  await page.clock.install()
  await frame.getByRole('button', { name: 'Present', exact: true }).first().click()
  // the live layer behind the slides, the hero standing at the first stop
  const near = '.fly-through-show [data-fly-through-strip] [data-layer="near"]'
  const hero = '.fly-through-show [data-fly-through-strip] [data-hero]'
  await expect(frame.locator(hero)).toHaveAttribute('href', /.+/, { timeout: 30_000 })
  const rest = await frame.locator(near).getAttribute('transform')

  await startProbes(inner, {
    near: { selector: near, read: 'transform' },
    frame: { selector: hero, read: 'href' },
  })
  await flyStepped(
    page,
    inner,
    () => page.keyboard.press('ArrowRight'),
    (rows) => seen(rows, 'near').size > 3 && seen(rows, 'frame').size > 1,
  )
  // the camera travels: the near layer takes many places on the way, and the hero walks
  // (its picture changes frame by frame) until it stands at the next stop
  await expect
    .poll(async () => seen(await probeRows(inner), 'near').size, { timeout: 15_000 })
    .toBeGreaterThan(3)
  await expect
    .poll(async () => seen(await probeRows(inner), 'frame').size, { timeout: 15_000 })
    .toBeGreaterThan(1)
  // arrived: the layer stands still somewhere else than it started
  await expect
    .poll(
      async () => {
        const rows = await probeRows(inner)
        const last = rows.at(-1)?.near
        const settled = await inner.evaluate(
          (sel) =>
            new Promise<string | null>((done) =>
              setTimeout(
                () => done(document.querySelector(sel)?.getAttribute('transform') ?? null),
                300,
              ),
            ),
          near,
        )
        return !!last && last === settled && last !== rest
      },
      { timeout: 15_000 },
    )
    .toBe(true)
  await page.keyboard.press('Escape')
})

test('typing a slide number on a fly-through deck flies there', async ({ page }) => {
  // fly-through.md, 11.1: a jump plays a real move (the strip runs past the stops between)
  const { frame, inner } = await openTemplate(page, STRIP)
  await page.clock.install()
  await frame.getByRole('button', { name: 'Present', exact: true }).first().click()
  const near = '.fly-through-show [data-fly-through-strip] [data-layer="near"]'
  await expect(frame.locator(near)).toHaveAttribute('transform', /.+/, { timeout: 30_000 })
  const count = await frame.locator('.page-count').textContent()
  const last = Number(/\/\s*(\d+)/.exec(count ?? '')?.[1] ?? 3)
  await startProbes(inner, { near: { selector: near, read: 'transform' } })
  const started = Date.now()
  await flyStepped(
    page,
    inner,
    async () => {
      await page.keyboard.type(String(last))
      await page.keyboard.press('Enter')
    },
    (rows) => seen(rows, 'near').size > 5,
  )
  // the camera travels through many places, and arrives within the 2.5 s cap (and some slack)
  await expect
    .poll(async () => seen(await probeRows(inner), 'near').size, { timeout: 15_000 })
    .toBeGreaterThan(5)
  await expect(frame.locator('.page-count')).toContainText(`${last} /`)
  // the cap itself is the driver's (driver.test.ts); here only a budget for the whole jump
  expectBudget(expect, 'jump to the last slide, ms', Date.now() - started, 10_000)
  await page.keyboard.press('Escape')
})

/** a palette piece dragged onto the canvas at a share of the page (x across, `above` the ground) */
async function dropPiece(frame: FrameLocator, role: string, x: number, above: number) {
  const tile = frame
    .locator(`[data-fly-through-panel="strip"] [data-strip-piece="${role}"]`)
    .first()
  const surface = frame.locator('[data-fly-through-canvas]')
  const shell = (await frame
    .locator('.artboard-viewport .artboard-page-shell')
    .first()
    .boundingBox())!
  const box = (await surface.boundingBox())!
  const ground = Number(await frame.locator('[data-strip-ground]').inputValue()) / 100
  await tile.dragTo(surface, {
    targetPosition: {
      x: shell.x - box.x + shell.width * x,
      y: shell.y - box.y + shell.height * (ground - above),
    },
  })
}

const itemIds = (inner: Frame) =>
  inner.evaluate(() =>
    [...document.querySelectorAll('[data-strip-item]')].map((n) =>
      n.getAttribute('data-strip-item')!,
    ),
  )

test('Fly-through mode places a coin and the preview jumps it', async ({ page }) => {
  const { frame, inner } = await openTemplate(page, STRIP)
  await enterFlyThrough(frame)
  await goToStop(frame, 0)
  await expect(frame.locator('[data-fly-through-panel="strip"]')).toBeVisible()
  await expect(frame.locator('[data-strip-overlay]')).toBeAttached()
  const before = await itemIds(inner)

  // a coin dropped right of the hero, a fifth of the page above the ground: out of a walking
  // hero's reach, so the hero must jump for it
  await dropPiece(frame, 'coin', 0.72, 0.2)
  await expect.poll(async () => (await itemIds(inner)).length).toBe(before.length + 1)
  const coin = (await itemIds(inner)).find((id) => !before.includes(id))!
  await expect(frame.locator(`[data-strip-item="${coin}"]`)).toBeVisible()

  const preview = '[data-fly-through-preview]'
  await page.clock.install()
  await startProbes(inner, {
    y: { selector: `${preview} [data-hero]`, read: 'y' },
    coin: { selector: `${preview} [data-coin="${coin}"]`, read: 'opacity' },
  })
  await flyStepped(
    page,
    inner,
    async () => {
      await frame.locator('[data-fly-through-preview-button]').click()
      // its parts load first: no step before the hero is there to move
      await expect(frame.locator(`${preview} [data-hero]`)).toBeAttached()
    },
    (rows) => rows.some((r) => r.coin !== null && Number(r.coin) === 0),
  )
  // when the hero reaches the coin's middle (it starts to pop) the hero is in the air, well
  // above where it stood
  await expect
    .poll(
      async () => {
        const rows = (await probeRows(inner)).filter((r) => r.y !== null)
        const rest = Number(rows[0]?.y)
        const pop = rows.find((r) => r.coin !== null && Number(r.coin) < 1)
        return pop ? rest - Number(pop.y) : 0
      },
      { timeout: 15_000 },
    )
    .toBeGreaterThan(30)
  // the coin is gone by the next stop, and the canvas comes back
  await expect
    .poll(async () => (await probeRows(inner)).some((r) => r.coin !== null && Number(r.coin) === 0))
    .toBe(true)
  await expect(frame.locator(preview)).toHaveCount(0, { timeout: 15_000 })
})

test('a 3D model fly-through poses per slide and exports to pptx', async ({ page }, testInfo) => {
  const { frame } = await openTemplate(page, MODEL)
  const { ids } = await enterFlyThrough(frame)
  expect(ids.length).toBeGreaterThan(2)
  const panel = frame.locator('[data-fly-through-panel="model"]')
  const turn = panel.locator('[data-command="fly-through.model.pose.ry"]')

  await goToStop(frame, 0)
  await expect(panel).toHaveAttribute('data-stop', ids[0]!)
  const first = Number(await turn.inputValue())
  // the second slide turned on its own: the first keeps its pose
  await goToStop(frame, 1)
  await expect(panel).toHaveAttribute('data-stop', ids[1]!)
  const turned = first > 0 ? first - 137 : first + 137
  await turn.fill(String(turned))
  await turn.press('Enter')
  await expect(turn).toHaveValue(String(turned))
  await goToStop(frame, 0)
  await expect(turn).toHaveValue(String(first))
  await goToStop(frame, 1)
  await expect(turn).toHaveValue(String(turned))
  await frame.locator('[data-command="fly-through.done"]').click()
  await expect(frame.locator('[data-fly-through-mode]')).toHaveCount(0)

  // PowerPoint: a 3D model on every slide, each slide arriving by Morph
  await frame.locator('.gladoffice-file-menu-trigger').click()
  await frame.getByRole('menuitem', { name: /^Export design/ }).click()
  const dialog = frame.getByRole('dialog', { name: 'Export' })
  await dialog.getByTitle('Export as PowerPoint').click()
  const next = page.waitForEvent('download')
  await dialog.getByRole('button', { name: 'Export', exact: true }).click()
  const path = testInfo.outputPath('rover.pptx')
  await (await next).saveAs(path)
  const files = unzipSync(new Uint8Array(readFileSync(path)))
  const slides = Object.keys(files)
    .filter((n) => /^ppt\/slides\/slide\d+\.xml$/.test(n))
    .sort((a, b) => Number(/\d+/.exec(a)![0]) - Number(/\d+/.exec(b)![0]))
  expect(slides).toHaveLength(ids.length)
  const model = (xml: string) =>
    /<mc:AlternateContent(?:(?!<\/mc:AlternateContent>)[\s\S])*?am3d:model3d[\s\S]*?<\/mc:AlternateContent>/.exec(
      xml,
    )?.[0]
  const xmls = slides.map((n) => strFromU8(files[n]!))
  for (const [i, xml] of xmls.entries()) {
    expect(model(xml), `${slides[i]} has the 3D model`).toBeTruthy()
    expect(xml, `${slides[i]} arrives by Morph`).toMatch(/<p159:morph\b/)
  }
  // each slide's own pose
  expect(model(xmls[1]!)).not.toBe(model(xmls[0]!))
})

/** an exported page of `dir`, served, with its errors collected */
async function openExport(page: Page, dir: string, host: string) {
  const base = await serveFolder(page.context(), dir, host)
  const shown = await page.context().newPage()
  const errors: string[] = []
  shown.on('pageerror', (e) => errors.push(e.message))
  await shown.goto(base)
  return { shown, errors }
}

test('a deck without a fly-through gets a 3D model fly-through from its model file, and undo takes it away', async ({
  page,
}) => {
  const { frame } = await openTemplate(page, PLAIN)
  await frame.locator('[data-command="panel.status.fly-through"]').click()
  await frame.locator('[data-fly-through-mode] [data-fly-through-kind="model"]').click()
  const panel = frame.locator('[data-fly-through-panel="model"]')
  await expect(panel).toBeVisible()
  await panel
    .locator('input[type="file"]')
    .setInputFiles(join(__dirname, '..', 'fixtures', 'conversion-matrix', 'viewers', 'cube.glb'))
  await expect(panel.locator('[data-fly-through-model-name]')).toHaveText('cube')
  await expect(panel.locator('[data-fly-through-model-pose]')).toBeVisible()
  await expect(
    frame.locator('[data-fly-through-ribbon] [data-fly-through-marker]').first(),
  ).toBeVisible()
  await page.keyboard.press('ControlOrMeta+z')
  await expect(frame.locator('[data-fly-through-model-name]')).toHaveCount(0)
})

/**
 * ArrowRight in `page`, whose next board (probed as `board` in `target`) must move on its way
 * in.
 */
async function flyBoardIn(page: Page, target: Page | Frame) {
  await flyStepped(
    page,
    target,
    () => page.keyboard.press('ArrowRight'),
    (rows) => seen(rows, 'board').size > 2,
  )
  expect(seen(await probeRows(target), 'board').size).toBeGreaterThan(2)
}

/** The same on an exported deck, up to its second slide being the current one. */
async function flyToSecondSlide(shown: Page) {
  await startProbes(shown, {
    board: { selector: '.artboard-slide', index: 1, read: 'style:transform' },
  })
  await flyBoardIn(shown, shown)
  await expect(shown.locator('.artboard-slide').nth(1)).toHaveClass(/is-current/)
}

test('a depth road deck exports to HTML and the next slide flies in', async ({
  page,
}, testInfo) => {
  const { frame } = await openTemplate(page, ROAD)
  const dir = await exportHtml(page, frame, testInfo, 'road')
  await page.clock.install()
  const { shown, errors } = await openExport(page, dir, 'fly-through-road.test')
  await shown.setViewportSize({ width: 1280, height: 720 })
  // the road's runtime draws behind the slides in place of their stills
  await expect(shown.locator('.artboard-stage.gladoffice-fly-through-live')).toBeAttached({
    timeout: 30_000,
  })
  await expect(shown.locator('.artboard-stage .gladoffice-fly-through-layer')).toBeAttached()
  await expect(shown.locator('.artboard-slide').first()).toHaveClass(/is-current/)

  // the next slide is a billboard down the road: its transform changes as the camera flies
  await flyToSecondSlide(shown)
  // arrived: the slide stands flat again
  await expect
    .poll(
      () =>
        shown
          .locator('.artboard-slide')
          .nth(1)
          .evaluate((s) => s.style.transform),
      {
        timeout: 15_000,
      },
    )
    .toBe('')
  expect(errors).toEqual([])
})

test('a road deck on a 2D canvas plays in Present: the board and the road move together', async ({
  page,
}) => {
  const { frame, inner } = await openTemplate(page, CANVAS_ROAD)
  await enterFlyThrough(frame)
  await expect(frame.locator('[data-fly-through-slides]')).toHaveAttribute('value', 'canvas')
  await frame.locator('[data-command="fly-through.done"]').click()
  await page.clock.install()
  await frame.getByRole('button', { name: 'Present', exact: true }).first().click()

  const slide = '.present-mode .artboard-tr'
  await startProbes(inner, {
    road: { selector: '.fly-through-show [data-fly-through="road"] canvas', read: 'pixels' },
    // The deck's cardless board carries its slide on the foreground canvas's plane.
    board: {
      selector: '.fly-through-show [data-fly-through-plane="1"]',
      read: 'style:transform',
    },
    slide: { selector: slide, read: 'style:visibility' },
  })
  await expect
    .poll(async () => seen(await probeRows(inner), 'road').size, { timeout: 30_000 })
    .toBeGreaterThan(0)
  const together = (rows: Awaited<ReturnType<typeof probeRows>>) => {
    const moving = rows.filter((row) => row.slide === 'hidden' && row.board && row.road)
    const first = moving[0]
    return !!first && moving.some((row) => row.board !== first.board && row.road !== first.road)
  }
  await flyStepped(page, inner, () => page.keyboard.press('ArrowRight'), together)
  expect(
    together(await probeRows(inner)),
    'the board and road change between the same two frames',
  ).toBe(true)
  await expect(frame.locator('.present-mode .page-count')).toContainText('2 /')
  await expect(frame.locator(slide).getByText('The valley circuit', { exact: true })).toBeVisible()
  await page.keyboard.press('Escape')
})

test('a 3D space deck flies to the next board in Present and exports to HTML', async ({
  page,
}, testInfo) => {
  // a deck without a fly-through gets a 3D space from the kind chooser
  const { frame, inner } = await openTemplate(page, PLAIN)
  await frame.locator('[data-command="panel.status.fly-through"]').click()
  await frame.locator('[data-fly-through-mode] [data-fly-through-kind="space"]').click()
  await expect(frame.locator('[data-fly-through-panel="space"]')).toBeVisible()
  await frame.locator('[data-command="fly-through.done"]').click()

  // Present: the move lays the next slide out as a board flying in
  await page.clock.install()
  await frame.getByRole('button', { name: 'Present', exact: true }).first().click()
  await startProbes(inner, {
    board: { selector: '[data-fly-through-plane="1"]', read: 'style:transform' },
  })
  // a move before the space's layer is mounted is a cut, so wait for it (a loaded machine
  // took over 15 s, 2026-12-14)
  await expect(inner.locator('.fly-through-show .fly-through-backdrop canvas')).toBeAttached({
    timeout: 60_000,
  })
  await flyBoardIn(page, inner)
  await page.keyboard.press('Escape')

  const dir = await exportHtml(page, frame, testInfo, 'space')
  const { shown, errors } = await openExport(page, dir, 'fly-through-space.test')
  await shown.setViewportSize({ width: 1280, height: 720 })
  await expect(shown.locator('.artboard-stage.gladoffice-fly-through-live')).toBeAttached({
    timeout: 30_000,
  })
  // the next board comes towards the camera: its transform changes on the way
  await flyToSecondSlide(shown)
  expect(errors).toEqual([])
})

test("the camera gizmo moves a stop's camera in the orbit view, and undo puts it back", async ({
  page,
}) => {
  const { frame } = await openTemplate(page, PLAIN)
  await frame.locator('[data-command="panel.status.fly-through"]').click()
  await frame.locator('[data-fly-through-mode] [data-fly-through-kind="space"]').click()
  const panel = frame.locator('[data-fly-through-panel="space"]')
  await expect(panel).toBeVisible()
  const frameBoard = panel.getByRole('button', { name: 'Frame the board', exact: true })
  const eye = panel.locator('[data-command="fly-through.space.camera.eye.x"]')
  await expect(frameBoard).toBeDisabled()
  const before = await eye.inputValue()

  const marker = frame.locator('[data-space-orbit][data-orbit-camera]')
  await expect(marker).toHaveAttribute('data-orbit-camera', /^\d+ \d+$/, { timeout: 30_000 })
  const [x, y] = (await marker.getAttribute('data-orbit-camera'))!.split(' ').map(Number) as [
    number,
    number,
  ]
  // the orbit view's own canvas is the focusable one (the light field's lies behind it)
  const canvas = frame.locator('[data-space-orbit] canvas[tabindex="0"]')
  await canvas.click({ position: { x, y } })
  const tools = frame.locator('[data-space-orbit] .tools').and(frame.getByRole('group'))
  await expect(tools.getByRole('button')).toHaveText(['Move', 'Turn'])
  await canvas.evaluate(() => new Promise((resolve) => requestAnimationFrame(resolve)))

  const box = (await canvas.boundingBox())!
  await page.mouse.move(box.x + x, box.y + y)
  await page.mouse.down()
  await page.mouse.move(box.x + x + 80, box.y + y, { steps: 8 })
  await page.mouse.up()
  await expect(frameBoard).toBeEnabled()
  await expect(eye).not.toHaveValue(before)

  await page.keyboard.press('ControlOrMeta+z')
  await expect(eye).toHaveValue(before)
  await expect(frameBoard).toBeDisabled()
})

test('a globe deck flies over its cities in Present', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  const { frame, inner } = await openTemplate(page, GLOBE)
  await page.clock.install()
  await frame.getByRole('button', { name: 'Present', exact: true }).first().click()
  // the Earth, the Moon and the stars draw on the fly-through's WebGL canvas behind the slides
  await expect
    .poll(
      () => inner.evaluate(() => document.querySelectorAll('.fly-through-show canvas').length),
      {
        timeout: 30_000,
      },
    )
    .toBeGreaterThan(1)
  await startProbes(inner, {
    leaving: { selector: '[data-fly-through-plane="0"]', read: 'style:opacity' },
    arriving: { selector: '[data-fly-through-plane="1"]', read: 'style:opacity' },
  })
  // the flight to the first city: the leaving slide fades out over the move's first 40 %, the
  // arriving one in over its last 40 %; the two fades together show the steps
  const steps = (rows: Awaited<ReturnType<typeof probeRows>>) =>
    seen(rows, 'leaving').size + seen(rows, 'arriving').size
  await flyStepped(
    page,
    inner,
    () => page.keyboard.press('ArrowRight'),
    (rows) => steps(rows) > 3,
  )
  expect(steps(await probeRows(inner))).toBeGreaterThan(3)
  // and it arrives: the second slide is the show's current one
  await expect(frame.locator('.page-count')).toContainText('2 /')
  await page.keyboard.press('Escape')
  expect(errors).toEqual([])
})
