// SPDX-License-Identifier: Apache-2.0
// Every editor offers the same File menu on every platform, with shortcuts
// written for that platform.
import { expect, test, type Page } from '@playwright/test'
import { writeFile } from 'node:fs/promises'
import { PDFDocument } from 'pdf-lib'
import { editor, fallbackFileApis, openFile, type Kind } from './helpers'

async function emulatePlatform(page: Page, platform: string): Promise<void> {
  await page.addInitScript((value) => {
    Object.defineProperty(navigator, 'platform', { get: () => value })
    Object.defineProperty(navigator, 'userAgentData', { get: () => undefined })
  }, platform)
}

const created: { kind: Kind; action: string }[] = [
  { kind: 'docs', action: 'New Doc' },
  { kind: 'sheets', action: 'New Sheet' },
  { kind: 'slides', action: 'New Slides' },
  { kind: 'code', action: 'New Text' },
  { kind: 'design', action: 'New Design' },
  { kind: 'music', action: 'New Score' },
]

for (const [platform, open, saveAs] of [
  ['Linux x86_64', 'Ctrl+O', 'Ctrl+Shift+S'],
  ['MacIntel', '⌘O', '⇧⌘S'],
] as const) {
  test(`every editor has a File menu on ${platform}`, async ({ page }, testInfo) => {
    await emulatePlatform(page, platform)
    await fallbackFileApis(page)
    await page.goto('/')
    const document = await PDFDocument.create()
    document.addPage([300, 300])
    const pdf = testInfo.outputPath('file-menu.pdf')
    await writeFile(pdf, await document.save())
    for (const item of [...created, { kind: 'pdf' as const, action: '' }]) {
      await page.getByRole('button', { name: 'GladOffice home' }).click()
      if (item.kind === 'pdf') await openFile(page, pdf)
      else await page.getByRole('button', { name: item.action, exact: true }).click()
      const frame = await editor(page, item.kind)
      // The trigger is a filled button in the editor's accent, never see-through.
      const trigger = frame.locator('.gladoffice-file-menu-trigger')
      const colors = await trigger.evaluate((el) => {
        const style = getComputedStyle(el)
        return [style.backgroundColor, style.color]
      })
      expect(colors[0], item.kind).not.toBe('rgba(0, 0, 0, 0)')
      expect(colors[0], item.kind).not.toBe(colors[1])
      await trigger.click()
      const menu = frame.getByRole('menu')
      await expect(menu.getByRole('menuitem', { name: /^Open…/ })).toContainText(open)
      await expect(menu.getByRole('menuitem', { name: /^Save(?! [Aa]s)/ })).toBeVisible()
      await expect(menu.getByRole('menuitem', { name: /^Save As…/ })).toContainText(saveAs)
      await page.keyboard.press('Escape')
      await expect(menu).toHaveCount(0)
    }
  })
}

test('File > Open asks for a file from inside an editor', async ({ page }) => {
  await fallbackFileApis(page)
  await page.goto('/')
  await page.getByRole('button', { name: 'New Text', exact: true }).click()
  const frame = await editor(page, 'code')
  const chooser = page.waitForEvent('filechooser')
  await frame.locator('.gladoffice-file-menu-trigger').click()
  await frame.getByRole('menuitem', { name: /^Open…/ }).click()
  expect(await chooser).toBeTruthy()
})

for (const width of [1280, 768, 390])
  for (const theme of ['light', 'dark'])
    for (const direction of ['ltr', 'rtl'])
      test(`File menus stay topmost and share metrics at ${width}px in ${theme} ${direction}`, async ({
        page,
      }) => {
        await page.setViewportSize({ width, height: 900 })
        await fallbackFileApis(page)
        await page.addInitScript(
          ({ theme }) => {
            localStorage.setItem('gladoffice-theme', theme)
          },
          { theme },
        )
        await page.goto('/')
        let baseline: unknown
        let baselineEffects: unknown
        // Website & App shares the design frame, with its own kind colour.
        for (const kind of [
          'docs',
          'sheets',
          'slides',
          'design',
          'web',
          'pdf',
          'code',
          'music',
        ] as const) {
          await page.getByRole('button', { name: 'GladOffice home' }).click()
          await page.locator(`.create-card[data-kind="${kind}"]`).click()
          const frame = await editor(page, kind === 'web' ? 'design' : kind)
          // Keep the page-editor trigger addressable after Home hides its panel.
          const trigger = (
            kind === 'code' || kind === 'music'
              ? page.locator(`.editor-page[data-editor-kind="${kind}"]`).last()
              : frame
          ).locator('.gladoffice-file-menu-trigger')
          await trigger.evaluate((el, dir) => {
            el.ownerDocument.documentElement.dir = dir
            // Docs also carries its language direction on the ribbon itself.
            for (let ancestor: Element | null = el; ancestor; ancestor = ancestor.parentElement) {
              if (ancestor.hasAttribute('dir')) ancestor.setAttribute('dir', dir)
            }
          }, direction)
          await expect(trigger).toHaveCSS('direction', direction)
          await trigger.click()
          const menu = frame.getByRole('menu', { name: 'File', exact: true })
          await expect(menu).toBeVisible()
          // Wait for the real shared open transition to finish before measuring.
          await menu.evaluate(async (el) => {
            await Promise.all(el.getAnimations().map((animation) => animation.finished))
          })
          const result = await menu.evaluate((el) => {
            const doc = el.ownerDocument
            const button = el.parentElement!.querySelector('.gladoffice-file-menu-trigger')!
            const panel = el.getBoundingClientRect()
            const anchor = button.getBoundingClientRect()
            const metrics = (element: Element, button = false) => {
              const style = getComputedStyle(element)
              const properties = [
                'fontFamily',
                'fontSize',
                'fontWeight',
                'fontStyle',
                'lineHeight',
                'letterSpacing',
                'padding',
                'margin',
                'borderWidth',
                'borderStyle',
                'borderColor',
                'borderRadius',
                'color',
                'boxSizing',
                'boxShadow',
                'transition',
                'cursor',
                'textAlign',
                'outlineWidth',
                'outlineStyle',
                'outlineColor',
                'outlineOffset',
                'filter',
                'opacity',
              ] as const
              return {
                ...Object.fromEntries(properties.map((key) => [key, style[key]])),
                width: element.getBoundingClientRect().width,
                ...(button ? { height: element.getBoundingClientRect().height } : {}),
              }
            }
            const items = [...el.querySelectorAll('[role^="menuitem"]')]
            const caret = button.querySelector('svg')!
            return {
              topmost: el.contains(
                doc.elementFromPoint(panel.x + panel.width / 2, panel.y + panel.height / 2),
              ),
              corners: [
                [panel.left + 10, panel.top + 10],
                [panel.right - 10, panel.bottom - 10],
              ].every(([x, y]) => el.contains(doc.elementFromPoint(x!, y!))),
              inViewport:
                panel.left >= 0 &&
                panel.right <= doc.defaultView!.innerWidth &&
                panel.bottom <= doc.defaultView!.innerHeight,
              gap: panel.top - anchor.bottom,
              alignment:
                getComputedStyle(button).direction === 'rtl'
                  ? panel.right - anchor.right
                  : panel.left - anchor.left,
              metrics: {
                button: metrics(button, true),
                menu: { ...metrics(el), background: getComputedStyle(el).backgroundColor },
                caret: {
                  width: caret.getBoundingClientRect().width,
                  height: caret.getBoundingClientRect().height,
                  color: getComputedStyle(caret).color,
                  path: caret.innerHTML,
                },
                item: metrics(items[0]!),
                itemHeight: items[0]!.getBoundingClientRect().height,
              },
              checked: items
                .filter((item) => item.getAttribute('role') === 'menuitemcheckbox')
                .map((item) => ({
                  height: item.getBoundingClientRect().height,
                  metrics: metrics(item),
                })),
              separators: [...el.querySelectorAll('[role="separator"]')].map((item) =>
                metrics(item),
              ),
            }
          })
          expect(result.topmost, kind).toBe(true)
          expect(result.corners, kind).toBe(true)
          expect(result.inViewport, kind).toBe(true)
          expect(result.gap, kind).toBe(4)
          expect(result.alignment, kind).toBe(0)
          if (baseline) expect(result.metrics, kind).toEqual(baseline)
          else baseline = result.metrics
          for (const item of result.checked) {
            expect(item.height, kind).toBe(result.metrics.itemHeight)
            expect(item.metrics, kind).toEqual(result.metrics.item)
          }
          for (const separator of result.separators) expect(separator.width, kind).toBe(208)
          await page.keyboard.press('End')
          await expect(menu.locator('button:not(:disabled)').last()).toBeFocused()
          await page.keyboard.press('Home')
          await expect(menu.getByRole('menuitem').first()).toBeFocused()
          await expect(menu.getByRole('menuitem').first()).toHaveCSS('box-shadow', 'none')
          await page.keyboard.press('Escape')
          await expect(menu).toHaveCount(0)
          await expect(trigger).toBeFocused()
          const effects = () =>
            trigger.evaluate(async (element) => {
              await Promise.all(element.getAnimations().map((animation) => animation.finished))
              const style = getComputedStyle(element)
              return {
                filter: style.filter,
                outline: style.outline,
                outlineOffset: style.outlineOffset,
                shadow: style.boxShadow,
                transition: style.transition,
                color: style.color,
                cursor: style.cursor,
              }
            })
          const focusEffect = await effects()
          await page.keyboard.press('ArrowUp')
          await expect(menu.locator('button:not(:disabled)').last()).toBeFocused()
          await page.keyboard.press('Tab')
          await expect(trigger).toHaveAttribute('aria-expanded', 'false')
          await expect(trigger).not.toBeFocused()
          await trigger.hover()
          const hoverEffect = await effects()
          await page.mouse.down()
          const activeEffect = await effects()
          await page.mouse.up()
          const buttonEffects = { focus: focusEffect, hover: hoverEffect, active: activeEffect }
          if (baselineEffects) expect(buttonEffects, kind).toEqual(baselineEffects)
          else baselineEffects = buttonEffects
          await expect(menu).toBeVisible()
          await page.getByRole('button', { name: 'GladOffice home' }).click()
          await expect(trigger).toHaveAttribute('aria-expanded', 'false')
          await expect(menu).toHaveCount(0)
        }
      })
