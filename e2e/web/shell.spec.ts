// SPDX-License-Identifier: Apache-2.0
import { expect, test, type Page, type TestInfo } from '@playwright/test'
import { readFile, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { decodeSummary } from '@gladoffice/templates/summary-core'
import {
  closeActive,
  dropFile,
  editor,
  fallbackFileApis,
  feature3d,
  featureSvgAndVideo,
  repoRoot,
  homeCardName,
} from './helpers'
import { homeCategories } from '../../apps/web/src/file-kind'
import { expectBudget } from '../../tools/testing/perf-gate.mjs'
import { gladDocument } from './glad-file'
import { tabKey } from './helpers/keyboard'

// the cards and counts below have SVG and Video in them; feature-off.spec.ts checks a build
// without (architecture.md, Feature switches)
test.skip(!featureSvgAndVideo, 'SVG or Video is off')

// Home's strip and the gallery load after the page's first paint, all of it main-thread work:
// 4 to 14 s at CPU throttle 4 (docs/testing/e2e.md, Timing in tests: a wait is generous)
const TEMPLATES_LOAD = 60_000

test.beforeEach(async ({ page }) => {
  await fallbackFileApis(page)
})

test('each create card names its file types in two bubbles, and the template editors count their templates', async ({
  page,
}) => {
  await page.goto('/')
  const slot = (id: string) =>
    page.locator('.create-slot').filter({ has: page.locator(`.create-card[data-kind="${id}"]`) })
  const bubble = (id: string, which: 'opens' | 'savesAndExports') =>
    slot(id).locator(`.card-formats[data-formats="${which}"]`)
  // every editor card has both; Other viewers has no bubbles; no 3D card with 3D off (scene3d.md)
  const cards3d = feature3d ? 1 : 0
  await expect(page.locator('.card-formats[data-formats="opens"]')).toHaveCount(12 + cards3d)
  await expect(slot('viewers').locator('.card-formats')).toHaveCount(0)
  await expect(page.locator('.card-formats[data-formats="savesAndExports"]')).toHaveCount(
    12 + cards3d,
  )
  await expect(bubble('svg', 'opens')).toHaveAttribute('aria-label', /^\.svg \.lottie \.json /)
  // the exports first, then the saves (shell.md, Format bubbles); Optimized SVG makes .svg an
  // export too (alsoSaved), listed once, in Export's order
  await expect(bubble('svg', 'savesAndExports')).toHaveAttribute(
    'aria-label',
    /^\.png \.pdf \.svg \.json \.lottie \.mp4 \.webm \.gif /,
  )
  await expect(bubble('movie', 'opens')).toHaveAttribute('aria-label', /^\.glad /)
  await expect(bubble('movie', 'savesAndExports')).toHaveAttribute(
    'aria-label',
    /^\.mp4 \.webm \.gif .* \.glad /,
  )
  if (feature3d)
    await expect(bubble('scene3d', 'savesAndExports')).toHaveAttribute(
      'aria-label',
      /^\.obj \.stl \.png .* \.glb /,
    )
  else await expect(slot('scene3d')).toHaveCount(0)
  expect(await bubble('slides', 'opens').evaluate((el) => getComputedStyle(el).cursor)).toBe(
    'pointer',
  )
  for (const id of ['slides', 'design', 'web', 'movie'])
    await expect(slot(id).getByRole('link', { name: /templates$/ })).toHaveText(
      /^[\d,]+ templates$/,
    )
  // the SVG and 3D cards count their samples (svg-editor.md, Samples; scene3d.md)
  for (const id of feature3d ? ['svg', 'scene3d'] : ['svg'])
    await expect(slot(id).locator('.card-templates')).toHaveCount(1)
  // and the Image card its image library (shell.md, Library count buttons)
  await expect(slot('image').locator('.card-templates')).toHaveText(/^[\d,]+ images$/)
  // and the Audio card its sound effects (shell.md, Library count buttons)
  await expect(slot('audio').locator('.card-templates')).toHaveText(/^[\d,]+ sounds$/)
  await expect(
    page.locator('.create-slot:not(:has(.create-card.music)) .card-templates'),
  ).toHaveCount(7 + cards3d)
})

/** Layout problems of every Home format bubble (docs/spec/shell.md, Format bubbles). */
function bubbleProblems(page: Page) {
  return page.evaluate(() => {
    const found: string[] = []
    const panel = document.querySelector('.home-panel')!
    const panelBox = panel.getBoundingClientRect()
    if (panel.scrollWidth > panel.clientWidth || document.documentElement.scrollWidth > innerWidth)
      found.push('Home scrolls horizontally')
    const bubbles = [...document.querySelectorAll<HTMLElement>('.card-formats')]
    const obstacles = [...document.querySelectorAll('.create-card, .templates-section'), ...bubbles]
    for (const bubble of bubbles) {
      const card = bubble.closest('.create-slot')!.querySelector('.create-card')!
      const cardBox = card.getBoundingClientRect()
      const box = bubble.getBoundingClientRect()
      const label = bubble.getAttribute('aria-label')
      const border = cardBox.bottom - parseFloat(getComputedStyle(card).borderBottomWidth) / 2
      if (Math.abs((box.top + box.bottom) / 2 - border) > 1)
        found.push(`${label}: centre is off the bottom border`)
      if (box.left < panelBox.left || box.right > panelBox.right)
        found.push(`${label}: bubble is clipped horizontally`)
      const grid = bubble.closest('.create-grid')!.getBoundingClientRect()
      if (box.bottom > grid.bottom)
        found.push(`${label}: bubble extends past the space reserved below the cards`)
      const line = bubble.querySelector('.card-format-lines')!
      const lineBox = line.getBoundingClientRect()
      const items = [...line.querySelector('.card-format-list')!.children].filter(
        // the second line starts at the clip's bottom edge, give or take rounding noise
        (item) => item.getBoundingClientRect().top < lineBox.bottom - 0.5,
      )
      if (!items.length) found.push(`${label}: no extension fits`)
      // the dots follow the last visible extension at the normal gap, with no empty space
      const dots = bubble.querySelector('.card-format-more')!.getBoundingClientRect()
      const last = items.at(-1)?.getBoundingClientRect()
      const gap = parseFloat(getComputedStyle(bubble).columnGap)
      const space =
        getComputedStyle(bubble).direction === 'rtl'
          ? lineBox.left - dots.right
          : dots.left - lineBox.right
      if (!last || Math.abs(lineBox.right - last.right) > 1 || Math.abs(space - gap) > 1)
        found.push(`${label}: empty space before the dots`)
      for (const item of items) {
        const r = item.getBoundingClientRect()
        if (Math.abs(r.top - items[0].getBoundingClientRect().top) > 1)
          found.push(`${label}: extensions wrap`)
        if (
          r.left < lineBox.left - 1 ||
          r.right > lineBox.right + 1 ||
          r.bottom > lineBox.bottom + 1
        )
          found.push(`${label}: extension is cut off`)
      }
      if (!bubble.querySelector('.card-format-more svg')) found.push(`${label}: dots missing`)
      if (bubble.querySelector('svg') !== bubble.querySelector('.card-format-more svg'))
        found.push(`${label}: leading icon present`)
      for (const other of obstacles) {
        if (other === card || other === bubble) continue
        const b = other.getBoundingClientRect()
        if (box.left < b.right && b.left < box.right && box.top < b.bottom && b.top < box.bottom)
          found.push(`${label}: bubble overlaps ${other.className}`)
      }
    }
    return found
  })
}

// 682 px: the narrowest three-column cards (199 px, shell.md, Balanced create rows), where
// Music's two nine-character first extensions are the tightest fit
for (const width of [320, 390, 650, 651, 682, 1050, 1051, 1100, 1101, 1280, 1366, 1920, 2560]) {
  test(`format bubbles stay centred on card borders in one line at ${width} px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 844 })
    await page.goto('/')
    // two bubbles on every editor card; the 3D card only with 3D on (scene3d.md, Feature switch)
    await expect(page.locator('.card-formats')).toHaveCount(feature3d ? 26 : 24)
    await expect(page.locator('.templates-section')).toBeVisible()
    await page.evaluate(() => document.fonts.ready)
    // WebKit on macOS fits the clips (format-fit.ts) once more after fonts.ready resolves
    await expect.poll(() => bubbleProblems(page)).toEqual([])
  })
}

test('format bubble dots follow the last visible extension after resizing and in right-to-left', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1366, height: 844 })
  await page.goto('/')
  await expect(page.locator('.card-formats')).toHaveCount(feature3d ? 26 : 24)
  await page.evaluate(() => document.fonts.ready)
  // the bubbles measure in the frame after their observer reports (docs/spec/shell.md)
  await expect.poll(() => bubbleProblems(page)).toEqual([])
  for (const width of [700, 1920, 420]) {
    await page.setViewportSize({ width, height: 844 })
    await expect.poll(() => bubbleProblems(page)).toEqual([])
  }
  await page.evaluate(() => localStorage.setItem('gladoffice.ui.language', 'ar'))
  await page.reload()
  await expect(page.locator('html')).toHaveAttribute('dir', 'rtl')
  await expect(page.locator('.card-formats')).toHaveCount(feature3d ? 26 : 24)
  await expect.poll(() => bubbleProblems(page)).toEqual([])
  await page.setViewportSize({ width: 1100, height: 844 })
  await expect.poll(() => bubbleProblems(page)).toEqual([])
})

test('format bubbles show full lists on hover without leading icons', async ({ page }) => {
  await page.goto('/')
  for (const category of homeCategories) {
    for (const [type, lines] of [
      ['opens', [`Opens: ${category.opens.join(' ')}`]],
      [
        'savesAndExports',
        [
          ...(category.exports.length ? [`Exports: ${category.exports.join(' ')}`] : []),
          `Saves: ${category.saves.join(' ')}`,
        ],
      ],
    ] as const) {
      const bubble = page.locator(`.card-formats.${category.id}[data-formats="${type}"]`)
      await expect(bubble).not.toHaveAttribute('title')
      await expect(bubble.locator('svg')).toHaveCount(1)
      await expect(bubble.locator('.card-format-more svg')).toBeVisible()
      await bubble.hover()
      const tip = page.getByRole('tooltip')
      await expect(tip.locator('.card-format-tooltip-label')).toHaveText(lines)
      await expect(tip.locator('.card-format-tooltip-hint')).toHaveText(
        'Click to create a new file',
      )
      await expect(bubble).toHaveAttribute('aria-describedby', (await tip.getAttribute('id'))!)
      await page.mouse.move(0, 0)
      await expect(tip).toHaveCount(0)
    }
  }
})

test('format tooltips flip and shift inside the viewport', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 380 })
  await page.goto('/')
  const bubble = page.locator('.card-formats.code[data-formats="opens"]')
  await bubble.scrollIntoViewIfNeeded()
  await bubble.evaluate((el) => {
    const panel = document.querySelector('.home-panel')!
    panel.scrollTop += el.getBoundingClientRect().bottom - (innerHeight - 18)
  })
  await bubble.focus()
  const tip = page.getByRole('tooltip')
  await expect(tip).toContainText('.toml .log')
  const bounds = await tip.boundingBox()
  const anchor = await bubble.boundingBox()
  expect(bounds!.x).toBeGreaterThanOrEqual(8)
  expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(382)
  expect(bounds!.y).toBeGreaterThanOrEqual(8)
  expect(bounds!.y + bounds!.height).toBeLessThan(anchor!.y)
  await page.setViewportSize({ width: 320, height: 480 })
  await expect(tip).toBeVisible()
  const shifted = await tip.boundingBox()
  expect(shifted!.x).toBeGreaterThanOrEqual(8)
  expect(shifted!.x + shifted!.width).toBeLessThanOrEqual(312)

  await page.evaluate(() => {
    localStorage.setItem('gladoffice.ui.language', 'ar')
    localStorage.setItem('gladoffice.ui.theme', 'dark')
  })
  await page.reload()
  await expect(page.locator('html')).toHaveAttribute('dir', 'rtl')
  await bubble.focus()
  const codeOpens = homeCategories.find((category) => category.id === 'code')!.opens.join(' ')
  await expect(tip.locator('.card-format-tooltip-label')).toHaveText(`يفتح: ${codeOpens}`)
  await expect(tip.locator('bdi')).toHaveAttribute('dir', 'ltr')
  await expect(tip.locator('bdi')).toHaveText(codeOpens)
  const rtl = await tip.boundingBox()
  expect(rtl!.x).toBeGreaterThanOrEqual(8)
  expect(rtl!.x + rtl!.width).toBeLessThanOrEqual(312)
  expect(rtl!.y).toBeGreaterThanOrEqual(8)
  expect(rtl!.y + rtl!.height).toBeLessThanOrEqual(472)
})

test('format tooltips open by keyboard and bubble actions work with Enter and Space', async ({
  page,
}) => {
  await page.goto('/')
  const bubble = page.locator('.card-formats.docs[data-formats="opens"]')
  await page.locator('.create-card.docs').focus()
  await page.keyboard.press(tabKey(page))
  await expect(bubble).toBeFocused()
  await expect(page.getByRole('tooltip')).toContainText('Opens: .docx .docm .dotx')
  await page.keyboard.press('Escape')
  await expect(page.getByRole('tooltip')).toHaveCount(0)
  await page.keyboard.press(tabKey(page))
  await expect(page.getByRole('tooltip')).toContainText('Exports: .pdf .html .png')
  await expect(page.getByRole('tooltip')).toContainText('Saves: .docx .docm .dotx')
  await page.keyboard.press(tabKey(page))
  await expect(page.getByRole('tooltip')).toHaveCount(0)

  let pickers = 0
  page.on('filechooser', () => pickers++)
  for (const key of ['Enter', 'Space']) {
    for (const type of ['opens', 'savesAndExports']) {
      await page.locator(`.card-formats.code[data-formats="${type}"]`).focus()
      await page.keyboard.press(key)
      await expect((await editor(page, 'code')).locator('.cm-content').first()).toHaveText('')
      await expect(page.locator('.tab[aria-selected="true"]')).toContainText('Untitled text')
      await closeActive(page)
    }
  }
  expect(pickers).toBe(0)
})

test('touch bubble taps act and long presses explain without acting', async ({ page, browser }) => {
  test.skip(browser.browserType().name() !== 'chromium', 'Held touch input uses Chromium CDP')
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    hasTouch: true,
  })
  const phone = await context.newPage()
  try {
    await fallbackFileApis(phone)
    await page.goto('/')
    await phone.goto(new URL('/', page.url()).href)
    const client = await context.newCDPSession(phone)
    let pickers = 0
    phone.on('filechooser', () => pickers++)
    for (const type of ['opens', 'savesAndExports']) {
      const bubble = phone.locator(`.card-formats.docs[data-formats="${type}"]`)
      await bubble.scrollIntoViewIfNeeded()
      const box = (await bubble.boundingBox())!
      await client.send('Input.dispatchTouchEvent', {
        type: 'touchStart',
        touchPoints: [{ x: box.x + box.width / 2, y: box.y + box.height / 2 }],
      })
      await expect(phone.getByRole('tooltip')).toBeVisible()
      await expect(phone.getByRole('tooltip').locator('.card-format-tooltip-hint')).toHaveText(
        'Tap to create',
      )
      await client.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
      await expect(phone.getByRole('tooltip')).toBeVisible()
      expect(pickers).toBe(0)
      await expect(phone.locator('.tab:not(.home-tab)')).toHaveCount(0)
      await phone.locator('.home-heading h1').tap()
      await expect(phone.getByRole('tooltip')).toHaveCount(0)
    }
    await phone.locator('.card-formats.web[data-formats="opens"]').tap()
    await editor(phone, 'design')
    await expect(phone.locator('.tab[aria-selected="true"]')).toContainText('Untitled website')
    await phone.getByRole('button', { name: 'GladOffice home' }).tap()
    await phone.locator('.card-formats.web[data-formats="savesAndExports"]').tap()
    await editor(phone, 'design')
    await expect(phone.locator('.tab[aria-selected="true"]')).toContainText('Untitled website')
    await expect(phone.getByRole('tooltip')).toHaveCount(0)
    expect(pickers).toBe(0)
  } finally {
    await context.close()
  }
})

test('home is an immediately useful suite without accounts or external requests', async ({
  page,
  baseURL,
}) => {
  const origin = new URL(baseURL!).origin
  const external: string[] = []
  page.on('request', (request) => {
    if (new URL(request.url()).origin !== origin && !request.url().startsWith('data:'))
      external.push(request.url())
  })
  await page.goto('/')
  await expect(
    page.getByRole('heading', {
      name: 'One free office to rule them all. No account, no tracking',
    }),
  ).toBeVisible()
  for (const name of ['New Doc', 'New Sheet', 'New Slides', 'New PDF', 'New Text', 'New Score'])
    await expect(page.getByRole('link', { name: homeCardName(name) })).toBeVisible()
  await expect(
    page.getByRole('button', { name: 'Open or drop a file', exact: false }),
  ).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Recent files' })).toBeVisible()
  await expect(page.locator('iframe')).toHaveCount(0)
  expect(external).toEqual([])
  // The paint timing entry is queued shortly after the frame is presented.
  await expect
    .poll(() => page.evaluate(() => performance.getEntriesByName('first-contentful-paint').length))
    .toBeGreaterThan(0)
  const paints = await page.evaluate(() => ({
    fcp: performance.getEntriesByName('first-contentful-paint')[0]?.startTime ?? 0,
    wasm: performance
      .getEntriesByType('resource')
      .filter((entry) => entry.name.includes('.wasm'))
      .map((entry) => entry.startTime),
  }))
  expect(paints.fcp).toBeGreaterThan(0)
  expect(paints.wasm.every((start) => start > paints.fcp)).toBe(true)
})

test('mobile home fits the viewport and keeps every editor reachable', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/')
  await expect(page.locator('.create-card.docs')).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
  await page.locator('.create-card.code').scrollIntoViewIfNeeded()
  await expect(page.locator('.create-card.code')).toBeInViewport()
})

test('drag and drop, recent reopen, persistent tabs, and dirty close cancel', async ({ page }) => {
  await page.goto('/')
  await dropFile(
    page,
    'work.md',
    Buffer.from('# Working note\n\nOriginal text.\n'),
    'text/markdown',
  )
  const frame = await editor(page, 'code')
  const text = frame.locator('.cm-content').first()
  await expect(text).toContainText('Working note')
  // An in-page editor shares the page's theme.
  await page.getByRole('button', { name: 'Theme: light', exact: true }).click()
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
  await text.locator('.cm-line').last().click()
  await expect(text).toBeFocused()
  await page.keyboard.press('ControlOrMeta+End')
  await page.keyboard.type(' Unsaved browser edit')
  await expect(page.locator('.tab.is-dirty')).toHaveCount(1)
  await page.getByRole('button', { name: 'GladOffice home' }).click()
  await page.locator('.create-card.docs').click()
  await editor(page, 'docs')
  await page.getByRole('tab').filter({ hasText: 'work.md' }).click()
  await expect(text).toContainText('Unsaved browser edit')
  await page.locator('.tab[aria-selected="true"] .tab-close').click()
  await expect(page.getByRole('dialog').filter({ hasText: 'Save your changes?' })).toBeVisible()
  await page.getByRole('button', { name: 'Cancel', exact: true }).click()
  await expect(text).toContainText('Unsaved browser edit')
  await page.getByRole('button', { name: 'GladOffice home' }).click()
  await page
    .getByRole('button')
    .filter({ has: page.locator('.recent-file-name', { hasText: 'work.md' }) })
    .click()
  await expect(page.locator('.editor-page[data-editor-kind="code"]')).toHaveCount(1)
  await expect(text).toContainText('Unsaved browser edit')
})

test('unsupported drops are reported without opening an empty editor', async ({ page }) => {
  await page.goto('/')
  // only an empty file is refused (docs/spec/conversions.md, Unknown files)
  await dropFile(page, 'empty.bin', Buffer.alloc(0), '')
  await expect(page.getByRole('alert')).toContainText('not a supported file type')
  await expect(page.locator('iframe')).toHaveCount(0)
})

test('settings stay local and AI settings require explicit intent', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Theme: light', exact: true }).click()
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
  await page.reload()
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
  // the AI button opens the agent dock as the AI settings (no modal)
  await page.locator('#ai-button').click()
  await expect(page.locator('#agent-dock')).toBeVisible()
  await expect(page.locator('#ai-panel #provider')).toBeVisible()
  await expect(page.locator('#agent-dock')).not.toContainText('could not load')
  await page.getByRole('button', { name: 'Close AI assistant' }).click()
  await expect(page.locator('#agent-dock')).not.toBeVisible()
})

/** Save the active design by download and read its size. */
async function savedDesignSize(page: Page, testInfo: TestInfo): Promise<[number, number]> {
  await expect(page.locator('.editor-panel:not([hidden]) .editor-loading')).toHaveCount(0, {
    timeout: 60_000,
  })
  await expect(page.locator('.tab.design[aria-selected="true"]')).toHaveCount(1)
  const next = page.waitForEvent('download')
  await page.keyboard.press('Control+s')
  const download = await next
  const path = testInfo.outputPath(download.suggestedFilename())
  await download.saveAs(path)
  const doc = await gladDocument(await readFile(path))
  return [doc.width, doc.height]
}

test('the Design card opens an A4 portrait design at once', async ({ page }, testInfo) => {
  await page.goto('/')
  await expect(page.getByRole('button', { name: 'More design sizes' })).toHaveCount(0)
  await page.locator('.create-card.design').click()
  expect(await savedDesignSize(page, testInfo)).toEqual([794, 1123])
})

test('Home count buttons open their libraries and return with Back', async ({ page }) => {
  await page.goto('/')
  for (const width of [1280, 390]) {
    await page.setViewportSize({ width, height: 844 })
    for (const [id, count, heading, address] of [
      ['slides', /templates$/, 'Presentation', '#/templates?category=presentation'],
      ['design', /templates$/, 'Design', '#/templates?category=designs'],
      ['web', /templates$/, 'Website & App', '#/templates?category=website-app'],
      ['movie', /templates$/, 'Video', '#/templates?category=videos'],
      ['music', /pieces$/, 'Music library', '#/music-lib'],
    ] as const) {
      const slot = page.locator(`.create-slot:has(.create-card.${id})`)
      // every count is a link to its library's address (shell.md, Library count buttons)
      const button = slot.getByRole('link', { name: count })
      await expect(button).toHaveAttribute('href', address)
      await expect(button).toHaveAttribute(
        'title',
        id === 'music' ? 'Open the music library' : 'Open the template library',
      )
      await expect(button).toHaveCSS('cursor', 'pointer')
      await button.focus()
      await expect(button).toBeFocused()
      await expect(button).toHaveCSS('outline-style', 'solid')
      // Exercise the native keyboard activation keys and pointer activation.
      if (width === 390) await button.click()
      else await button.press('Enter')
      const library = page.getByRole('dialog', {
        name: id === 'music' ? 'Music library' : 'Template library',
        exact: true,
      })
      await expect(library).toBeVisible()
      await expect(page).toHaveURL(new RegExp(address.replace('?', '\\?') + '$'))
      await expect(library.getByRole('heading', { name: heading, exact: true })).toBeVisible()
      if (id !== 'music') await expect(library.getByTestId('template-card').first()).toBeVisible()
      await expect(page.locator('.tab:not(.home-tab)')).toHaveCount(0)
      await page.goBack()
      await expect(library).toBeHidden()
      await expect(page.locator('#home-panel')).toBeVisible()
    }
  }
})

test('the Home template search opens the gallery with its results', async ({ page }) => {
  await page.goto('/')
  const input = page.locator('#template-search')
  const gallery = page.locator('#template-gallery')
  await input.fill('resume')
  const button = page
    .locator('.template-search')
    .getByRole('button', { name: 'Search templates', exact: true })
  await expect(button).toHaveCSS('cursor', 'pointer')
  const bounds = await input.locator('../..').boundingBox()
  const inset = await button.boundingBox()
  expect(inset!.x).toBeGreaterThan(bounds!.x)
  expect(inset!.x + inset!.width).toBeLessThanOrEqual(bounds!.x + bounds!.width)
  await input.focus()
  await page.keyboard.press(tabKey(page))
  await expect(button).toBeFocused()
  await button.click()
  await expect(gallery).toBeVisible()
  await expect(gallery.getByPlaceholder('Search by name, tag or style')).toHaveValue('resume')
  await gallery.getByRole('button', { name: 'Close', exact: true }).click()
  await expect(gallery).toBeHidden()
  // words in other languages find templates too (the multilingual search data)
  for (const words of ['poster', '海报']) {
    await input.fill(words)
    await input.press('Enter')
    await expect(gallery).toBeVisible()
    await expect(gallery.getByPlaceholder('Search by name, tag or style')).toHaveValue(words)
    // the multilingual search data is large: the first search waits for it
    await expect(gallery.getByTestId('template-card').first()).toBeVisible({ timeout: 60_000 })
    await gallery.getByRole('button', { name: 'Close' }).first().click()
    await expect(gallery).toBeHidden()
  }
})

test('the gallery has its address: a category in it, Back closes it', async ({ page }) => {
  await page.goto('/')
  const gallery = page.locator('#template-gallery')
  await page
    .locator('.templates-section')
    .getByRole('link', { name: /See all/ })
    .click()
  await expect(gallery).toBeVisible()
  await expect(page).toHaveURL(/#\/templates$/)
  // the gallery's own heading is its only title; no language or photo filter
  // the sidebar's first entry reads All (c940e70b67); the heading is Template library
  await expect(gallery.getByRole('heading', { name: 'Template library', exact: true })).toHaveCount(
    1,
  )
  await expect(gallery.getByRole('link', { name: 'All', exact: true }).first()).toHaveAttribute(
    'href',
    '#/templates',
  )
  await expect(gallery.getByLabel('Language of the design')).toHaveCount(0)
  await expect(gallery.getByText('No photos needed')).toHaveCount(0)
  await gallery.getByRole('link', { name: 'Poster', exact: true }).first().click()
  await expect(page).toHaveURL(/#\/templates\?category=poster$/)
  await page.goBack()
  await expect(gallery).toBeHidden()
  await expect(page).toHaveURL(/#\/home$|\/$/)
  // the address opens it again on that category; closing leaves Home
  await page.goto('/#/templates?category=poster')
  await expect(gallery).toBeVisible({ timeout: 15_000 })
  await expect(gallery.getByRole('heading', { name: 'Poster' })).toBeVisible()
  await gallery.getByRole('button', { name: 'Close' }).first().click()
  await expect(gallery).toBeHidden()
  await expect(page).toHaveURL(/#\/home$/)
})

test('a template link opens its preview', async ({ page }) => {
  const [summary] = decodeSummary(
    JSON.parse(await readFile(resolve(repoRoot, 'packages/templates/src/index.json'), 'utf8')),
  )
  const first = JSON.parse(
    await readFile(resolve(repoRoot, `packages/templates/templates/${summary!.id}.json`), 'utf8'),
  ) as { id: string; name: string }
  await page.goto(`/#/templates/${first!.id}`)
  const preview = page.getByRole('dialog', { name: first!.name })
  await expect(preview).toBeVisible({ timeout: 15_000 })
  await expect(preview.getByRole('button', { name: 'Use this template' })).toBeVisible()
  // no Copy link and no note under Use this template: the address bar holds the link
  await expect(preview.getByRole('button', { name: 'Copy link' })).toHaveCount(0)
  await expect(preview).not.toContainText('Opens as your own copy')
  await preview.getByRole('button', { name: 'Close' }).click()
  await expect(preview).toBeHidden()
  await expect(page).toHaveURL(/#\/home$/)
  // a link to nothing says so
  await page.goto('/#/templates/no-such-template')
  await expect(page.locator('#notices')).toContainText('This template link leads nowhere')
  await expect(page).toHaveURL(/#\/home$/)
})

// docs/spec/shell.md, Home › Templates › Preview facts link to the gallery
for (const width of [1400, 390]) {
  test(`Made with lines up with the facts' second column at ${width} px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 })
    await page.goto('/#/templates/website-taipei-studio-ledger-g8195')
    const preview = page.getByRole('dialog', { name: /Taipei/ })
    await expect(preview).toBeVisible({ timeout: 15_000 })
    const madeWith = preview.locator('[data-made-with]')
    await expect(madeWith).toBeVisible()
    const box = (selector: string) =>
      preview.locator(selector).evaluate((e) => ({
        left: Math.round(e.getBoundingClientRect().left),
        align: getComputedStyle(e).textAlign,
      }))
    const secondFact = await box('dl > div:nth-child(2) dt')
    const label = await box('[data-made-with] > dt')
    const value = await box('[data-made-with] > dd > a')
    expect(label).toEqual(secondFact)
    expect(value.left).toBe(secondFact.left)
    expect(value.align).toBe(secondFact.align)
  })
}

// docs/spec/shell.md, Home › Templates › Preview facts link to the gallery: the style names
// come from their own small file, never the picker's browse data, and show with the facts
test('the Style row shows its names together with Made with', async ({ page }) => {
  const picker: string[] = []
  page.on('request', (request) => {
    const file = /\/picker\/([\w.-]+\.json)$/.exec(request.url())?.[1]
    if (file) picker.push(file)
  })
  await page.goto('/#/templates/website-lanterns-on-the-lawn-g10720')
  const preview = page.getByRole('dialog', { name: /Lanterns/ })
  await expect(preview).toBeVisible({ timeout: 15_000 })
  // the first moment Made with shows, the Style row is there too
  const seen = await page.waitForFunction(() =>
    document.querySelector('[data-made-with]')
      ? document.querySelector('[data-styles]')
        ? 'together'
        : 'alone'
      : null,
  )
  expect(await seen.jsonValue()).toBe('together')
  const shown = await page.evaluate(() => performance.now())
  const styles = preview.locator('[data-styles]')
  await expect(styles).toContainText('Style')
  // its names, links to the gallery, follow at once (never an id); timed in the page, so
  // a slow browser's round trips do not count
  const linked = await page.waitForFunction(
    () => document.querySelector('[data-styles] a') && performance.now(),
    undefined,
    { timeout: 5_000 },
  )
  const named = ((await linked.jsonValue()) as number) - shown
  expectBudget(expect, 'style names after Made with, ms', named, 1_000)
  const first = styles.getByRole('link').first()
  await expect(first).toBeVisible()
  expect(await first.getAttribute('href')).toMatch(/^#\/templates\?style=[a-z0-9-]+$/)
  expect((await styles.innerText()).replace('Style', '')).not.toMatch(/\b[a-z0-9]+(-[a-z0-9]+)+\b/)
  expect(picker).toEqual(['style-names-en.json'])
})

// docs/spec/shell.md, Home › Templates › Preview facts
test("the preview's Uses row links to the gallery filtered by that use", async ({ page }) => {
  await page.goto('/#/templates/poster-local1000-tech-startup-liquid-blob-g20702')
  const preview = page.locator('.template-preview')
  await expect(preview).toBeVisible({ timeout: 15_000 })
  const uses = preview.locator('[data-uses]')
  await expect(uses.locator('dt')).toHaveText('Use')
  // the use names of the reviewed vocabulary (packages/templates/uses/uses.json)
  await expect(uses.getByRole('link')).toHaveText(['AI product', 'Product and service launch'])
  await expect(preview).not.toContainText('Photos to add')
  await uses.getByRole('link', { name: 'Product and service launch' }).click()
  await expect(page).toHaveURL(/#\/templates\?use=product-launch$/)
  await expect(preview).toHaveCount(0)
  // the gallery shows the use as its chosen filter
  await expect(page.locator('[data-filter-chip="use"]')).toContainText('Product and service launch')
})

// docs/spec/shell.md, Home › Templates › Preview page strip fits
test('a preview with many pages keeps its facts inside the dialog', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  // a video template with eleven scenes: its page strip is wider than the stage
  await page.goto('/#/templates/video-how-a-wing-lifts-a-plane-g35205')
  const preview = page.locator('.template-preview')
  await expect(preview.locator('.template-preview-pages .page-thumb')).toHaveCount(11, {
    timeout: 15_000,
  })
  const sizes = await preview.evaluate((dialog) => {
    const strip = dialog.querySelector('.template-preview-pages')!
    const facts = dialog.querySelector('.facts')!.getBoundingClientRect()
    return {
      dialog: [dialog.scrollWidth, dialog.clientWidth],
      strip: [strip.scrollWidth, strip.clientWidth],
      factsRight: facts.right,
      dialogRight: dialog.getBoundingClientRect().right,
    }
  })
  expect(sizes.dialog[0]).toBeLessThanOrEqual(sizes.dialog[1])
  expect(sizes.factsRight).toBeLessThanOrEqual(sizes.dialogRight + 0.5)
  // the strip scrolls inside the stage instead
  expect(sizes.strip[0]).toBeGreaterThan(sizes.strip[1])
})

// docs/spec/shell.md, Home › Templates › Preview language
test("the preview's language list redraws the template and opens it in that language", async ({
  page,
}) => {
  // a French poster with English, Chinese, Spanish, Japanese and Korean translations
  const id = 'poster-dieppe-kite-festival-g2267'
  await page.goto(`/#/templates/${id}`)
  const preview = page.getByRole('dialog', { name: 'Dieppe Kite Festival Poster' })
  await expect(preview).toBeVisible({ timeout: 15_000 })
  const list = preview.getByRole('combobox', { name: 'Language' })
  // the interface language, which the template has (the shared Select: the trigger holds
  // the value, the rows show while its list is open)
  await expect(list).toHaveAttribute('value', 'en')
  await list.click()
  // the names are the browser's own (Intl.DisplayNames): macOS's names the scripts as
  // "Chinese, Simplified"
  const [simplified, traditional] = await page.evaluate(() => {
    const names = new Intl.DisplayNames(['en'], { type: 'language' })
    return [names.of('zh-Hans'), names.of('zh-Hant')]
  })
  await expect(preview.locator('[role="option"]')).toHaveText([
    'French (original)',
    'English',
    simplified!,
    traditional!,
    'Spanish',
    'Japanese',
    'Korean',
  ])
  await preview.locator('[role="option"][data-value="zh"]').click()
  await expect(page.getByRole('dialog', { name: '迪耶普国际风筝节海报' })).toBeVisible()
  // nothing else changes: the interface and the address stay
  await expect(page.locator('html')).toHaveAttribute('lang', /^en/)
  await expect(page).toHaveURL(new RegExp(`#/templates/${id}$`))
  await page.getByRole('button', { name: 'Use this template' }).click()
  // the document is in Chinese, but its name is the interface's "Untitled …" (shell.md, Names
  // never come from a template)
  const frame = await editor(page, 'design')
  await expect(frame.locator('body')).toContainText(/[\u4e00-\u9fff]{2}/, { timeout: 20_000 })
  await expect(page.locator('.tab.design[aria-selected="true"]')).toContainText('Untitled design')
})

test("a template card opens its preview at the template's address, and Back closes it", async ({
  page,
}) => {
  await page.goto('/')
  const card = page.locator('.templates-section').getByTestId('template-card').first()
  await expect(card).toBeVisible({ timeout: TEMPLATES_LOAD })
  // one control: no caption, no preview button of its own
  await expect(card.getByRole('button')).toHaveCount(0)
  await expect(card).not.toContainText('Click to edit')
  const name = (await card.locator('.card-name').textContent())!
  await expect(
    page.locator('.templates-section').getByRole('link', { name }).first(),
  ).toHaveAttribute('aria-haspopup', 'dialog')
  await card.click()
  const preview = page.getByRole('dialog', { name })
  await expect(preview).toBeVisible()
  await expect(preview.getByRole('button', { name: 'Use this template' })).toBeVisible()
  await expect(page).toHaveURL(/#\/templates\/[^/?]+$/)
  const address = page.url()
  await page.goBack()
  await expect(preview).toBeHidden()
  await expect(page).toHaveURL(/#\/home$|\/$/)
  await expect(page.locator('.tab')).toHaveCount(0)
  // the address opens the same preview again; Escape leaves Home
  await page.goto(address)
  await expect(preview).toBeVisible({ timeout: TEMPLATES_LOAD })
  await page.keyboard.press('Escape')
  await expect(preview).toBeHidden()
  await expect(page).toHaveURL(/#\/home$/)
})

test('a card pressed while its thumbnail arrives still opens its preview', async ({ page }) => {
  // docs/spec/shell.md, Home › Templates › Cards: the thumbnail replaces the placeholder
  // under a press that is already down; browsers fire no click when the node pressed is
  // removed, so the card's contents take no pointer events
  await page.goto('/')
  const card = page.locator('.templates-section').getByTestId('template-card').first()
  await expect(card).toBeVisible({ timeout: TEMPLATES_LOAD })
  await card.scrollIntoViewIfNeeded()
  const name = (await card.locator('.card-name').textContent())!
  const box = (await card.locator('[data-card-frame]').boundingBox())!
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
  await page.mouse.down()
  // what the thumbnail's arrival does: a new node in place of the one under the pointer
  await card.locator('[data-card-frame]').evaluate((frame) => {
    const pressed = frame.firstElementChild!
    pressed.replaceWith(pressed.cloneNode(true))
  })
  await page.mouse.up()
  await expect(page.getByRole('dialog', { name })).toBeVisible()
  await expect(page).toHaveURL(/#\/templates\/[^/?]+$/)
})

test("a gallery card's preview returns to the gallery on Back", async ({ page }) => {
  await page.goto('/#/templates?category=poster')
  const gallery = page.locator('#template-gallery')
  await expect(gallery).toBeVisible({ timeout: TEMPLATES_LOAD })
  const search = gallery.getByPlaceholder('Search by name, tag or style')
  await search.fill('poster')
  await expect(gallery.getByTestId('template-count')).not.toHaveText('Searching…', {
    timeout: 60_000,
  })
  const card = gallery.getByTestId('template-card').first()
  const name = (await card.locator('.card-name').textContent())!
  await card.click()
  const preview = gallery.getByRole('dialog', { name })
  await expect(preview).toBeVisible()
  await expect(page).toHaveURL(/#\/templates\/[^/?]+$/)
  await page.goBack()
  await expect(preview).toBeHidden()
  await expect(gallery).toBeVisible()
  await expect(page).toHaveURL(/#\/templates\?q=poster&category=poster$/)
  await expect(search).toHaveValue('poster')
  // the close button returns there too, by the same history entry
  await card.click()
  await expect(preview).toBeVisible()
  await preview.getByRole('button', { name: 'Close' }).click()
  await expect(preview).toBeHidden()
  await expect(gallery).toBeVisible()
  await expect(page).toHaveURL(/#\/templates\?q=poster&category=poster$/)
  // the link opened the gallery: closing it leaves Home
  await gallery.getByRole('button', { name: 'Close' }).first().click()
  await expect(gallery).toBeHidden()
  await expect(page).toHaveURL(/#\/home$/)
})

test("Use this template in a card's preview opens the design", async ({ page }) => {
  await page.goto('/')
  const card = page.locator('.templates-section').getByTestId('template-card').first()
  await expect(card).toBeVisible({ timeout: 15_000 })
  const entries = () => page.evaluate(() => history.length)
  const home = await entries()
  await card.click()
  await expect(page.locator('.tab')).toHaveCount(0)
  await page.locator('.template-preview').getByRole('button', { name: 'Use this template' }).click()
  await expect(page.locator('.template-preview')).toHaveCount(0)
  await expect(page.locator('.tab.design[aria-selected="true"]')).toHaveCount(1)
  await expect(page).not.toHaveURL(/#\/templates/)
  // history is [..., Home, the design]: the preview's entry became the design's
  expect(await entries()).toBe(home + 1)
  await page.goBack()
  await expect(page).toHaveURL(/#\/home$|\/$/)
  await expect(page.locator('.tab.design[aria-selected="true"]')).toHaveCount(0)
  await expect(page.locator('.template-preview')).toHaveCount(0)

  // from the gallery: one Back reaches the gallery on its category, a second leaves it
  await page.goto('/')
  const gallery = page.locator('#template-gallery')
  await page
    .locator('.templates-section')
    .getByRole('link', { name: /See all/ })
    .click()
  await expect(gallery).toBeVisible()
  await gallery.getByRole('link', { name: 'Poster', exact: true }).first().click()
  await expect(page).toHaveURL(/#\/templates\?category=poster$/)
  await gallery.getByTestId('template-card').first().click()
  await gallery
    .locator('.template-preview')
    .getByRole('button', { name: 'Use this template' })
    .click()
  await expect(gallery).toBeHidden()
  await expect(page.locator('.tab.design[aria-selected="true"]')).toHaveCount(1)
  await page.goBack()
  await expect(page).toHaveURL(/#\/templates\?category=poster$/)
  await expect(gallery).toBeVisible()
  await expect(page.locator('.template-preview')).toHaveCount(0)
  await page.goBack()
  await expect(page).toHaveURL(/\/$/)
  await expect(gallery).toBeHidden()
  await expect(page.locator('.tab.design[aria-selected="true"]')).toHaveCount(0)
})

test('a recent file can be starred, sorted by name and removed on its own', async ({
  page,
}, testInfo) => {
  await page.goto('/')
  const paths = ['b-notes.txt', 'a-notes.txt', 'c-notes.txt'].map((name) =>
    testInfo.outputPath(name),
  )
  for (const path of paths) await writeFile(path, path)
  for (const path of paths) {
    const chooser = page.waitForEvent('filechooser')
    if (await page.locator('.tab').count())
      await page.getByRole('button', { name: 'GladOffice home' }).click()
    await page.getByRole('button', { name: 'Open or drop a file', exact: false }).click()
    await (await chooser).setFiles(path)
    await expect(page.locator('.tab[aria-selected="true"]')).toContainText(
      path.split(/[\\/]/).pop()!,
    )
    await closeActive(page)
  }
  await page
    .getByRole('button', { name: 'GladOffice home' })
    .click()
    .catch(() => {})
  const names = () => page.locator('.recent-file-name').allTextContents()
  await expect(page.locator('.recent-file-name')).toHaveCount(3)
  expect(await names()).toEqual(['c-notes.txt', 'a-notes.txt', 'b-notes.txt'])
  await page.getByRole('combobox', { name: 'Sort recent files' }).click()
  await page.locator('[role="option"][data-value="name"]').click()
  await expect.poll(names).toEqual(['a-notes.txt', 'b-notes.txt', 'c-notes.txt'])
  await page.getByRole('button', { name: 'Star “c-notes.txt”' }).click()
  await expect(
    page.getByRole('button', { name: 'Remove the star from “c-notes.txt”' }),
  ).toHaveAttribute('aria-pressed', 'true')
  expect(await names()).toEqual(['c-notes.txt', 'a-notes.txt', 'b-notes.txt'])
  await page.getByRole('button', { name: 'Remove “a-notes.txt” from the list' }).click()
  await expect(page.locator('.recent-file-name')).toHaveCount(2)
  // the order and the star are remembered
  await page.reload()
  await expect(page.locator('.recent-file-name')).toHaveCount(2)
  expect(await names()).toEqual(['c-notes.txt', 'b-notes.txt'])
  await expect(page.getByRole('combobox', { name: 'Sort recent files' })).toHaveAttribute(
    'value',
    'name',
  )
})
