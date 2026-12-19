// SPDX-License-Identifier: Apache-2.0
import { expect, test, type Page } from '@playwright/test'
import { parseDocx } from '@gladoffice/docx-engine'
import { buildDocx } from '../../packages/docx-engine/tests/helpers/build-docx'
import { dropFile, editor, fallbackFileApis, saveDownload } from './helpers'

async function openStyles(page: Page) {
  await fallbackFileApis(page)
  await page.goto('/')
  const bytes = await buildDocx({
    bodyXml: '<w:p><w:r><w:t>Style target</w:t></w:r></w:p>',
    extraStylesXml:
      '<w:style w:type="character" w:styleId="Emphasis"><w:name w:val="Emphasis"/><w:rPr><w:i/><w:color w:val="123456"/></w:rPr></w:style>' +
      '<w:style w:type="paragraph" w:styleId="Unlisted"><w:name w:val="Custom hidden"/><w:semiHidden/><w:rPr><w:b/></w:rPr></w:style>',
  })
  await dropFile(
    page,
    'Styles.docx',
    Buffer.from(bytes),
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  )
  const frame = await editor(page, 'docs')
  const content = frame.locator('.editor-scroll .tiptap')
  await expect(content).toHaveText('Style target')
  await content.click()
  await frame.getByRole('button', { name: 'Styles Pane', exact: true }).click()
  const pane = frame.locator('.styles-pane')
  await expect(pane).toBeVisible()
  return { frame, content, pane }
}

test('Docs Styles searches all styles, applies to the selection, and saves character formatting', async ({
  page,
}, testInfo) => {
  const { frame, content, pane } = await openStyles(page)
  await expect(pane.locator('[data-style-id="Unlisted"]')).toHaveCount(0)
  await pane.locator('.styles-pane-foot [role="combobox"]').click()
  await pane.locator('.styles-pane-foot [role="option"][data-value="all"]').click()
  const search = pane.getByRole('searchbox', { name: 'Search styles' })
  await search.fill('Unlisted')
  await expect(pane.getByRole('listbox').getByRole('option')).toHaveCount(1)
  await pane.locator('[data-style-id="Unlisted"]').click()
  await expect(content.locator('p')).toHaveAttribute('data-style', 'Unlisted')
  await frame.getByRole('button', { name: 'Undo', exact: true }).click()
  await expect(content.locator('p')).not.toHaveAttribute('data-style', 'Unlisted')
  await search.fill('Emphasis')
  await frame.getByRole('button', { name: 'Select All', exact: true }).click()
  await pane.locator('[data-style-id="Emphasis"]').click()
  await expect(content.locator('span[data-style="Emphasis"]')).toHaveText('Style target')
  const saved = await saveDownload(page, testInfo, 'styled.docx')
  const parsed = await parseDocx(saved.bytes)
  expect(parsed.blocks[0].runs?.map((run) => [run.text, run.styleId])).toEqual([
    ['Style target', 'Emphasis'],
  ])
})

test('Docs Styles creates an inherited heading and preserves formatting when its name changes', async ({
  page,
}, testInfo) => {
  const { frame, content, pane } = await openStyles(page)
  await pane.getByRole('button', { name: 'New Style…', exact: true }).click()
  const dialog = frame.getByRole('dialog')
  await expect(dialog).toBeVisible()
  const name = dialog.getByRole('textbox', { name: 'Name', exact: true })
  await name.fill('Normal')
  await expect(dialog.getByRole('button', { name: 'OK', exact: true })).toBeDisabled()
  await name.fill('Derived heading')
  await dialog.getByRole('combobox', { name: 'Style based on', exact: true }).click()
  await dialog.locator('[role="option"][data-value="Heading1"]').click()
  await dialog.getByRole('textbox', { name: 'Size', exact: true }).fill('24')
  await dialog.getByRole('button', { name: 'OK', exact: true }).click()
  await expect(dialog).toHaveCount(0)
  await expect(content.locator('h1')).toHaveText('Style target')
  await pane.locator('[data-style-id="Derivedheading"]').click({ button: 'right' })
  await frame
    .locator('.styles-pane .ctx-menu')
    .getByRole('menuitem', { name: 'Modify…', exact: true })
    .click()
  await expect(dialog.getByRole('textbox', { name: 'Size', exact: true })).toHaveValue('24')
  await dialog.getByRole('textbox', { name: 'Name', exact: true }).fill('Renamed heading')
  await dialog.getByRole('button', { name: 'OK', exact: true }).click()
  const saved = await saveDownload(page, testInfo, 'defined-style.docx')
  const parsed = await parseDocx(saved.bytes)
  expect(parsed.styles.get('Derivedheading')).toMatchObject({
    name: 'Renamed heading',
    basedOn: 'Heading1',
    headingLevel: 1,
    display: { sizeHalfPoints: 48 },
  })
  expect(parsed.blocks[0]).toMatchObject({ styleId: 'Derivedheading', type: 'heading', level: 1 })
})

test('Home gallery offers Heading 1-3 and adds a missing style on first use', async ({
  page,
}, testInfo) => {
  const { frame, content } = await openStyles(page)
  const gallery = frame.locator('.style-gallery-wrap')
  // every built-in is offered: inline when it fits, else behind More Styles
  const pick = async (id: string) => {
    const card = gallery.locator(`.style-gallery [data-style-id="${id}"]`)
    await expect(card).toHaveCount(1)
    if ((await card.getAttribute('aria-hidden')) !== 'true') return card.click()
    await gallery.getByRole('button', { name: 'More styles', exact: true }).click()
    await gallery.locator(`.style-gallery-menu [data-style-id="${id}"]`).click()
  }
  for (const id of ['Heading1', 'Heading2', 'Heading3', 'Quote', 'HTMLPreformatted'])
    await expect(gallery.locator(`.style-gallery [data-style-id="${id}"]`)).toHaveCount(1)
  await expect(gallery.locator('.style-gallery [data-style-id="Heading3"]')).toHaveAttribute(
    'title',
    'Heading 3',
  )
  await content.click()
  await pick('Heading3')
  await expect(content.locator('h3')).toHaveText('Style target')
  const saved = await saveDownload(page, testInfo, 'built-in-style.docx')
  const parsed = await parseDocx(saved.bytes)
  expect(parsed.blocks[0]).toMatchObject({ styleId: 'Heading3', type: 'heading', level: 3 })
  expect(parsed.styles.get('Heading3')).toMatchObject({
    name: 'heading 3',
    headingLevel: 3,
    uiPriority: 9,
    display: { sizeHalfPoints: 24, color: '1F3763' },
  })
  expect(parsed.styles.get('Heading3')?.custom).toBeFalsy()
})

test('Home gallery right-click opens the style menu and Escape returns focus', async ({ page }) => {
  const { frame } = await openStyles(page)
  // the first card is always in the ribbon row, whatever the window's width
  const card = frame.locator('.style-gallery [data-style-id="Normal"]')
  const box = (await card.boundingBox())!
  // a passive event log, printed only when the test fails: on GitHub's runner Shift+F10 right
  // after Escape sometimes opened no menu, never here (dev1-fixes 21, 2026-12-19); installed
  // before the steps and read only at the end, so the timing between the keys stays as it was
  await frame.locator('body').evaluate(() => {
    const w = window as unknown as { __diag: string[] }
    w.__diag = []
    const at = () => performance.now().toFixed(1)
    const name = (n: EventTarget | null) => {
      const el = n as HTMLElement | null
      return el?.tagName ? `${el.tagName}.${String(el.className).slice(0, 30)}` : String(n)
    }
    for (const type of ['keydown', 'keyup', 'contextmenu', 'focusin', 'focusout', 'mousedown'])
      for (const capture of [true, false])
        window.addEventListener(
          type,
          (event) => {
            const k = event as KeyboardEvent
            w.__diag.push(
              `${at()} ${capture ? 'cap' : 'bub'} ${type} ${k.key ?? ''} shift=${k.shiftKey} prevented=${event.defaultPrevented} target=${name(event.target)} active=${name(document.activeElement)}`,
            )
          },
          capture,
        )
    for (const type of ['blur', 'focus', 'resize'])
      window.addEventListener(type, () => w.__diag.push(`${at()} window ${type}`))
    new MutationObserver((records) => {
      for (const record of records) {
        for (const node of record.addedNodes)
          if (
            (node as Element).querySelector?.('[role="menu"]') ||
            (node as Element).matches?.('[role="menu"], .styles-pane-menu-backdrop')
          )
            w.__diag.push(`${at()} menu added`)
        for (const node of record.removedNodes)
          if (
            (node as Element).querySelector?.('[role="menu"]') ||
            (node as Element).matches?.('[role="menu"], .styles-pane-menu-backdrop')
          )
            w.__diag.push(`${at()} menu removed`)
      }
    }).observe(document.body, { childList: true, subtree: true })
  })
  const dump = async () => {
    const lines = await frame
      .locator('body')
      .evaluate(() => (window as unknown as { __diag: string[] }).__diag)
    for (const line of lines) console.log(`DIAG ${line}`)
  }
  await card.click({ button: 'right' })
  const menu = frame.getByRole('menu')
  try {
    await runSteps()
  } catch (error) {
    await dump()
    throw error
  }
  async function runSteps() {
    await expect(menu.getByRole('menuitem')).toHaveText([
      'Modify…',
      'Update to Match Selection',
      'New Style…',
    ])
    // the menu opens at the pointer, as the Styles pane's does
    const at = (await menu.boundingBox())!
    expect(Math.abs(at.x - (box.x + box.width / 2))).toBeLessThan(4)
    expect(Math.abs(at.y - (box.y + box.height / 2))).toBeLessThan(4)
    await expect(menu.getByRole('menuitem').first()).toBeFocused()
    await page.keyboard.press('Escape')
    await expect(menu).toHaveCount(0)
    await expect(card).toBeFocused()
    await page.keyboard.press('Shift+F10')
    await expect(menu.getByRole('menuitem').first()).toBeFocused()
    // an editor transaction while it is open (any plugin's, a collaborator's) leaves it open:
    // one that landed just after Shift+F10 closed it on GitHub's runner
    await frame.locator('body').evaluate(() => {
      const { editor } = document.querySelector('.tiptap') as unknown as {
        editor: { view: { dispatch(tr: unknown): void }; state: { tr: unknown } }
      }
      editor.view.dispatch(editor.state.tr)
    })
    await expect(menu.getByRole('menuitem').first()).toBeFocused()
    await menu.getByRole('menuitem', { name: 'Modify…' }).click()
    const dialog = frame.getByRole('dialog')
    await expect(dialog).toBeVisible()
    await expect(dialog.getByRole('textbox', { name: 'Name' })).toHaveValue('Normal')
    await page.keyboard.press('Escape')
    await expect(dialog).toHaveCount(0)
    await expect(card).toBeFocused()
  }
})
