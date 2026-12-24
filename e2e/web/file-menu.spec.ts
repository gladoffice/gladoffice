// SPDX-License-Identifier: Apache-2.0
// Every editor offers the same File menu on every platform, with shortcuts
// written for that platform.
import { expect, test, type Page } from '@playwright/test'
import { writeFile } from 'node:fs/promises'
import { PDFDocument } from 'pdf-lib'
import { editor, fallbackFileApis, openFile, type Kind, homeCardName, SAVE_ITEM } from './helpers'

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
  { kind: 'svg', action: 'New SVG Vector' },
]

for (const [platform, open, saveAs] of [
  ['Linux x86_64', 'Ctrl+O', 'Ctrl+Shift+S'],
  ['MacIntel', '⌘O', '⇧⌘S'],
] as const) {
  test(`every editor has a File menu on ${platform}`, async ({ page }, testInfo) => {
    test.slow()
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
      else await page.getByRole('link', { name: homeCardName(item.action) }).click()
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
      await expect(menu.getByRole('menuitem', { name: SAVE_ITEM })).toBeVisible()
      await expect(menu.getByRole('menuitem', { name: /^Save As…/ })).toContainText(saveAs)
      await page.keyboard.press('Escape')
      await expect(menu).toHaveCount(0)
    }
  })
}

for (const width of [1280, 768, 390])
  for (const theme of ['light', 'dark'])
    for (const direction of ['ltr', 'rtl'])
      test(`File menus match Docs and stay topmost at ${width}px in ${theme} ${direction}`, async ({
        page,
      }) => {
        // eight editors open one after another: 45-65 s at 1280 px beside other workers
        test.slow()
        await page.setViewportSize({ width, height: 900 })
        await fallbackFileApis(page)
        await page.addInitScript(
          ({ theme }) => {
            localStorage.setItem('gladoffice.ui.theme', theme)
          },
          { theme },
        )
        await page.goto('/')
        let docsMetrics: unknown
        let docsEffects: unknown
        let docsSeparator: unknown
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
          'svg',
        ] as const) {
          await page.getByRole('button', { name: 'GladOffice home' }).click()
          await page.locator(`.create-card[data-kind="${kind}"]`).click()
          const frame = await editor(page, kind === 'web' ? 'design' : kind)
          // Keep the page-editor trigger addressable after Home hides its panel.
          const trigger = (
            kind === 'code' || kind === 'music' || kind === 'svg'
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
          if (kind === 'docs')
            await expect(trigger).toHaveCSS(
              'background-color',
              theme === 'light' ? 'rgb(24, 90, 189)' : 'rgb(74, 158, 255)',
            )
          await trigger.click()
          const menu = frame.getByRole('menu', { name: 'File', exact: true })
          await expect(menu).toBeVisible()
          // Docs opens immediately; measure the native popover after it is shown.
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
                'display',
                'appearance',
                'columnGap',
                'animationName',
                'animationDuration',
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
                item: metrics(items[0]!),
                itemHeight: items[0]!.getBoundingClientRect().height,
              },
              checked: items
                .filter((item) => item.getAttribute('role') === 'menuitemcheckbox')
                .map((item) => {
                  // line boxes of the label: a fallback font can be wide enough to wrap it
                  const range = doc.createRange()
                  range.selectNodeContents(item.querySelector('.gladoffice-file-menu-label')!)
                  const tops = [...range.getClientRects()].map((rect) => rect.top)
                  const lines = tops.filter((top) => top - Math.min(...tops) > 5).length ? 2 : 1
                  return {
                    height: item.getBoundingClientRect().height,
                    lines,
                    metrics: metrics(item),
                  }
                }),
              separators: [...el.querySelectorAll('[role="separator"]')].map((item) => ({
                width: item.getBoundingClientRect().width,
                height: item.getBoundingClientRect().height,
                margin: getComputedStyle(item).margin,
                background: getComputedStyle(item).backgroundColor,
              })),
            }
          })
          expect(result.topmost, kind).toBe(true)
          expect(result.corners, kind).toBe(true)
          expect(result.inViewport, kind).toBe(true)
          // sub-pixel layout (Firefox) leaves rounding noise in these lengths
          expect(result.gap, kind).toBeCloseTo(4, 2)
          expect(result.alignment, kind).toBeCloseTo(0, 2)
          if (kind === 'docs') {
            // Preserve the original Docs appearance, rather than letting the shared
            // implementation redefine the reference in every editor at once.
            await expect(trigger).toHaveText('File')
            await expect(trigger.locator('svg')).toHaveCount(0)
            // WebKit serialises family names without quotes
            expect(
              (await trigger.evaluate((el) => getComputedStyle(el).fontFamily)).replace(/"/g, ''),
            ).toBe(
              'Inter, system-ui, -apple-system, Segoe UI, Roboto, Noto Sans, Helvetica Neue, Arial, sans-serif',
            )
            await expect(trigger).toHaveCSS('line-height', 'normal')
            await expect(trigger).toHaveCSS('padding', '5px 14px')
            await expect(trigger).toHaveCSS('border-radius', '4px')
            await expect(trigger).toHaveCSS(
              'color',
              theme === 'light' ? 'rgb(255, 255, 255)' : 'rgb(30, 30, 30)',
            )
            await expect(trigger).toHaveCSS('transition-duration', '0s')
            await expect(menu).toHaveCSS('width', '230px')
            await expect(menu).toHaveCSS('border-radius', '8px')
            await expect(menu).toHaveCSS('transform', 'none')
            await expect(menu).toHaveCSS('animation-name', 'none')
            await expect(menu).toHaveCSS('transition-duration', '0s')
            await expect(menu.getByRole('menuitem').first()).toHaveCSS('column-gap', '24px')
            await expect(menu.getByRole('menuitem').first()).toHaveCSS('line-height', 'normal')
            docsMetrics = result.metrics
            docsSeparator = result.separators[0]
            expect(docsSeparator).toBeDefined()
          } else expect(result.metrics, `${kind} matches Docs`).toEqual(docsMetrics)
          for (const item of result.checked) {
            if (item.lines === 1) expect(item.height, kind).toBe(result.metrics.itemHeight)
            expect(item.metrics, kind).toEqual(result.metrics.item)
          }
          for (const separator of result.separators)
            expect(separator, `${kind} separator matches Docs`).toEqual(docsSeparator)
          await page.keyboard.press('End')
          await expect(menu.locator('button:not(:disabled), a[href]').last()).toBeFocused()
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
          // the ring is each editor's kind colour; the rest of the effect matches Docs. The
          // shorthand's order differs by engine (WebKit puts the width first): sorted parts
          const focusEffect = await effects().then((effect) => ({
            ...effect,
            outline: effect.outline
              .replace(/rgba?\([^)]*\)/, 'kind')
              .split(' ')
              .sort()
              .join(' '),
          }))
          // the suite's one focus ring: 2 px of the kind colour, offset 2 (shell.md, UI consistency)
          expect(focusEffect.outline).toBe('2px kind solid')
          expect(focusEffect.outlineOffset).toBe('2px')
          expect(focusEffect.filter).toBe('none')
          await page.keyboard.press('ArrowUp')
          await expect(menu.locator('button:not(:disabled), a[href]').last()).toBeFocused()
          await page.keyboard.press('Tab')
          await expect(trigger).toHaveAttribute('aria-expanded', 'false')
          await expect(trigger).not.toBeFocused()
          await trigger.hover()
          const hoverEffect = await effects()
          if (kind === 'docs')
            await expect(trigger).toHaveCSS(
              'background-color',
              theme === 'light' ? 'rgb(18, 74, 158)' : 'rgb(58, 142, 239)',
            )
          await page.mouse.down()
          const activeEffect = await effects()
          await page.mouse.up()
          const buttonEffects = { focus: focusEffect, hover: hoverEffect, active: activeEffect }
          if (kind === 'docs') docsEffects = buttonEffects
          else expect(buttonEffects, `${kind} effects match Docs`).toEqual(docsEffects)
          await expect(menu).toBeVisible()
          await page.getByRole('button', { name: 'GladOffice home' }).click()
          await expect(trigger).toHaveAttribute('aria-expanded', 'false')
          await expect(menu).toHaveCount(0)
        }
      })

// docs/spec/shell.md, The File row: Code & Text is the reference.
for (const [width, height] of [
  [1440, 900],
  [1280, 720],
] as const)
  for (const language of ['en', 'ar'])
    test(`File sits in the same box in every editor at ${width}x${height} in ${language}`, async ({
      page,
    }) => {
      test.slow()
      await page.setViewportSize({ width, height })
      await fallbackFileApis(page)
      await page.addInitScript(
        (value) => localStorage.setItem('gladoffice.ui.language', value),
        language,
      )
      await page.goto('/')
      const boxes: Record<string, number[]> = {}
      for (const kind of [
        'code',
        'docs',
        'sheets',
        'slides',
        'design',
        'web',
        'pdf',
        'music',
        'svg',
      ] as const) {
        // Home, not a reload: a reload reopens every earlier tab's editor at once (session
        // restore), which made the next editor's load race those under load; the brand is
        // Home in every language
        await page.locator('.brand').click()
        await page.locator(`.create-card[data-kind="${kind}"]`).click()
        const frameKind = kind === 'web' ? 'design' : kind
        const root = await editor(page, frameKind)
        let offset = { x: 0, y: 0 }
        if (kind !== 'code' && kind !== 'music' && kind !== 'svg')
          offset = await page
            .locator(`.editor-panel:not([hidden]) iframe[data-editor-kind="${frameKind}"]`)
            .evaluate((el) => {
              const box = el.getBoundingClientRect()
              return { x: box.left + el.clientLeft, y: box.top + el.clientTop }
            })
        const found = await root.locator('.gladoffice-file-menu-trigger').evaluate((el) => {
          const box = el.getBoundingClientRect()
          const row = el.closest('.gladoffice-file-row')!
          const line = box.top + box.height / 2
          const buttons = [...row.querySelectorAll('button, [role="button"]')]
            .filter((button) => button !== el)
            .map((button) => button.getBoundingClientRect())
            .filter((b) => b.width > 0 && b.top <= line && b.bottom >= line)
            .map((b) => b.height)
          const rowBox = row.getBoundingClientRect()
          return {
            box: [box.left, box.right, box.top, box.width, box.height],
            rowHeight: rowBox.height,
            // a wrapping row (Music) keeps File's line; later lines start below File
            wraps: [...row.children].some(
              (child) => child.getBoundingClientRect().top >= box.bottom,
            ),
            buttons,
          }
        })
        const [left, right, top, w, h] = found.box
        // the inline-start edge: the left in English, the right in Arabic
        const start = language === 'ar' ? width - (right + offset.x) : left + offset.x
        boxes[kind] = [start, top + offset.y, w, h]
        if (!found.wraps) expect(found.rowHeight, `${kind} row`).toBeCloseTo(40, 0)
        expect(found.buttons.length, `${kind} buttons`).toBeGreaterThan(0)
        for (const button of found.buttons) expect(button, `${kind} button`).toBeCloseTo(28, 0)
      }
      for (const [kind, box] of Object.entries(boxes))
        box.forEach((value, index) =>
          expect(
            Math.abs(value - boxes.code![index]!),
            `${kind} [${index}] ${box} vs ${boxes.code}`,
          ).toBeLessThanOrEqual(0.5),
        )
    })

for (const theme of ['light', 'dark'])
  for (const language of ['en', 'ar'])
    test(`Sheets and PDF ribbon tabs look like Docs' in ${theme} ${language}`, async ({ page }) => {
      test.slow()
      // docs/spec/shell.md, Ribbon tabs: Docs is the reference; only the accent differs
      await page.setViewportSize({ width: 1280, height: 800 })
      await page.addInitScript(
        ([t, l]) => {
          localStorage.setItem('gladoffice.ui.theme', t!)
          localStorage.setItem('gladoffice.ui.language', l!)
        },
        [theme, language],
      )
      const looks: Record<string, Record<string, string>[]> = {}
      for (const kind of ['docs', 'sheets', 'pdf'] as const) {
        await page.goto('/')
        await page.locator(`.create-card[data-kind="${kind}"]`).click()
        const root = await editor(page, kind)
        await expect(root.locator('.gladoffice-ribbon-tab.active')).toHaveCount(1)
        looks[kind] = await root.locator('.gladoffice-ribbon-tab').evaluateAll((elements) => {
          const active = elements.find((el) => el.classList.contains('active'))!
          const idle = elements.find((el) => !el.classList.contains('active'))!
          // a background as painted: the first non-transparent one up the tree
          const painted = (el: Element | null): string => {
            for (; el; el = el.parentElement) {
              const color = getComputedStyle(el).backgroundColor
              if (color !== 'rgba(0, 0, 0, 0)') return color
            }
            return 'none'
          }
          return [active, idle].map((el) => {
            const style = getComputedStyle(el)
            const line = getComputedStyle(el, '::after')
            const probe = document.createElement('span')
            probe.style.color = 'var(--accent)'
            el.append(probe)
            const accent = getComputedStyle(probe).color
            probe.remove()
            const row = el.closest('.gladoffice-file-row')!
            return {
              fontSize: style.fontSize,
              fontWeight: style.fontWeight,
              fontFamily: style.fontFamily,
              fontSynthesis: style.fontSynthesis,
              smoothing: style.getPropertyValue('-webkit-font-smoothing'),
              padding: style.padding,
              height: style.height,
              // the accent is each editor's own; compare whether the label uses it
              color: style.color === accent ? 'accent' : style.color,
              background: style.backgroundColor,
              border: `${style.borderTopWidth} ${style.borderBottomWidth} ${style.borderBottomStyle}`,
              radius: style.borderRadius,
              cursor: style.cursor,
              underline:
                line.content === 'none'
                  ? 'none'
                  : `${line.height} ${line.bottom} ${line.backgroundColor === accent ? 'accent' : line.backgroundColor}`,
              // the File row and the panel below it share one background
              joins: String(painted(row) === painted(row.nextElementSibling)),
            }
          })
        })
      }
      expect(looks.sheets, 'sheets').toEqual(looks.docs)
      expect(looks.pdf, 'pdf').toEqual(looks.docs)
      expect(looks.docs![0]!.color).toBe('accent')
      expect(looks.docs![0]!.underline).toMatch(/accent$/)
      expect(looks.docs![1]!.underline).toBe('none')
      expect(looks.docs![0]!.joins).toBe('true')
    })

// The shell sends each frame its own tab's File menu offer, from that tab's panel (docs/spec/
// shell.md, New and Open with): opening another tab sends the first frame nothing more, as an
// App-wide resend to every frame would.
test('opening a second editor sends the first one no second File menu offer', async ({ page }) => {
  test.slow()
  await page.addInitScript(() => {
    if (window !== window.top) return
    const offers = new Map<MessagePort, number>()
    ;(window as { fileMenuOffers?: () => number[] }).fileMenuOffers = () => [...offers.values()]
    const post = MessagePort.prototype.postMessage
    MessagePort.prototype.postMessage = function (this: MessagePort, ...args: unknown[]) {
      if ((args[0] as { type?: string } | null)?.type === 'file-menu')
        offers.set(this, (offers.get(this) ?? 0) + 1)
      return (post as (...a: unknown[]) => void).apply(this, args)
    }
  })
  const offers = () =>
    page.evaluate(() => (window as { fileMenuOffers?: () => number[] }).fileMenuOffers!())
  await page.goto('/')
  await page.locator('.create-card[data-kind="docs"]').click()
  await editor(page, 'docs')
  await expect.poll(offers).toEqual([1])
  await page.locator('.brand').click()
  await page.locator('.create-card[data-kind="sheets"]').click()
  await editor(page, 'sheets')
  await expect.poll(offers).toEqual([1, 1])
})
