// SPDX-License-Identifier: Apache-2.0
// Automated UI consistency (docs/testing/ui-consistency.md): every editor and viewer in the
// registry, opened once and measured in light and dark at 1280 px, then at 390 px. The test
// names are the acceptance list there. Last, the findings of the UI consistency
// click-through (docs/spec/shell.md, docs/spec/quality.md): what a person sees in light and
// dark, at desktop and phone width, beyond each fix's own test.
import { resolve } from 'node:path'
import { expect, test, type Page } from '@playwright/test'
import { createBlankDocument } from '../../apps/pdf/src/engine/pdfium/create'
import {
  createTextObject,
  generateContent,
  insertObject,
} from '../../apps/pdf/src/engine/pdfium/objects'
import { rasterizePage } from '../../apps/pdf/src/engine/pdfium/redact'
import {
  homeCardRegistry,
  kindRegistry,
  type HomeCardEntry,
} from '../../apps/web/src/shell-registry'
import {
  dropFile,
  editor,
  fallbackFileApis,
  feature3d,
  featureSvg,
  featureVideo,
  repoRoot,
  type EditorRoot,
  type Kind,
} from './helpers'
import { inspectPdf } from './pdf-helpers'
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
]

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
    let shown = ''
    /** the colour scheme and width to measure at; the tests run in an order that switches rarely */
    async function view(colorScheme: 'light' | 'dark', width = 1280) {
      // the pointer rests on the shell's corner, so no hover of an earlier test lingers
      await page.mouse.move(1, 1)
      if (shown === `${colorScheme} ${width}`) return
      shown = `${colorScheme} ${width}`
      await page.setViewportSize({ width, height: 720 })
      await page.emulateMedia({ colorScheme })
      // a frame for the theme and the layout to reach every editor frame
      await page.evaluate(
        () => new Promise((done) => requestAnimationFrame(() => setTimeout(done))),
      )
    }
    test.beforeAll(async ({ browser }, testInfo) => {
      page = await browser.newPage({ baseURL: testInfo.project.use.baseURL })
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
      expect(errors.filter((text) => !benignErrors.some((benign) => benign.test(text)))).toEqual([])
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
      await trigger.click()
      await page.keyboard.press('Escape')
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
      const download = page.waitForEvent('download', { timeout: 5_000 }).catch(() => null)
      await saveAs.click()
      const asked = await Promise.race([
        chooser.waitFor({ state: 'visible', timeout: 5_000 }).then(
          () => true,
          () => false,
        ),
        download.then(() => false),
      ])
      test.skip(!asked, 'Save As asks no type here')
      const primary = await measure(page, 'dialogPrimary')
      await chooser.getByRole('button', { name: 'Cancel' }).click()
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
test.describe('ui consistency: click-through findings', () => {
  test.beforeEach(async ({ page }) => {
    await fallbackFileApis(page)
  })

  async function start(page: Page, theme: 'light' | 'dark'): Promise<void> {
    await page.goto('./')
    await page.evaluate((t) => localStorage.setItem('gladoffice-theme', t), theme)
    await page.reload()
    await expect(page.locator('.create-card').first()).toBeVisible()
  }

  for (const theme of ['light', 'dark'] as const) {
    for (const kind of ['audio', 'docs', 'sheets'] as const satisfies readonly Kind[]) {
      test(`the ${kind} File row's line is the border token or none in ${theme}`, async ({
        page,
      }) => {
        // packages/ui file-menu.css: never currentColor, which is near-black in light
        await start(page, theme)
        await page.locator(`.create-card.${kind}`).click()
        const root = await editor(page, kind)
        const row = root.locator('.gladoffice-file-row').first()
        await expect(row).toBeVisible()
        const look = await row.evaluate((el) => {
          const probe = document.createElement('span')
          probe.style.color = 'var(--border)'
          el.append(probe)
          const border = getComputedStyle(probe).color
          probe.remove()
          return { line: getComputedStyle(el).borderBottomColor, border }
        })
        expect([look.border, 'rgba(0, 0, 0, 0)']).toContain(look.line)
      })
    }

    test(`the failure panel of a corrupt eml, ics and obj links in the accent colour in ${theme}`, async ({
      page,
    }) => {
      // viewers.md, The viewer frame; quality.md, Bug reports: the shared panel, not #0000ee
      const noise = Buffer.from([
        0x26, 0xe4, 0x5a, 0x57, 0x9c, 0xd8, 0x0a, 0xaf, 0xa1, 0xdb, 0xe8, 0x8d, 0x81, 0xcc, 0x96,
        0x7d, 0xcb, 0x13, 0xf0, 0xd1, 0x31, 0x5d, 0x61, 0x6c, 0xff, 0x45, 0xdc, 0x47, 0x3a, 0x4a,
      ])
      await start(page, theme)
      for (const name of ['junk.eml', 'junk.ics', 'junk.obj']) {
        await dropFile(page, name, noise, '')
        const panel = page.locator('.editor-panel:not([hidden]) .editor-error', { hasText: name })
        await expect(panel, name).toBeVisible({ timeout: 30_000 })
        const links = panel.locator('.error-report a')
        await expect(links, name).toHaveCount(2)
        const colours = await links.evaluateAll((all) => {
          const probe = document.createElement('span')
          probe.style.color = 'var(--accent)'
          all[0]!.parentElement!.append(probe)
          const accent = getComputedStyle(probe).color
          probe.remove()
          return { accent, links: all.map((a) => getComputedStyle(a).color) }
        })
        expect(colours.links, name).toEqual([colours.accent, colours.accent])
        expect(colours.accent, name).not.toBe('rgb(0, 0, 238)')
      }
    })
  }

  test('a long editor toast wraps inside a phone-wide window', async ({ page }) => {
    // docs/spec/shell.md, Notices › Editor toasts wrap: a CSV wider than a sheet says so
    test.setTimeout(120_000)
    await page.setViewportSize({ width: 390, height: 844 })
    await page.goto('./')
    await dropFile(page, 'wide.csv', Buffer.from(`${'1,'.repeat(16_400)}1\n`), 'text/csv')
    const frame = await editor(page, 'sheets')
    const toast = frame.locator('.app-toast.error')
    await expect(toast).toContainText('Only part of this file was opened', { timeout: 60_000 })
    const box = await toast.evaluate((el) => {
      const r = el.getBoundingClientRect()
      return {
        left: r.left,
        right: r.right,
        height: r.height,
        width: innerWidth,
        clipped: el.scrollWidth > el.clientWidth,
      }
    })
    expect(box.left).toBeGreaterThanOrEqual(15)
    expect(box.right).toBeLessThanOrEqual(box.width - 15)
    expect(box.clipped).toBe(false)
    // more than one line
    expect(box.height).toBeGreaterThan(40)
  })

  test('the active tab stays in view at phone width', async ({ page }) => {
    // docs/spec/shell.md, Tabs › The active tab stays in view
    await page.setViewportSize({ width: 390, height: 844 })
    await page.goto('./')
    const inView = () =>
      page.locator('.tab[aria-selected="true"]').evaluate((tab) => {
        const box = tab.getBoundingClientRect()
        const area = tab.parentElement!.getBoundingClientRect()
        return box.left >= area.left - 1 && box.right <= area.right + 1
      })
    for (let i = 1; i <= 6; i++) {
      await dropFile(page, `phone tab ${i}.txt`, Buffer.from(`tab ${i}`), 'text/plain')
      await expect(page.locator('.tab[aria-selected="true"]')).toContainText(`phone tab ${i}`)
      await expect.poll(inView).toBe(true)
    }
    expect(await page.locator('.tab-strip').evaluate((el) => el.scrollWidth > el.clientWidth)).toBe(
      true,
    )
  })

  test('Sheets names neither Univer nor "Manager named" in Name Manager and Advanced options', async ({
    page,
  }) => {
    // docs/spec/editors/spreadsheet.md: the grid's own UI is GladOffice's
    await page.setViewportSize({ width: 390, height: 844 })
    await page.goto('./')
    await dropFile(page, 'names.csv', Buffer.from('a,b\n1,2\n'), 'text/csv')
    const frame = await editor(page, 'sheets')
    await expect(frame.locator('#univer-container canvas').first()).toBeVisible()
    const ribbon = async (tab: string, group: string, name: RegExp) => {
      await frame.locator('.ribbon-tabs').getByRole('button', { name: tab, exact: true }).click()
      const section = frame.locator(`.ribbon-group[aria-label="${group}"]`)
      const folded = section.locator('.ribbon-group-fold')
      if ((await folded.count()) && (await folded.isVisible())) await folded.click()
      await section
        .getByRole('button', { name })
        .and(frame.locator('button:not(.ribbon-group-fold)'))
        .first()
        .click()
    }
    // the Review tab has no folded AI group either without a provider
    await frame.locator('.ribbon-tabs').getByRole('button', { name: 'Review', exact: true }).click()
    await expect(frame.locator('.ribbon-group-fold', { hasText: 'AI' })).toHaveCount(0)
    await ribbon('Data', 'Data Tools', /^Data Validation/)
    const sidebar = frame.locator('[data-u-comp="sidebar"][aria-expanded="true"]')
    await sidebar.getByRole('button', { name: /Add/i }).first().click()
    await expect(sidebar.getByText('Advanced options', { exact: true })).toBeVisible()
    await sidebar.getByRole('button', { name: /Close/i }).first().click()
    await ribbon('Formulas', 'Defined Names', /^Name Manager/)
    await expect(frame.getByText('Name Manager', { exact: true }).first()).toBeVisible()
    const text = await frame.locator('body').innerText()
    expect(text).not.toMatch(/\bUniver\b|Manager named|Advance options/)
  })

  test('the scanned PDF bar wraps Recognize text below its message at phone width', async ({
    page,
  }) => {
    // docs/spec/editors/pdf.md, Scanned PDFs: at phone width with the Pages panel open the
    // button covered the message, which broke a word per line
    test.setTimeout(90_000)
    let scanned = Buffer.alloc(0)
    const blank = await createBlankDocument(1, { width: 360, height: 160 })
    await inspectPdf(blank, (doc) => {
      const text = createTextObject(
        doc,
        'A scanned page.',
        { font: 'Helvetica', size: 14, color: { r: 0, g: 0, b: 0, a: 255 } },
        { x: 20, y: 100, anchor: 'left' },
      )
      insertObject(doc, 0, text)
      generateContent(doc, 0)
      rasterizePage(doc, 0, 100)
      scanned = Buffer.from(doc.save())
    })
    await page.setViewportSize({ width: 390, height: 844 })
    await page.goto('./')
    await dropFile(page, 'scanned.pdf', scanned, 'application/pdf')
    const frame = await editor(page, 'pdf')
    await expect(frame.getByTestId('page-0').locator('canvas').first()).toBeVisible()
    if (!(await frame.getByTestId('thumb-0').isVisible())) {
      await frame
        .getByRole('button', { name: /^Pages/ })
        .first()
        .click()
    }
    await expect(frame.getByTestId('thumb-0')).toBeVisible()
    const bar = frame.getByTestId('scanned-bar')
    await expect(bar).toBeVisible()
    const look = await bar.evaluate((el) => {
      const message = el.querySelector('.message')!.getBoundingClientRect()
      const button = el.querySelector('.scanned-bar-ocr')!.getBoundingClientRect()
      const lineHeight =
        parseFloat(getComputedStyle(el.querySelector('.message')!).lineHeight) || 16
      const overlap =
        message.left < button.right &&
        button.left < message.right &&
        message.top < button.bottom &&
        button.top < message.bottom
      return { overlap, lines: Math.round(message.height / lineHeight) }
    })
    expect(look.overlap).toBe(false)
    // "This PDF looks scanned, so its text can't be searched or copied yet." in a few lines
    expect(look.lines).toBeLessThanOrEqual(5)
  })
})
