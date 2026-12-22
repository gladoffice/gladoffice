// SPDX-License-Identifier: Apache-2.0
// Automated UI consistency (docs/testing/ui-consistency.md): every editor and viewer in the
// registry, opened once and measured in light and dark at 1280 px, then at 390 px. The test
// names are the acceptance list there. The click-through findings are in
// ui-consistency-clickthrough.nightly.spec.ts (release suites).
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { expect, test, type Locator, type Page } from '@playwright/test'
import {
  homeCardRegistry,
  kindRegistry,
  type HomeCardEntry,
} from '../../apps/web/src/shell-registry'
import {
  editor,
  fallbackFileApis,
  feature3d,
  featureSvg,
  featureVideo,
  repoRoot,
  withoutMissingPictures,
  type EditorRoot,
  type Kind,
} from './helpers'
import { tabKey } from './helpers/keyboard'
import { installProbe, type Probe } from './ui-consistency-helpers'

interface Target {
  /** the tab's tile, which names its kind colour (`--kind-<tile>-accent`) */
  tile: string
  kind: Kind
  /** a viewer opens a sample file; an editor opens from its Home card */
  file?: string | { name: string; mimeType: string; buffer: Buffer }
}

const on = { svg: featureSvg, video: featureVideo, '3d': feature3d }
const cards: Target[] = (homeCardRegistry as readonly HomeCardEntry[])
  .filter((card) => !card.feature || on[card.feature])
  .map((card) => ({ tile: card.id, kind: card.kind }))

// one sample per viewer; a new viewer without one fails here, so none is left out
const samples = resolve(repoRoot, 'e2e/fixtures/conversion-matrix')
const viewerFile: Partial<Record<Kind, Target['file']>> = {
  ebook: `${samples}/matrix.epub`,
  archive: `${samples}/matrix.tar`,
  font: `${samples}/viewers/matrix.otf`,
  email: `${samples}/viewers/mail.eml`,
  calendar: `${samples}/matrix.ics`,
  notebook: `${samples}/matrix.ipynb`,
  video: `${samples}/viewers/clip.mp4`,
  model: `${samples}/viewers/cube.glb`,
  paged: resolve(repoRoot, 'packages/djvu/tests/fixtures/bundle.djvu'),
  cad: `${samples}/matrix.dxf`,
  hex: { name: 'mystery.xyz', mimeType: '', buffer: Buffer.alloc(512, 0x07) },
}
const viewers: Target[] = (Object.keys(kindRegistry) as Kind[])
  .filter((kind) => 'viewer' in kindRegistry[kind])
  .map((kind) => {
    const file = viewerFile[kind]
    if (!file) throw new Error(`ui-consistency.spec.ts: no sample file for the ${kind} viewer`)
    return { tile: kind, kind, file }
  })

/**
 * The File colours of the ribbon editors, which have no kind token of their own (shell.md,
 * Kind colours): light and dark, at rest.
 */
const officeColours: Record<string, { light: string; dark: string }> = {
  docs: { light: 'rgb(24, 90, 189)', dark: 'rgb(74, 158, 255)' },
  sheets: { light: 'rgb(33, 115, 70)', dark: 'rgb(52, 168, 83)' },
  pdf: { light: 'rgb(196, 62, 28)', dark: 'rgb(232, 102, 63)' },
}

/** the kinds with a library button after Quick access (shell.md, Editor families) */
const libraries = ['music', 'image', 'svg', 'audio']

/**
 * Console errors that are no fault of the page. Each entry says why.
 */
const benignErrors: RegExp[] = [
  // the e-book viewer shows a book in a sandboxed frame without scripts on purpose
  // (docs/spec/viewers.md): Chromium reports each script the book carries as blocked
  /^Blocked script execution in '[^']*' because the document's frame is sandboxed/,
  // WebKit's notice about the Report-Only Trusted Types header (docs/spec/architecture.md,
  // Trusted Types, step 1), which has no report endpoint on purpose: violations show in
  // the console, and WebKit says it will ignore the policy
  /^The Content Security Policy 'require-trusted-types-for 'script'; trusted-types [\w -]+' was delivered in report-only mode, but does not specify a 'report-to'; the policy will have no effect\. /,
]

/**
 * A Report-Only Trusted Types violation, as Firefox and WebKit print it (Chromium does not).
 * Our own HTML sinks all go through the svelte-html policy, which a source scan enforces
 * (`packages/platform/tests/trusted-sinks.test.ts`); the libraries' sinks are left until
 * step 4 (docs/spec/architecture.md, Trusted Types, sink inventory, group c).
 */
const trustedTypesReport = [
  /^\[JavaScript Error: "Content-Security-Policy: \(Report-Only policy\) .* violates the following directive: “require-trusted-types-for ’script’“" \{file: "[^"]*" line: \d+\}\]$/,
  /^\[Report Only\] This requires a TrustedHTML value else it violates the following Content Security Policy directive: "require-trusted-types-for 'script'"$/,
]

/**
 * Console errors of one kind that are a library's, not the page's. Each entry says which.
 */
const benignErrorsOf: Record<string, RegExp[]> = {
  // Univer's text input clears itself with innerHTML (Firefox, WebKit)
  sheets: trustedTypesReport,
  // the vendored foliate-js: epub.js parses each chapter with DOMParser, paginator.js
  // writes its shadow root's style with innerHTML
  ebook: trustedTypesReport,
}

/**
 * Chrome text under 4.5:1 that is known and not yet fixed, by tile: each a pattern of the
 * probe's description. Found by ui-consistency, not yet fixed; listed as fixme notes on the
 * test so the rest of the chrome stays checked.
 */
const knownLowContrast: Record<string, RegExp[]> = {}

type Method<K extends keyof Probe> = Probe[K] extends (...args: infer A) => infer R
  ? { args: A; result: R }
  : never
/** one probe call in the page */
const measure = <K extends keyof Probe>(page: Page, name: K, ...args: Method<K>['args']) =>
  page.evaluate(
    ({ name, args }) => (window.__uiProbe![name] as (...a: unknown[]) => unknown)(...args),
    { name, args: args as unknown[] },
  ) as Promise<Method<K>['result']>

async function open(page: Page, target: Target): Promise<EditorRoot> {
  await page.goto('./')
  if (target.file) {
    const chooser = page.waitForEvent('filechooser')
    await page.getByRole('button', { name: 'Open or drop a file', exact: false }).click()
    await (await chooser).setFiles(target.file)
  } else await page.locator(`.create-card.${target.tile}`).click()
  return editor(page, target.kind)
}

for (const target of [...cards, ...viewers]) {
  const { tile } = target
  const viewer = 'viewer' in kindRegistry[target.kind]
  test.describe(`ui consistency: ${tile}`, () => {
    let page: Page
    let root: EditorRoot
    const errors: string[] = []
    let found: (errors: string[]) => string[]
    let shown = ''
    /** the colour scheme and width to measure at; the tests run in an order that switches rarely */
    async function view(colorScheme: 'light' | 'dark', width = 1280) {
      // the pointer rests on the shell's corner, so no hover of an earlier test lingers
      await page.mouse.move(1, 1)
      if (shown === `${colorScheme} ${width}`) return
      shown = `${colorScheme} ${width}`
      await page.setViewportSize({ width, height: 720 })
      await page.emulateMedia({ colorScheme })
      // the shell posts the theme to each editor frame (App.svelte), a task of its own that a
      // slow machine may run after the next frame: wait until every frame has it
      await expect
        .poll(() =>
          page.evaluate(
            (scheme) =>
              [...document.querySelectorAll<HTMLIFrameElement>('iframe[data-editor-kind]')].every(
                (frame) => frame.contentDocument?.documentElement.dataset.theme === scheme,
              ),
            colorScheme,
          ),
        )
        .toBe(true)
      // a frame for the layout to reach every editor frame
      await page.evaluate(
        () => new Promise((done) => requestAnimationFrame(() => setTimeout(done))),
      )
    }
    test.beforeAll(async ({ browser }, testInfo) => {
      page = await browser.newPage({ baseURL: testInfo.project.use.baseURL })
      found = withoutMissingPictures(page)
      page.on('console', (message) => {
        if (message.type() === 'error') errors.push(message.text())
      })
      page.on('pageerror', (error) => errors.push(`pageerror: ${error.message}`))
      await fallbackFileApis(page)
      await page.addInitScript(installProbe)
      await view('light')
      root = await open(page, target)
    })
    test.afterAll(async () => page?.close())

    const fileButton = (colorScheme: 'light' | 'dark') =>
      test(`${tile}: the File button is the kind colour at rest and on hover (${colorScheme})`, async () => {
        await view(colorScheme)
        const rest = await measure(page, 'file', tile)
        expect(rest.background).toBe(rest.kind ?? officeColours[tile]?.[colorScheme])
        expect(rest.ratio).toBeGreaterThanOrEqual(4.5)
        await root.locator('.gladoffice-file-menu-trigger').hover()
        const hover = await measure(page, 'file', tile)
        if (hover.kindHover) expect(hover.background).toBe(hover.kindHover)
        expect(hover.ratio).toBeGreaterThanOrEqual(4.5)
      })

    const fileMenu = (colorScheme: 'light' | 'dark') =>
      test(`${tile}: the File menu has 8 px corners, even rows and an edge (${colorScheme})`, async () => {
        await view(colorScheme)
        await root.locator('.gladoffice-file-menu-trigger').click()
        const menu = await measure(page, 'menu')
        await page.keyboard.press('Escape')
        if (colorScheme === 'light' && !viewer) {
          // the File menu's order (shell.md, Shared editor File menu): New, New from X…, New
          // from template…
          const news = menu.labels.filter((label) => label.startsWith('New'))
          expect(menu.labels.slice(0, news.length)).toEqual(news)
          expect(news[0]).toBe('New')
          if (news.includes('New from template…')) expect(news.at(-1)).toBe('New from template…')
        }
        expect(menu.radius).toBe(8)
        expect(Math.max(...menu.rowHeights) - Math.min(...menu.rowHeights)).toBeLessThanOrEqual(1)
        expect(menu.border).toBeGreaterThanOrEqual(1.2)
      })

    const contrast = (colorScheme: 'light' | 'dark') =>
      test(`${tile}: chrome text has 4.5:1 contrast (${colorScheme})`, async () => {
        await view(colorScheme)
        const known = knownLowContrast[tile] ?? []
        const low = await measure(page, 'contrast')
        for (const found of low.filter((text) => known.some((pattern) => pattern.test(text))))
          test.info().annotations.push({
            type: 'fixme',
            description: `found by ui-consistency, not yet fixed: ${found}`,
          })
        expect(low.filter((text) => !known.some((pattern) => pattern.test(text)))).toEqual([])
      })

    const clipping = (colorScheme: 'light' | 'dark', width: number) =>
      test(`${tile}: nothing spills out of the toolbar at ${width} px`, async () => {
        await view(colorScheme, width)
        expect(await measure(page, 'clipping')).toEqual([])
      })

    // light, at 1280 px
    test(`${tile}: opens with no console error`, () => {
      const benign = [...benignErrors, ...(benignErrorsOf[tile] ?? [])]
      expect(found(errors).filter((text) => !benign.some((pattern) => pattern.test(text)))).toEqual(
        [],
      )
    })

    test(`${tile}: no native select, date, time or colour field in its chrome`, async () => {
      expect(await measure(page, 'nativeControls')).toEqual([])
    })

    test(`${tile}: opens without a focus frame`, async () => {
      expect(await measure(page, 'focus')).toMatchObject({ ring: false })
    })

    fileButton('light')

    if (!viewer)
      test(`${tile}: quick access comes right after File`, async () => {
        test.fixme(
          tile === 'image',
          'feat/toolbar-family-svg: Image puts its menus before Quick access',
        )
        await view('light')
        expect((await measure(page, 'rows')).slice(0, 2)).toEqual(['file', 'quick-access'])
      })

    if (libraries.includes(tile))
      test(`${tile}: the library button comes right after quick access`, async () => {
        test.fixme(tile !== 'music', 'feat/toolbar-family-svg: the shared library button')
        await view('light')
        expect((await measure(page, 'rows')).slice(0, 3)).toEqual([
          'file',
          'quick-access',
          'library',
        ])
      })

    fileMenu('light')

    test(`${tile}: keyboard focus shows a ring in the kind colour`, async () => {
      await view('light')
      const trigger = root.locator('.gladoffice-file-menu-trigger')
      // reach File by keyboard: Firefox treats focus given back after a click as mouse focus.
      // From File, step to a neighbour and back: forward first (in Firefox, Tab into an
      // editor's frame lands on its document before File), else back first (a viewer whose
      // File is its last control hands Tab to the browser)
      for (const steps of [
        [tabKey(page), tabKey(page, true)],
        [tabKey(page, true), tabKey(page)],
      ]) {
        await trigger.click()
        await page.keyboard.press('Escape')
        await expect(trigger).toBeFocused()
        for (const key of steps) await page.keyboard.press(key)
        if (await trigger.evaluate((element) => element === document.activeElement)) break
      }
      await expect(trigger).toBeFocused()
      const focus = await measure(page, 'focus')
      const file = await measure(page, 'file', tile)
      expect(focus.ring).toBe(true)
      expect(focus.colours).toContain(file.kind ?? officeColours[tile]?.light)
    })

    test(`${tile}: Save As's primary button is the kind colour`, async () => {
      await view('light')
      const chooser = page.locator('#save-format-dialog')
      await root.locator('.gladoffice-file-menu-trigger').click()
      const saveAs = root.getByRole('menuitem', { name: /^Save As…/ })
      const off = await saveAs.isDisabled()
      if (off) await page.keyboard.press('Escape')
      test.skip(off, 'Save As has no format to offer here')
      // the dialog or the file, with no time limit of its own: a dialog that came after one
      // stayed open over the page the next tests share
      const saved = page.waitForEvent('download', { timeout: 0 }).then(
        () => false,
        () => false,
      )
      await saveAs.click()
      const asked = await Promise.race([
        chooser.waitFor({ state: 'visible', timeout: 0 }).then(
          () => true,
          () => false,
        ),
        saved,
      ])
      test.skip(!asked, 'Save As asks no type here')
      const primary = await measure(page, 'dialogPrimary')
      const native = await measure(page, 'nativeControls')
      await chooser.getByRole('button', { name: 'Cancel' }).click()
      await expect(chooser).toBeHidden()
      expect(native).toEqual([])
      const file = await measure(page, 'file', tile)
      expect(primary?.background).toBe(file.kind ?? officeColours[tile]?.light)
    })

    contrast('light')
    clipping('light', 1280)

    // dark, at 1280 px, then a phone's width
    fileButton('dark')
    fileMenu('dark')
    contrast('dark')
    clipping('dark', 390)
  })
}

// The click-through findings: each test opens its own page.

// docs/spec/shell.md › Menus stay in the window: a dropdown list keeps the 8 px margin at a
// phone's width; its long rows ("PowerPoint 97–2003 Presentation (.ppt)") wrap
test('a format menu stays inside the viewport at phone width', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('./#/convert')
  await page.locator('[data-convert-input]').setInputFiles([
    {
      name: 'blank.pptx',
      mimeType: '',
      buffer: readFileSync(resolve(repoRoot, 'fixtures/blank/blank.pptx')),
    },
    { name: 'matrix.docx', mimeType: '', buffer: readFileSync(resolve(samples, 'matrix.docx')) },
  ])
  await expect(page.locator('[data-convert-files] li')).toHaveCount(2)
  const inside = async (trigger: Locator) => {
    await trigger.click()
    const drop = page.locator('.menu-select-drop')
    await drop.locator('[role="option"]').first().waitFor()
    const box = await drop.evaluate((menu) => {
      const rect = menu.getBoundingClientRect()
      const rows = [...menu.querySelectorAll('[role="option"]')]
      return {
        left: rect.left,
        top: rect.top,
        right: rect.right,
        bottom: rect.bottom,
        width: window.innerWidth,
        height: window.innerHeight,
        clipped: rows
          .filter((row) => row.scrollWidth > row.clientWidth + 1)
          .map((row) => row.textContent?.trim()),
      }
    })
    await trigger.click()
    expect(box.left).toBeGreaterThanOrEqual(7.5)
    expect(box.top).toBeGreaterThanOrEqual(7.5)
    expect(box.right).toBeLessThanOrEqual(box.width - 7.5)
    expect(box.bottom).toBeLessThanOrEqual(box.height - 7.5)
    expect(box.clipped).toEqual([])
  }
  await page.locator('[data-convert-mode="per-type"]').check()
  for (const category of ['docs', 'slides'])
    await inside(page.locator(`[data-convert-target="${category}"] .menu-select > button`))
  await page.locator('[data-convert-mode="all"]').check()
  await inside(page.locator('[data-convert-all-target] .menu-select > button'))
})

// Living Photo's panel (docs/spec/living-photo.md, 4.2), with its switch on: its controls
// show a pointer, and on a phone the picture it edits stays above the sheet, where the brush
// and the horizon can reach it (the click-through of 2026-11-19 found it under the sheet).
test.describe('Living Photo panel', () => {
  test.skip(process.env.GLADOFFICE_FEATURE_LIVING !== 'on', 'Living Photo is off (FEATURE_LIVING)')
  for (const width of [1280, 390])
    test(`living photo: its controls show a pointer and the picture stays in view (${width} px)`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: 844 })
      await fallbackFileApis(page)
      await page.goto('/')
      await page.locator('.create-card.design').click()
      const root = await editor(page, 'design')
      await root.getByRole('button', { name: 'Uploads', exact: true }).first().click()
      const uploads = root.locator('[aria-label="Uploads"]')
      await uploads
        .locator('input[type="file"]')
        .setInputFiles(resolve(repoRoot, 'packages/templates/assets/img/g31243-jar.webp'))
      await uploads.locator('[role="button"][draggable="true"]').first().click()
      const picture = root
        .locator('[data-artboard-page]:not([data-page-thumb] *) [data-el-type="image"]')
        .last()
      await picture.click()
      if (width > 600) await root.locator('[data-command="image.living"]').click()
      else {
        await picture.click({ button: 'right' })
        await root.getByRole('menuitem', { name: 'Living Photo…' }).click()
      }
      const panel = root.locator('[data-living-panel]')
      await expect(panel.locator('[data-living-detect]')).toBeEnabled({ timeout: 60_000 })
      for (const control of await panel.locator('button:not([disabled]), select').all())
        await expect(control).toHaveCSS('cursor', 'pointer')
      const sheet = root.locator('.artboard-sheet')
      if (await sheet.count()) {
        await expect
          .poll(async () => {
            const box = (await root.locator('[data-living-overlay]').boundingBox())!
            return box.y + box.height <= (await sheet.boundingBox())!.y
          })
          .toBe(true)
      }
    })
})
