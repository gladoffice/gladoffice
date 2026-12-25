// SPDX-License-Identifier: Apache-2.0
// The findings of the UI consistency click-through (docs/spec/shell.md, docs/spec/quality.md,
// docs/testing/ui-consistency.md): what a person sees in light and dark, at desktop and phone
// width, beyond each fix's own test. Long round trips (a 16,400-column CSV, the Sheets ribbon,
// a scanned PDF), so they run in the release suites, not the push tier.
import { expect, test, type Page } from '@playwright/test'
import { createBlankDocument } from '../../apps/pdf/src/engine/pdfium/create'
import {
  createTextObject,
  generateContent,
  insertObject,
} from '../../apps/pdf/src/engine/pdfium/objects'
import { rasterizePage } from '../../apps/pdf/src/engine/pdfium/redact'
import { dropFile, editor, fallbackFileApis, type Kind } from './helpers'
import { inspectPdf } from './pdf-helpers'

test.describe('ui consistency: click-through findings', () => {
  test.beforeEach(async ({ page }) => {
    await fallbackFileApis(page)
  })

  async function start(page: Page, theme: 'light' | 'dark'): Promise<void> {
    await page.goto('./')
    await page.evaluate((t) => localStorage.setItem('gladoffice.ui.theme', t), theme)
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
    // not after editor(): the toast leaves by itself within seconds of the file opening
    const frame = page.frameLocator('iframe[data-editor-kind="sheets"]')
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
      await frame.locator('.ribbon-tabs').getByRole('tab', { name: tab, exact: true }).click()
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
    await frame.locator('.ribbon-tabs').getByRole('tab', { name: 'Review', exact: true }).click()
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
    await inspectPdf(blank, async (doc) => {
      const text = createTextObject(
        doc,
        'A scanned page.',
        { font: 'Helvetica', size: 14, color: { r: 0, g: 0, b: 0, a: 255 } },
        { x: 20, y: 100, anchor: 'left' },
      )
      insertObject(doc, 0, text)
      generateContent(doc, 0)
      await rasterizePage(doc, 0, 100)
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
