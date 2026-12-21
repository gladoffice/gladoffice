// SPDX-License-Identifier: Apache-2.0
import { expect, test, type FrameLocator, type Locator, type Page } from '@playwright/test'
import type { Editor } from '@tiptap/core'
import { LANGS, htmlDir, htmlLang, type Lang } from '../../packages/i18n/src/index'
import { nativeLanguageNames } from '../../apps/web/src/language'
import { loadDocsStrings, translate } from '../../packages/docs-core/src/i18n/locale'
import { buildDocx } from '../../packages/docx-engine/tests/helpers/build-docx'
import { dropFile, editor, fallbackFileApis } from './helpers'
import { openLanguageList } from './bar-menu-helpers'
import { tabKey } from './helpers/keyboard'

// These cases target the final Svelte ribbon's semantic contract. The parent runs
// them against its central preview after integrating that root; source checks do
// not constitute a browser pass.
const viewports = [
  { name: 'desktop', width: 1280, height: 800 },
  { name: 'phone', width: 390, height: 844 },
] as const
const tabs = ['home', 'insert', 'draw', 'design', 'layout', 'references', 'review', 'view'] as const
const actionTimeout = 5_000
const check = expect.configure({ timeout: actionTimeout })
type DocsWindow = Window & { __gladofficeDocs?: { editor: Editor } }

async function openDocs(page: Page, lang: Lang) {
  await fallbackFileApis(page)
  await page.addInitScript((language) => {
    localStorage.setItem('gladoffice.ui.language', language)
    localStorage.setItem('gladoffice.docs.ribbonCollapsed', 'full')
  }, lang)
  await page.goto('/')
  const bytes = await buildDocx({
    bodyXml: '<w:p><w:r><w:t>Responsive document content</w:t></w:r></w:p>',
  })
  await dropFile(
    page,
    'Responsive.docx',
    Buffer.from(bytes),
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  )
  const frame = await editor(page, 'docs')
  const content = frame.locator('.editor-scroll .tiptap').first()
  const ribbon = frame.locator('.docs-ribbon')
  await check(content).toHaveText('Responsive document content')
  await check(ribbon).toBeVisible()
  await check
    .poll(() =>
      content.evaluate(
        (element) => !!(element.ownerDocument.defaultView as DocsWindow).__gladofficeDocs?.editor,
      ),
    )
    .toBe(true)
  await check(frame.locator('html')).toHaveAttribute('lang', htmlLang(lang))
  await check(frame.locator('html')).toHaveAttribute('dir', htmlDir(lang))
  await content.evaluate((element) => element.ownerDocument.fonts.ready.then(() => undefined))
  return { frame, content, ribbon }
}

async function selectTab(ribbon: Locator, id: string) {
  const tab = ribbon.locator(`[data-ribbon-tab="${id}"]`)
  await check(tab).toBeVisible()
  if ((await tab.getAttribute('aria-selected')) !== 'true') await tab.click()
  await check(tab).toHaveAttribute('aria-selected', 'true')
  await withinViewport(tab)
}

async function withinViewport(locator: Locator) {
  await check(locator).toBeVisible()
  await check
    .poll(() =>
      locator.evaluate((element) => {
        const box = element.getBoundingClientRect()
        const view = element.ownerDocument.defaultView!
        const issues: string[] = []
        if (box.width <= 0 || box.height <= 0) issues.push('empty bounds')
        if (box.left < -1 || box.right > view.innerWidth + 1)
          issues.push(`horizontal bounds ${box.left}..${box.right} exceed ${view.innerWidth}`)
        if (box.top < -1 || box.bottom > view.innerHeight + 1)
          issues.push(`vertical bounds ${box.top}..${box.bottom} exceed ${view.innerHeight}`)
        return issues
      }),
    )
    .toEqual([])
}

async function layoutFits(page: Page, ribbon: Locator) {
  await check
    .poll(() => page.evaluate(() => document.scrollingElement!.scrollWidth - window.innerWidth))
    .toBeLessThanOrEqual(1)
  await check
    .poll(() =>
      ribbon.evaluate((element) => {
        const document = element.ownerDocument,
          view = document.defaultView!
        const issues: string[] = []
        if (document.scrollingElement!.scrollWidth > view.innerWidth + 1)
          issues.push('editor viewport scrolls horizontally')
        // Tabs may scroll inside their explicit tab strip. The command band itself
        // must fit: an overflow:hidden ancestor alone cannot make a clipped command pass.
        for (const region of [element, element.querySelector('.ribbon-body')]) {
          if (!region) {
            issues.push('missing ribbon body')
            continue
          }
          const box = region.getBoundingClientRect()
          if (region.scrollWidth > region.clientWidth + 1)
            issues.push(`${region.className} scrolls horizontally`)
          if (box.left < -1 || box.right > view.innerWidth + 1)
            issues.push(`${region.className} exceeds viewport width`)
          if (box.bottom > view.innerHeight + 1)
            issues.push(`${region.className} extends below viewport`)
        }
        const regularTabs = [...element.querySelectorAll<HTMLElement>('[data-ribbon-tab]')].filter(
          (tab) => tab.getClientRects().length > 0,
        )
        const rtl = document.documentElement.dir === 'rtl'
        for (let index = 1; index < regularTabs.length; index++) {
          const previous = regularTabs[index - 1].getBoundingClientRect()
          const current = regularTabs[index].getBoundingClientRect()
          if (
            Math.abs(previous.top - current.top) < 1 &&
            (rtl ? previous.left <= current.left : previous.left >= current.left)
          )
            issues.push(`tab order does not follow ${rtl ? 'RTL' : 'LTR'} chrome`)
        }
        for (const control of element.querySelectorAll<HTMLElement>(
          '.ribbon-body button, .ribbon-body input, .ribbon-body select',
        )) {
          if (!control.getClientRects().length || getComputedStyle(control).visibility === 'hidden')
            continue
          const box = control.getBoundingClientRect()
          if (box.width > 0 && (box.left < -1 || box.right > view.innerWidth + 1))
            issues.push(
              `visible command exceeds viewport: ${control.getAttribute('aria-label') ?? control.textContent?.trim()}`,
            )
          if (box.width > 0 && box.height > 0 && !control.matches(':disabled')) {
            const hit = document.elementFromPoint(
              box.left + box.width / 2,
              box.top + box.height / 2,
            )
            if (!hit || !control.contains(hit))
              issues.push(
                `visible command is clipped or covered: ${control.getAttribute('aria-label') ?? control.textContent?.trim()}`,
              )
          }
        }
        return issues
      }),
    )
    .toEqual([])
}

async function walkFold(page: Page, frame: FrameLocator, launcher: Locator) {
  await withinViewport(launcher)
  await check(launcher).toHaveAccessibleName(/\S/)
  await check(launcher).toHaveAttribute('aria-expanded', 'false')
  const id = await launcher.getAttribute('aria-controls')
  check(id, 'fold launcher identifies the preserved command group').toBeTruthy()
  const group = frame.locator(`[id=${JSON.stringify(id)}]`)
  await check(group).toHaveAttribute(
    'data-ribbon-group',
    (await launcher.getAttribute('data-ribbon-fold'))!,
  )
  await check(group).toHaveClass(/docs-ribbon-group-folded/)
  await launcher.press('Enter')
  await check(launcher).toHaveAttribute('aria-expanded', 'true')
  await check(group).toHaveClass(/docs-ribbon-group-open/)
  await withinViewport(group)
  const count = await group.evaluate(
    (element) =>
      [
        ...element.querySelectorAll<HTMLElement>(
          'button, input, select, textarea, a[href], [tabindex]',
        ),
      ].filter(
        (control) =>
          !control.matches(':disabled, [aria-disabled="true"], [data-ribbon-fold]') &&
          control.tabIndex >= 0 &&
          control.getClientRects().length > 0 &&
          getComputedStyle(control).visibility !== 'hidden',
      ).length,
  )
  const visited = new Set<number>()
  for (let index = 0; index < count; index++) {
    // one round trip per command: the focused command's place and its index in the group
    let focusedIndex = -1
    await check
      .poll(async () => {
        const seen = await group.evaluate((element) => {
          const document = element.ownerDocument,
            active = document.activeElement
          const at = [
            ...element.querySelectorAll('button, input, select, textarea, a[href], [tabindex]'),
          ].indexOf(active!)
          if (!(active instanceof HTMLElement) || !element.contains(active))
            return { at, issues: ['focus left the open group'] }
          const box = active.getBoundingClientRect(),
            view = document.defaultView!
          const issues: string[] = []
          if (
            box.width <= 0 ||
            box.height <= 0 ||
            box.left < -1 ||
            box.right > view.innerWidth + 1 ||
            box.top < -1 ||
            box.bottom > view.innerHeight + 1
          )
            issues.push('focused command is outside the viewport')
          const hit = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2)
          if (!hit || !active.contains(hit)) issues.push('focused command is clipped or covered')
          return { at, issues }
        })
        focusedIndex = seen.at
        return seen.issues
      })
      .toEqual([])
    check(focusedIndex).toBeGreaterThanOrEqual(0)
    check(visited.has(focusedIndex), 'Tab must reach another command rather than cycle early').toBe(
      false,
    )
    visited.add(focusedIndex)
    if (index + 1 < count) await page.keyboard.press(tabKey(page))
  }
  await page.keyboard.press('Escape')
  await check(launcher).toHaveAttribute('aria-expanded', 'false')
  await check(launcher).toBeFocused()
  await check(group).not.toHaveClass(/docs-ribbon-group-open/)
}

async function reveal(frame: FrameLocator, command: Locator) {
  const folded = await command.evaluate((element) => {
    const group = element.closest('.docs-ribbon-group-folded')
    return group && !group.classList.contains('docs-ribbon-group-open') ? group.id : null
  })
  if (folded) {
    const launcher = frame.locator(`[data-ribbon-fold][aria-controls=${JSON.stringify(folded)}]`)
    await launcher.press('Enter')
    await check(launcher).toHaveAttribute('aria-expanded', 'true')
  }
  await withinViewport(command)
}

async function observedDocument(content: Locator) {
  return content.evaluate((element) => {
    const editor = (element.ownerDocument.defaultView as DocsWindow).__gladofficeDocs?.editor
    if (!editor) throw new Error('Docs automation editor is unavailable')
    return {
      document: editor.getJSON(),
      selection: editor.state.selection.toJSON(),
      text: element.textContent,
    }
  })
}

async function chooseLanguage(page: Page, frame: FrameLocator, lang: Lang) {
  // the bar's language menu, or on a narrow bar the Menu's Language submenu
  const list = await openLanguageList(page)
  await list.getByRole('menuitemradio', { name: nativeLanguageNames[lang], exact: true }).click()
  await check(page.locator('html')).toHaveAttribute('lang', htmlLang(lang))
  await check(page.locator('html')).toHaveAttribute('dir', htmlDir(lang))
  await check(frame.locator('html')).toHaveAttribute('lang', htmlLang(lang))
  await check(frame.locator('html')).toHaveAttribute('dir', htmlDir(lang))
  await frame
    .locator('html')
    .evaluate((element) => element.ownerDocument.fonts.ready.then(() => undefined))
}

// other languages' Docs dictionaries load on demand; read them before translating labels
test.beforeAll(async () => {
  await Promise.all(LANGS.map((lang) => loadDocsStrings(lang)))
})

for (const viewport of viewports) {
  test.describe(`Docs ${viewport.name} responsive ribbon`, () => {
    // Every case owns its browser context and document. Locale geometry checks
    // can share workers without serializing the complete language matrix.
    test.describe.configure({ timeout: 55_000, mode: 'parallel' })
    test.use({ viewport: { width: viewport.width, height: viewport.height }, actionTimeout })
    for (const lang of LANGS) {
      test(`Docs ribbon fits every tab and reaches folded groups in ${lang}`, async ({
        page,
        browserName,
      }) => {
        // The phone walk opens every folded group of eight tabs and checks each command:
        // 21-46 s per language with one worker, up to 66 s when workers share the machine.
        test.slow(viewport.name === 'phone', 'phone ribbon walks every folded group')
        // Firefox's frame round trips are slower: cs and ms, whose long words fold more groups,
        // ran out of the tripled 165 s alone with every layout check passing (2026-11-16).
        if (viewport.name === 'phone' && browserName === 'firefox') test.setTimeout(240_000)
        const { frame, ribbon } = await openDocs(page, lang)
        for (const tab of tabs) {
          await test.step(`${tab} layout and folded controls`, async () => {
            await selectTab(ribbon, tab)
            await layoutFits(page, ribbon)
            const folds = ribbon.locator('[data-ribbon-fold]:visible')
            if (viewport.name === 'phone' && tab === 'home') await check(folds).not.toHaveCount(0)
            for (const fold of await folds.all()) await walkFold(page, frame, fold)
            await layoutFits(page, ribbon)
          })
        }
      })

      test(`Docs live language preserves content selection and bounded popup controls in ${lang}`, async ({
        page,
        browserName,
      }) => {
        // WebKit (WPE on Linux) opens the document in 15-25 s and walks the rest in 25-35 s:
        // every step passes, the whole ran 60 s against the 55 s cap alone (2026-11-22)
        test.slow(browserName === 'webkit', 'WebKit opens and relabels Docs slowly')
        const initial = lang === 'en' ? 'fr' : 'en'
        const { frame, content, ribbon } = await openDocs(page, initial)
        await content.click()
        await page.keyboard.press('ControlOrMeta+a')
        await page.keyboard.press('ArrowRight')
        await page.keyboard.type(' with unsaved edits')
        await page.keyboard.press('ControlOrMeta+a')
        await check(page.locator('.tab.is-dirty[aria-selected="true"]')).toHaveCount(1)
        const before = await observedDocument(content)
        const editorIdentity = await content.evaluateHandle(
          (element) => (element.ownerDocument.defaultView as DocsWindow).__gladofficeDocs!.editor,
        )
        const contentIdentity = await content.elementHandle()
        const spacing = ribbon.locator('[data-paragraph-menu="spacing"]')
        const spacingIdentity = await spacing.elementHandle()
        check(contentIdentity).not.toBeNull()
        check(spacingIdentity).not.toBeNull()
        await chooseLanguage(page, frame, lang)
        await layoutFits(page, ribbon)
        await check(ribbon.locator('[data-ribbon-tab="home"]')).toHaveAttribute(
          'aria-selected',
          'true',
        )
        await check(spacing).toHaveAttribute('aria-label', translate(lang, 'ribbonLineSpacing'))
        check(
          await content.evaluate((element, original) => element === original, contentIdentity),
        ).toBe(true)
        check(
          await spacing.evaluate((element, original) => element === original, spacingIdentity),
        ).toBe(true)
        check(
          await content.evaluate(
            (element, original) =>
              (element.ownerDocument.defaultView as DocsWindow).__gladofficeDocs!.editor ===
              original,
            editorIdentity,
          ),
        ).toBe(true)
        check(await observedDocument(content)).toEqual(before)
        await check(page.locator('.tab.is-dirty[aria-selected="true"]')).toHaveCount(1)

        await reveal(frame, spacing)
        await spacing.press('ArrowDown')
        const menu = frame.locator('[data-paragraph-group] .spacing-menu')
        await withinViewport(menu)
        await check(menu.getByRole('button', { name: '1.0', exact: true })).toBeFocused()
        await menu
          .getByRole('button', { name: translate(lang, 'ribbonLineSpacingOptions'), exact: true })
          .click()
        const dialog = frame.getByRole('dialog', {
          name: translate(lang, 'appParagraph'),
          exact: true,
        })
        await withinViewport(dialog)
        await check(dialog).toHaveAttribute('aria-modal', 'true')
        await page.keyboard.press('Escape')
        await check(dialog).toHaveCount(0)

        const shading = ribbon.locator('[data-paragraph-menu="shading"]')
        await reveal(frame, shading)
        await shading.click()
        await withinViewport(frame.locator('[data-paragraph-group] .gcp-palette'))
        await shading.press('Escape')
        await check(frame.locator('[data-paragraph-group] .gcp-palette')).toHaveCount(0)
        check(await observedDocument(content)).toEqual(before)
        await check(page.locator('.tab.is-dirty[aria-selected="true"]')).toHaveCount(1)
        await editorIdentity.dispose()
        await contentIdentity!.dispose()
        await spacingIdentity!.dispose()
      })
    }
  })
}

for (const lang of ['en', 'de', 'ar'] as const) {
  test(`Docs ribbon compacts folds and restores the original controls as width changes in ${lang}`, async ({
    page,
  }) => {
    test.setTimeout(55_000)
    page.setDefaultTimeout(actionTimeout)
    await page.setViewportSize({ width: 1600, height: 900 })
    const { frame, content, ribbon } = await openDocs(page, lang)
    await content.click()
    await page.keyboard.press('ControlOrMeta+a')
    const before = await observedDocument(content)
    const spacing = ribbon.locator('[data-paragraph-menu="spacing"]')
    const original = await spacing.elementHandle()
    check(original).not.toBeNull()
    await check(ribbon).toHaveAttribute('data-density', 'full')
    await check(ribbon).toHaveAttribute('data-auto-compact', 'false')
    await check(ribbon.locator('[data-ribbon-fold]:visible')).toHaveCount(0)
    let previousFolds = 0
    for (const width of [1280, 960, 640, 390]) {
      await page.setViewportSize({ width, height: 900 })
      await layoutFits(page, ribbon)
      if (width === 390) {
        await check(ribbon).toHaveAttribute('data-auto-compact', 'true')
        await check(ribbon.locator('[data-ribbon-fold]:visible')).not.toHaveCount(0)
      }
      const folds = await ribbon.locator('[data-ribbon-fold]:visible').count()
      check(
        folds,
        `${width}px cannot need fewer folded groups than the wider layout`,
      ).toBeGreaterThanOrEqual(previousFolds)
      previousFolds = folds
      if (folds > 0) await check(ribbon).toHaveAttribute('data-auto-compact', 'true')
      check(await observedDocument(content)).toEqual(before)
    }
    check(previousFolds).toBeGreaterThan(0)
    await reveal(frame, spacing)
    check(await spacing.evaluate((element, node) => element === node, original)).toBe(true)
    await page.setViewportSize({ width: 1600, height: 900 })
    await layoutFits(page, ribbon)
    await check(ribbon).toHaveAttribute('data-auto-compact', 'false')
    await check(ribbon.locator('[data-ribbon-fold]:visible')).toHaveCount(0)
    await withinViewport(spacing)
    check(await spacing.evaluate((element, node) => element === node, original)).toBe(true)
    check(await observedDocument(content)).toEqual(before)
    await original!.dispose()
  })
}

test('Docs live language switch relabels the ribbon without an edit', async ({ page }) => {
  // The shell switches the editor through its handle; the labels must not stay English
  // when the language's dictionaries arrive after the switch (docs/spec/editors.md, First open).
  page.setDefaultTimeout(actionTimeout)
  const { frame, ribbon } = await openDocs(page, 'en')
  await chooseLanguage(page, frame, 'ar')
  await check(ribbon.locator('[data-ribbon-tab="home"]')).toHaveText(
    translate('ar', 'ribbonTabHome'),
  )
  await check(ribbon.locator('[data-paragraph-menu="spacing"]')).toHaveAttribute(
    'aria-label',
    translate('ar', 'ribbonLineSpacing'),
  )
})
