// SPDX-License-Identifier: Apache-2.0
// Later-phase acceptance drafts: narrow desktop-browser input, not true phone touch evidence.
import { expect, test, type FrameLocator, type Page } from '@playwright/test'
import { buildDocx } from '../../packages/docx-engine/tests/helpers/build-docx'
import {
  loadDocsStrings,
  translate,
  type StringKey,
} from '../../packages/docs-core/src/i18n/locale'
import { LANGS, type Lang } from '../../packages/i18n/src/index'
import { dropFile, editor } from './helpers'
import { revealRibbonControl } from './docs-ribbon-helpers'
import {
  clickReachable,
  expectChromeRegion,
  expectMobileShell,
  expectReachable,
  inspectControls,
  inspectDialog,
  mobileProfiles,
  saveMobileBytes,
  startMobile,
  switchMobileLanguage,
} from './mobile-reachability-helpers'

const mime = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'

async function fixture(page: Page) {
  const bytes = Buffer.from(
    await buildDocx({
      withNumbering: true,
      bodyXml:
        '<w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr><w:r><w:t>First heading</w:t></w:r></w:p>' +
        '<w:p><w:r><w:t>alpha one</w:t></w:r></w:p>' +
        '<w:p><w:pPr><w:pStyle w:val="Heading2"/></w:pPr><w:r><w:t>Child heading</w:t></w:r></w:p>' +
        '<w:p><w:r><w:t>alpha child</w:t></w:r></w:p>' +
        '<w:p><w:pPr><w:numPr><w:ilvl w:val="0"/><w:numId w:val="2"/></w:numPr></w:pPr><w:r><w:t>Numbered target</w:t></w:r></w:p>',
    }),
  )
  await dropFile(page, 'Mobile Docs.docx', bytes, mime)
  const frame = await editor(page, 'docs')
  const content = frame.locator('.editor-scroll .tiptap').first()
  await expect(content).toContainText('Numbered target')
  return { frame, content, bytes }
}

async function tab(frame: FrameLocator, name: string) {
  const control = frame.locator(`[data-ribbon-tab="${name}"]`)
  await expectReachable(control)
  if ((await control.getAttribute('aria-selected')) !== 'true') await control.click()
  await expect(control).toHaveAttribute('aria-selected', 'true')
}

async function command(frame: FrameLocator, lang: Lang, key: StringKey) {
  const control = frame
    .getByRole('button', {
      name: translate(lang, key),
      exact: true,
      includeHidden: true,
    })
    .and(frame.locator('button:not([data-ribbon-fold])'))
  await revealRibbonControl(frame, control)
  await clickReachable(control)
  if (['ribbonStylesPane', 'ribbonNavPane', 'ribbonShowComments'].includes(key)) {
    // A folded group retains its checked toggles for repeated use. Use its
    // documented keyboard exit before inspecting an overlapping pane.
    const group = await control.evaluate(
      (element) => element.closest('.docs-ribbon-group-open')?.id,
    )
    if (group) {
      const launcher = frame.locator(`[data-ribbon-fold][aria-controls=${JSON.stringify(group)}]`)
      await control.press('Escape')
      await expect(launcher).toHaveAttribute('aria-expanded', 'false')
      await expect(launcher).toBeFocused()
    }
  }
}

// other languages' Docs dictionaries load on demand; read them before translating labels
test.beforeAll(async () => {
  await Promise.all(LANGS.map((lang) => loadDocsStrings(lang)))
})

for (const profile of mobileProfiles) {
  test.describe(`Docs narrow desktop input ${profile.name}`, () => {
    test.use({ viewport: profile.viewport, actionTimeout: 5_000 })

    test('Docs phone navigation Find and side panes recover from persisted wide state', async ({
      page,
    }, info) => {
      await startMobile(page, profile.lang, {
        'gladoffice-docs.navWidth': '560',
        'gladoffice-docs.ribbonCollapsed': 'full',
      })
      const { frame, content, bytes } = await fixture(page)
      const t = (key: StringKey) => translate(profile.lang, key)
      await tab(frame, 'view')
      await command(frame, profile.lang, 'ribbonNavPane')
      const navigation = frame.locator('.nav-pane')
      await expectChromeRegion(navigation)
      await inspectControls(navigation)
      const heading = navigation.getByRole('treeitem').filter({ hasText: 'Child heading' })
      await clickReachable(heading)
      await expect(heading).toHaveAttribute('aria-selected', 'true')
      // Persisted desktop width must not make the close/splitter unreachable at cold phone startup.
      await expectReachable(navigation.getByRole('separator'))
      await navigation.getByRole('separator').press('ArrowLeft')
      for (const control of await navigation.getByRole('tab').all()) {
        await clickReachable(control)
        await expectChromeRegion(navigation)
      }
      await clickReachable(navigation.getByRole('button', { name: t('appClose'), exact: true }))
      await expect(navigation).toHaveCount(0)

      await content.getByText('alpha one', { exact: true }).click()
      await page.keyboard.press('ControlOrMeta+f')
      const find = frame.locator('.find-panel')
      await expectChromeRegion(find)
      const query = find.getByRole('textbox', { name: t('appFindPlaceholder'), exact: true })
      await expectReachable(query)
      await query.fill('alpha')
      await expect(find.locator('.find-count')).toHaveText('1/2')
      await query.press('Enter')
      await expect(find.locator('.find-count')).toHaveText('2/2')
      await clickReachable(find.locator('.find-results-toggle'))
      await expectChromeRegion(find)
      await inspectControls(find)
      await clickReachable(find.getByRole('tab', { name: t('appReplace'), exact: true }))
      const replacement = find.getByRole('textbox', {
        name: t('appReplacePlaceholder'),
        exact: true,
      })
      await expectReachable(replacement)
      await replacement.fill('unapplied draft')
      await inspectControls(find)
      await clickReachable(find.getByRole('tab', { name: t('appGoToTitle'), exact: true }))
      await inspectControls(find)
      await clickReachable(find.locator('.find-close'))
      await expect(find).toHaveCount(0)
      await expect(content).toContainText('alpha child')

      await tab(frame, 'review')
      await command(frame, profile.lang, 'ribbonShowComments')
      const comments = frame.locator('.comments-pane:not(.compare-pane)')
      await expectChromeRegion(comments)
      await inspectControls(comments)
      await clickReachable(comments.locator('.comments-pane-close'))
      await tab(frame, 'home')
      await command(frame, profile.lang, 'ribbonStylesPane')
      const styles = frame.locator('.styles-pane')
      await expectChromeRegion(styles)
      await inspectControls(styles)
      await clickReachable(styles.getByRole('button', { name: t('appClose'), exact: true }))

      await tab(frame, 'review')
      const comparison = Buffer.from(
        await buildDocx({ bodyXml: '<w:p><w:r><w:t>Comparison only</w:t></w:r></w:p>' }),
      )
      const [chooser] = await Promise.all([
        page.waitForEvent('filechooser'),
        command(frame, profile.lang, 'ribbonCompare'),
      ])
      await chooser.setFiles({
        name: 'Long mobile comparison filename.docx',
        mimeType: mime,
        buffer: comparison,
      })
      const compare = frame.locator('.compare-pane')
      await expectChromeRegion(compare)
      await expect(compare).toContainText('Comparison only')
      await inspectControls(compare)
      await command(frame, profile.lang, 'ribbonShowComments')
      await tab(frame, 'home')
      await command(frame, profile.lang, 'ribbonStylesPane')
      // These independently mounted panes must retain a reachable way back to the document.
      for (const pane of [comments, styles, compare]) {
        await expectChromeRegion(pane)
        await clickReachable(pane.getByRole('button', { name: t('appClose'), exact: true }))
      }
      await expectChromeRegion(frame.locator('.status-bar'))
      await inspectControls(frame.locator('.status-bar'))
      await expectMobileShell(page, frame)
      await page.setViewportSize({ width: 1280, height: 800 })
      await expectMobileShell(page, frame)
      await expect(page.locator('.tab.is-dirty')).toHaveCount(0)
      expect(await saveMobileBytes(page, frame, info, profile.lang, 'mobile-panes.docx')).toEqual(
        bytes,
      )
    })

    test('Docs phone list and formatting dialogs keep every field and action reachable', async ({
      page,
    }, info) => {
      // About 670 reachability checks (three list dialogs, nine levels, two
      // languages, four more dialogs): 1-3 minutes on a loaded machine with no
      // single slow step, so it needs more than the 60 s CLI budget.
      test.slow()
      await startMobile(page, profile.lang, { 'gladoffice-docs.ribbonCollapsed': 'full' })
      const { frame, content, bytes } = await fixture(page)
      let lang: Lang = profile.lang
      const t = (key: StringKey) => translate(lang, key)
      const target = content.getByText('Numbered target', { exact: true })
      await target.click()
      await tab(frame, 'home')

      for (const [menu, key] of [
        ['multiLib', 'ribbonDefineNewList'],
        ['bulletLib', 'ribbonDefineNewBullet'],
        ['numberLib', 'ribbonDefineNewNumber'],
      ] as const) {
        await target.click()
        const launcher = frame.locator(`[data-paragraph-menu="${menu}"]`)
        await revealRibbonControl(frame, launcher)
        await clickReachable(launcher)
        const choice = frame
          .locator('.list-gallery:visible')
          .getByRole('button', { name: t(key), exact: false })
        await clickReachable(choice)
        const dialog = frame.getByRole('dialog', { name: t(key), exact: true })
        await inspectDialog(page, dialog)
        if (menu === 'multiLib') {
          const levels = dialog.locator('.list-define-levels').getByRole('option')
          await expect(levels).toHaveCount(9)
          for (let level = 0; level < 9; level++) {
            await clickReachable(levels.nth(level))
            await inspectControls(dialog)
          }
          const format = dialog.getByRole('textbox', {
            name: t('ribbonListFormatText'),
            exact: true,
          })
          await format.fill('Draft %1)')
          lang = profile.lang === 'ar' ? 'de' : 'ar'
          await switchMobileLanguage(page, frame, lang)
          const translated = frame.getByRole('dialog', { name: t(key), exact: true })
          await expect(
            translated.getByRole('textbox', { name: t('ribbonListFormatText'), exact: true }),
          ).toHaveValue('Draft %1)')
          await page.setViewportSize({ width: profile.viewport.width, height: 400 })
          await inspectDialog(page, translated)
          await clickReachable(
            translated.getByRole('button', { name: t('ribbonCancel'), exact: true }),
          )
          await expect(translated).toHaveCount(0)
          lang = profile.lang
          await switchMobileLanguage(page, frame, lang)
          await page.setViewportSize(profile.viewport)
        } else {
          await clickReachable(dialog.getByRole('button', { name: t('ribbonCancel'), exact: true }))
          await expect(dialog).toHaveCount(0)
        }
      }

      // Reuse the existing context-menu entry. Right-click is desktop input, not a touch claim.
      await target.click({ button: 'right' })
      await clickReachable(
        frame.getByRole('menuitem', { name: t('appAdjustListIndents'), exact: true }),
      )
      const indents = frame.getByRole('dialog', { name: t('ribbonAdjustListIndents'), exact: true })
      await inspectDialog(page, indents)
      const customTab = indents.getByRole('checkbox', {
        name: t('ribbonAddTabStopAt'),
        exact: true,
      })
      await clickReachable(customTab)
      await expect(customTab).toBeChecked()
      await expect(
        indents.getByRole('textbox', { name: t('ribbonAddTabStopAt'), exact: true }),
      ).toBeVisible()
      await inspectDialog(page, indents)
      await clickReachable(indents.getByRole('button', { name: t('ribbonCancel'), exact: true }))

      await target.click()
      await content.press('ControlOrMeta+d')
      const font = frame.getByRole('dialog', { name: t('appFontDialogTitle'), exact: true })
      await inspectDialog(page, font)
      await clickReachable(font.getByRole('button', { name: t('appCancel'), exact: true }))
      await expect(font).toHaveCount(0)
      await expect(content).toBeFocused()
      await command(frame, lang, 'ribbonStylesPane')
      await clickReachable(
        frame
          .locator('.styles-pane')
          .getByRole('button', { name: t('ribbonStyleNew'), exact: true }),
      )
      const style = frame.getByRole('dialog')
      await inspectDialog(page, style)
      await page.keyboard.press('Escape')
      await expect(style).toHaveCount(0)
      await clickReachable(
        frame.locator('.styles-pane').getByRole('button', { name: t('appClose'), exact: true }),
      )
      await expect(page.locator('.tab.is-dirty')).toHaveCount(0)
      expect(await saveMobileBytes(page, frame, info, lang, 'mobile-dialog-cancel.docx')).toEqual(
        bytes,
      )
    })
  })
}
