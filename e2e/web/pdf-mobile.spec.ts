// SPDX-License-Identifier: Apache-2.0
// Narrow geometry/mouse/keyboard acceptance drafts. Synthetic pointercancel below is
// deliberately identified; it does not prove browser-generated touch cancellation.
import { expect, test, type FrameLocator, type Page } from '@playwright/test'
import { PDFDocument } from 'pdf-lib'
import { PdfDocument } from '../../apps/pdf/src/engine/pdfium/document'
import { ANNOT, createAnnotation, readAnnotations } from '../../apps/pdf/src/engine/pdfium/annots'
import { createField, FIELD } from '../../apps/pdf/src/engine/pdfium/forms'
import { extractPageText } from '../../apps/pdf/src/engine/pdfium/text'
import { en } from '../../apps/pdf/src/locales/en'
import de from '../../apps/pdf/src/locales/de'
import ar from '../../apps/pdf/src/locales/ar'
import { dropFile, editor } from './helpers'
import { inspectPdf, setPdfZoom, zoomPercent } from './pdf-helpers'
import {
  clickReachable,
  expectChromeRegion,
  expectMobileShell,
  expectReachable,
  inspectControls,
  mobileProfiles,
  saveMobileBytes,
  startMobile,
  switchMobileLanguage,
} from './mobile-reachability-helpers'

type MobileLang = 'en' | 'de' | 'ar'
const labels = { en, de, ar }

async function openFixture(page: Page, comment = false) {
  const pdf = await PDFDocument.create()
  const image = await pdf.embedPng(
    Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
      'base64',
    ),
  )
  for (let index = 0; index < 2; index++) {
    const paper = pdf.addPage([400, 600])
    paper.drawText('Mobile find target', { x: 45, y: 540, size: 14 })
    paper.drawImage(image, { x: 45, y: 380, width: 90, height: 60 })
  }
  const native = await PdfDocument.open(await pdf.save())
  let bytes: Buffer
  try {
    createField(native, 0, {
      type: FIELD.TEXTFIELD,
      name: 'MobileName',
      rect: { left: 45, bottom: 460, right: 230, top: 484 },
    })
    if (comment)
      createAnnotation(native, 0, {
        subtype: ANNOT.TEXT,
        name: 'mobile-note',
        contents: 'Mobile comment',
        author: 'Fixture reviewer',
        rect: { left: 290, bottom: 460, right: 310, top: 480 },
      })
    bytes = Buffer.from(native.save())
  } finally {
    native.dispose()
  }
  await dropFile(page, 'Mobile PDF.pdf', bytes, 'application/pdf')
  const frame = await editor(page, 'pdf')
  await expect(frame.getByTestId('page-0').locator('canvas').first()).toBeVisible()
  return { frame, bytes }
}

/**
 * A new window size, once the editor has laid out for it: the tab strip re-splits its tabs in
 * the frame after the resize, and on a slow runner a check right after the resize still sees the
 * old split (a tab hidden in "…" while the strip has room for it).
 */
async function resize(page: Page, frame: FrameLocator, size: { width: number; height: number }) {
  await page.setViewportSize(size)
  await frame
    .locator('body')
    .evaluate(
      () =>
        new Promise<void>((done) =>
          requestAnimationFrame(() => requestAnimationFrame(() => done())),
        ),
    )
}

async function selectTab(frame: FrameLocator, id: string) {
  const control = frame.getByTestId(`tab-${id}`)
  // a narrow strip moves the tabs that do not fit into its "…" menu
  if (!(await control.isVisible())) {
    await clickReachable(frame.getByTestId('tab-more'))
    await clickReachable(frame.getByTestId(`tab-more-${id}`))
  }
  await expectReachable(control)
  if ((await control.getAttribute('aria-selected')) !== 'true') await control.click()
  await expect(control).toHaveAttribute('aria-selected', 'true')
  if (await frame.locator('#pdf-ribbon-panel').isHidden())
    await clickReachable(frame.locator('.pdf-ribbon-toggle'))
}

async function selectPanel(frame: FrameLocator, id: string) {
  const control = frame.getByTestId(`panel-${id}`)
  if ((await control.getAttribute('aria-pressed')) !== 'true') await clickReachable(control)
  await expect(control).toHaveAttribute('aria-pressed', 'true')
  await expectChromeRegion(frame.getByTestId('pdf-sidebar-content'))
}

async function inspectStageViewport(frame: FrameLocator) {
  // Paper may be wider than the stage. Only the stage viewport must fit, and be nonempty.
  const stage = frame.getByTestId('page-stage')
  await expectChromeRegion(stage, true)
  expect((await stage.boundingBox())!.width).toBeGreaterThan(0)
}

async function blankPaperRectangle(frame: FrameLocator) {
  const paper = frame.locator('canvas[data-page="0"]')
  await paper.scrollIntoViewIfNeeded()
  const points = await paper.evaluate((canvas) => {
    const stage = canvas.closest('[data-testid="page-stage"]')!
    const outer = stage.getBoundingClientRect()
    const inner = canvas.getBoundingClientRect()
    const left = Math.max(0, outer.left, inner.left) + 8
    const top = Math.max(0, outer.top, inner.top) + 8
    const right = Math.min(window.innerWidth, outer.right, inner.right) - 8
    const bottom = Math.min(window.innerHeight, outer.bottom, inner.bottom) - 8
    const dx = Math.min(28, right - left)
    const dy = Math.min(28, bottom - top)
    if (dx <= 12 || dy <= 12) throw new Error('Visible paper cannot hold the test gesture')
    // The fixture contains a real fillable field. Find exposed paper rather than
    // assuming a fixed offset still misses that overlay at every fit-width zoom.
    for (const fy of [1, 0.75, 0.5, 0.25, 0]) {
      for (const fx of [1, 0.75, 0.5, 0.25, 0]) {
        const x = left + (right - left - dx) * fx
        const y = top + (bottom - top - dy) * fy
        if (
          [0, 0.5, 1].every((sx) =>
            [0, 0.5, 1].every(
              (sy) => document.elementFromPoint(x + dx * sx, y + dy * sy) === canvas,
            ),
          )
        )
          return { x: x - inner.left, y: y - inner.top, dx, dy }
      }
    }
    throw new Error('No unobstructed paper rectangle is available for the test gesture')
  })
  return { paper, ...points }
}

async function canceledMouseRectangle(page: Page, frame: FrameLocator) {
  const stage = frame.getByTestId('page-stage')
  const { paper, x, y, dx, dy } = await blankPaperRectangle(frame)
  const inner = (await paper.boundingBox())!
  const left = inner.x + x
  const top = inner.y + y
  // Real mouse down/move gives the browser an active pointer, so production capture
  // works. Only cancellation is injected. This is NOT a real touch drag/cancel.
  await stage.evaluate((element) => {
    element.addEventListener(
      'pointerdown',
      (event) => {
        element.setAttribute('data-mobile-pointer-id', String((event as PointerEvent).pointerId))
      },
      { capture: true, once: true },
    )
  })
  await page.mouse.move(left, top)
  await page.mouse.down()
  try {
    await page.mouse.move(left + dx, top + dy, { steps: 4 })
    const preview = stage.getByTestId('stage-preview')
    await expect(preview).toHaveCount(1)
    await stage.evaluate((element) => {
      const id = element.getAttribute('data-mobile-pointer-id')
      if (id === null) throw new Error('The real mouse gesture never reached the stage')
      element.dispatchEvent(
        new PointerEvent('pointercancel', {
          bubbles: true,
          pointerId: Number(id),
          pointerType: 'mouse',
          isPrimary: true,
        }),
      )
      element.removeAttribute('data-mobile-pointer-id')
    })
    await expect(preview).toHaveCount(0)
  } finally {
    await page.mouse.up()
  }
}

for (const profile of mobileProfiles) {
  test.describe(`PDF narrow desktop input ${profile.name}`, () => {
    // reachability is checked by state (expectReachable); a click on a slow CPU may take longer
    test.use({ viewport: profile.viewport, actionTimeout: 30_000 })

    test('PDF phone tabs and command groups remain reachable before and after resize', async ({
      page,
    }, info) => {
      // every tab's controls are walked twice (before and after the resize); on a loaded
      // machine that alone takes 30 s to 100 s
      test.slow()
      await startMobile(page, profile.lang)
      const { frame, bytes } = await openFixture(page)
      const walk = async () => {
        for (const id of ['home', 'pages', 'edit', 'review', 'forms', 'protect', 'convert']) {
          await selectTab(frame, id)
          const band = frame.locator('#pdf-ribbon-panel')
          await expectChromeRegion(band, true)
          await inspectControls(band)
        }
        await expectReachable(frame.locator('.pdf-ribbon-toggle'))
        await expectMobileShell(page, frame)
      }
      await walk()
      await clickReachable(frame.locator('.gladoffice-file-menu-trigger'))
      // the first panel is the File menu; the second holds an item's submenu
      const fileMenu = frame.locator('.gladoffice-file-menu-panel').first()
      await expectChromeRegion(fileMenu)
      await inspectControls(fileMenu)
      await clickReachable(
        fileMenu.getByRole('menuitem', {
          name: labels[profile.lang]['file.cjkRegion'],
          exact: true,
        }),
      )
      const cjk = frame.getByRole('dialog')
      await expectChromeRegion(cjk)
      await inspectControls(cjk)
      await cjk.getByRole('combobox').press('Escape')
      await expect(cjk).toHaveCount(0)
      await expect(frame.locator('.gladoffice-file-menu-trigger')).toBeFocused()
      await selectTab(frame, 'edit')
      await inspectControls(frame.locator('#pdf-ribbon-panel'))
      await selectTab(frame, 'home')
      await clickReachable(frame.getByTestId('tool-hand'))
      const toggle = frame.locator('.pdf-ribbon-toggle')
      await clickReachable(toggle)
      await expect(frame.locator('#pdf-ribbon-panel')).toBeHidden()
      await clickReachable(toggle)
      await expect(frame.locator('#pdf-ribbon-panel')).toBeVisible()
      await resize(page, frame, {
        width: profile.viewport.width === 320 ? 390 : 320,
        height: 568,
      })
      await walk()
      await resize(page, frame, { width: 1280, height: 800 })
      await walk()
      await expect(page.locator('.tab.is-dirty')).toHaveCount(0)
      expect(await saveMobileBytes(page, frame, info, profile.lang, 'mobile-ribbon.pdf')).toEqual(
        bytes,
      )
    })

    test('PDF phone panels keep selection properties and close routes reachable', async ({
      page,
    }, info) => {
      await startMobile(page, profile.lang, {
        'gladoffice.pdf.viewPreferences': JSON.stringify({ sidebarWidth: 320 }),
      })
      const { frame, bytes } = await openFixture(page, true)
      for (const id of ['pages', 'bookmarks', 'attachments', 'signatures', 'comments'])
        await selectPanel(frame, id)
      await selectPanel(frame, 'pages')
      await inspectStageViewport(frame)
      await selectTab(frame, 'edit')
      const properties = frame.getByTestId('properties-panel')
      await expectChromeRegion(properties)
      await inspectStageViewport(frame)
      const run = frame.locator('[data-testid^="pdf-editor-run-"]').first()
      await run.scrollIntoViewIfNeeded()
      await run.click()
      await expect(
        properties.getByText(labels[profile.lang]['edit.properties.text'], { exact: true }),
      ).toBeVisible()
      const image = frame.locator('[data-testid^="pdf-editor-image-"]').first()
      await image.scrollIntoViewIfNeeded()
      await image.click()
      await expect(properties.getByTestId('prop-width')).toBeVisible()
      await expect(page.locator('.tab.is-dirty')).toHaveCount(0)
      await inspectControls(properties)
      await selectTab(frame, 'home')
      await clickReachable(frame.getByTestId('tool-hand'))

      // Select the existing note via its production sidebar row, without creating a new annotation.
      await selectPanel(frame, 'comments')
      await clickReachable(
        frame
          .getByTestId('comments-panel')
          .locator('[data-testid^="comment-0-"]')
          .filter({ hasText: 'Mobile comment' }),
      )
      await expectChromeRegion(properties)
      await inspectControls(frame.getByTestId('annotation-properties'))
      await selectTab(frame, 'forms')
      const field = frame.locator('[data-testid^="field-0-"]').first()
      await field.scrollIntoViewIfNeeded()
      await field.click()
      await expectChromeRegion(properties)
      await inspectControls(frame.getByTestId('field-properties'))
      const other: MobileLang = profile.lang === 'ar' ? 'de' : 'ar'
      await switchMobileLanguage(page, frame, other)
      await expectChromeRegion(properties)
      await expectReachable(frame.getByTestId('field-name'))
      await switchMobileLanguage(page, frame, profile.lang)
      await selectTab(frame, 'home')
      await clickReachable(frame.getByTestId('tool-hand'))
      // Selecting a different page is an existing visible exit/navigation route.
      await selectPanel(frame, 'pages')
      const captureNavigation = async (label: string) => {
        const state = await frame.getByTestId('page-stage').evaluate((stage) => ({
          viewport: { width: stage.clientWidth, height: stage.clientHeight },
          scroll: { top: stage.scrollTop, height: stage.scrollHeight },
          page: stage.ownerDocument.querySelector<HTMLInputElement>('[data-testid="page-input"]')
            ?.value,
          papers: [...stage.querySelectorAll<HTMLElement>('.pdf-paper')].map((paper) => ({
            page: paper.dataset.page,
            top: paper.getBoundingClientRect().top - stage.getBoundingClientRect().top,
            height: paper.clientHeight,
          })),
          thumbnails: [
            ...stage.ownerDocument.querySelectorAll<HTMLElement>('[data-testid^="thumb-"]'),
          ].map((thumb) => ({
            id: thumb.dataset.testid,
            selected: thumb.dataset.selected,
            current: thumb.getAttribute('aria-current'),
          })),
        }))
        await info.attach(label, { body: JSON.stringify(state), contentType: 'application/json' })
      }
      await captureNavigation('thumbnail-navigation-before')
      await clickReachable(frame.getByTestId('thumb-1'))
      await captureNavigation('thumbnail-navigation-after')
      await expect(frame.getByTestId('page-input')).toHaveValue('2')
      await clickReachable(frame.getByTestId('thumb-0'))
      await clickReachable(frame.getByTestId('panel-pages'))
      await expect(frame.getByTestId('pdf-sidebar-content')).toHaveCount(0)
      const blank = await blankPaperRectangle(frame)
      await blank.paper.click({ position: { x: blank.x, y: blank.y } })
      await expect(properties).toHaveCount(0)
      await inspectStageViewport(frame)

      await test.step('synthetic pointercancel after a real mouse drag, not true touch evidence', async () => {
        for (const [tab, tool] of [
          ['pages', 'link'],
          ['protect', 'sign'],
          ['protect', 'redact-area'],
        ] as const) {
          await selectTab(frame, tab)
          const control =
            tool === 'link'
              ? frame.getByTestId('layout-links')
              : frame.getByTestId(tool === 'sign' ? 'protect-sign' : 'protect-redact-area')
          await clickReachable(control)
          const count = await frame.locator(`[data-subtype="${ANNOT.REDACT}"]`).count()
          await canceledMouseRectangle(page, frame)
          await expect(frame.getByRole('dialog')).toHaveCount(0)
          await expect(frame.locator(`[data-subtype="${ANNOT.REDACT}"]`)).toHaveCount(count)
          await expect(page.locator('.tab.is-dirty')).toHaveCount(0)
        }
      })
      const saved = await saveMobileBytes(
        page,
        frame,
        info,
        profile.lang,
        'mobile-canceled-gesture.pdf',
      )
      expect(saved).toEqual(bytes)
      await inspectPdf(saved, (document) =>
        expect(
          readAnnotations(document, 0).filter((annotation) => annotation.subtype === ANNOT.REDACT),
        ).toHaveLength(0),
      )
    })

    test('PDF phone Find and status controls remain usable with long labels', async ({
      page,
    }, info) => {
      await startMobile(page, profile.lang)
      const { frame } = await openFixture(page)
      await selectTab(frame, 'edit')
      // Fit-width text can be entirely inside the run's move-frame hit zone.
      // Use the real zoom control before typing, retaining the narrow app layout.
      await expectReachable(zoomPercent(frame))
      await setPdfZoom(frame, 100)
      const run = frame.locator('[data-testid^="pdf-editor-run-"]').first()
      await run.scrollIntoViewIfNeeded()
      await run.click()
      await expect(run).toBeFocused()
      await page.keyboard.press('End')
      await page.keyboard.type(' changed')
      await page.keyboard.press('Escape')
      await expect(page.locator('.tab.is-dirty')).toHaveCount(1)
      await selectTab(frame, 'home')
      // Keep the left pane and edit properties open to check the real constrained layout.
      await clickReachable(frame.getByTestId('home-find'))
      const find = frame.getByTestId('find-bar')
      await expectChromeRegion(find)
      await expectReachable(frame.getByTestId('find-input'))
      await frame.getByTestId('find-input').fill('Mobile')
      await expect(frame.getByTestId('find-count')).toContainText('2')
      await inspectControls(find)
      await inspectStageViewport(frame)
      const checks = find.getByRole('checkbox')
      await expect(checks).toHaveCount(2)
      for (const checkbox of await checks.all()) {
        await expectReachable(checkbox)
        await checkbox.check()
      }
      // Wait for an observable search transition after the debounced option changes.
      await frame.getByTestId('find-input').fill('No matching mobile fixture text')
      await expect(frame.getByTestId('find-count')).toHaveText(labels[profile.lang]['find.none'])
      await frame.getByTestId('find-input').fill('Mobile')
      await expect(frame.getByTestId('find-count')).toContainText('2')
      const initial = (await frame.getByTestId('find-count').textContent())!
      await clickReachable(frame.getByTestId('find-next'))
      await expect(frame.getByTestId('find-count')).not.toHaveText(initial)
      await clickReachable(find.getByRole('button').first())
      await expect(frame.getByTestId('find-count')).toHaveText(initial)
      await clickReachable(find.getByRole('button').last())
      await expect(find).toHaveCount(0)
      const status = frame.getByTestId('status-bar')
      await expectChromeRegion(status)
      await inspectControls(status)
      await expectReachable(frame.getByTestId('page-input'))
      await frame.getByTestId('page-input').fill('2')
      await frame.getByTestId('page-input').press('Enter')
      await expect(frame.getByTestId('page-input')).toHaveValue('2')
      await expectReachable(zoomPercent(frame))
      await setPdfZoom(frame, 150)
      await expectMobileShell(page, frame)
      await page.setViewportSize({ width: 1280, height: 800 })
      await expectChromeRegion(status)
      const saved = await saveMobileBytes(page, frame, info, profile.lang, 'mobile-find-edit.pdf')
      await inspectPdf(saved, (document) =>
        expect(extractPageText(document, 0)).toContain('changed'),
      )
      // Signed/encrypted badge combinations and OS pickers remain a separate later fixture pass.
    })
  })
}
