// SPDX-License-Identifier: Apache-2.0
import { execFileSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import { expect, test, type Locator, type Page, type TestInfo } from '@playwright/test'
import type { Editor } from '@tiptap/core'
import { DOMParser, type Element as XmlElement } from '@xmldom/xmldom'
import { strFromU8, unzipSync } from 'fflate'
import { dropFile, editor, fallbackFileApis, repoRoot, saveDownload } from './helpers'

// Word content controls (w:sdt) through edits, a save and a reopen (docs-source-roundtrip.md):
// the fixture in git runs everywhere; the corpus files the round-trip branches were checked
// on (fixtures/corpus/README.md) run where the local corpus is fetched, and skip elsewhere.
// every test opens its saved file again
test.slow()

const DOCX = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
const W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main'
// next to the main checkout, shared by its worktrees (tools/corpus/corpus.mjs, which Playwright
// cannot load as a module)
const commonDir = execFileSync(
  'git',
  ['-C', repoRoot, 'rev-parse', '--path-format=absolute', '--git-common-dir'],
  { encoding: 'utf8' },
).trim()
const corpus = (name: string) =>
  join(dirname(dirname(commonDir)), 'fixtures-local/office-corpus/docx', name)
const FDO78333 = corpus('53f7bc758d6c-fdo78333-1-minimized.docx')
const HC008 = corpus('574e88d6d7f1-HC008-Test-03.docx')

async function open(page: Page, name: string, bytes: Buffer) {
  await fallbackFileApis(page)
  await page.goto('/')
  await dropFile(page, name, bytes, DOCX)
  const frame = await editor(page, 'docs')
  const content = frame.locator('.tiptap').first()
  await expect(content).toBeVisible()
  return { frame, content }
}

/** the caret `offset` characters into the first text of `at`, as a click there would put it */
async function caretIn(page: Page, at: Locator, offset: number) {
  await at.evaluate((el, n) => {
    const root = el.closest('.ProseMirror') as HTMLElement
    root.focus()
    const walker = el.ownerDocument.createTreeWalker(el, NodeFilter.SHOW_TEXT)
    const node = walker.nextNode()!
    el.ownerDocument.getSelection()!.collapse(node, Math.min(n, node.textContent!.length))
  }, offset)
  await selectionRead(at)
}

/** ProseMirror takes the DOM selection over on selectionchange; a key before that uses the old one */
const selectionRead = (at: Locator) =>
  expect
    .poll(() =>
      at.evaluate((el) => {
        const { view } = (el.closest('.ProseMirror') as HTMLElement & { editor: Editor }).editor
        const dom = el.ownerDocument.getSelection()!
        const { anchor, head } = view.state.selection
        return (
          anchor === view.posAtDOM(dom.anchorNode!, dom.anchorOffset) &&
          head === view.posAtDOM(dom.focusNode!, dom.focusOffset)
        )
      }),
    )
    .toBe(true)

type Control = { alias: string; inCell: boolean; paras: string[] }

/** every content control of the saved document body, outermost first, with its paragraphs' text */
function controls(bytes: Buffer): Control[] {
  const xml = strFromU8(unzipSync(bytes)['word/document.xml']!)
  const doc = new DOMParser().parseFromString(xml, 'application/xml')
  const text = (el: XmlElement) =>
    Array.from(el.getElementsByTagNameNS(W, 't'))
      .map((t) => t.textContent)
      .join('')
  return Array.from(doc.getElementsByTagNameNS(W, 'sdt')).map((sdt) => {
    const alias = sdt.getElementsByTagNameNS(W, 'alias')[0]?.getAttributeNS(W, 'val') ?? ''
    const content = sdt.getElementsByTagNameNS(W, 'sdtContent')[0]!
    const paras = Array.from(content.getElementsByTagNameNS(W, 'p'))
    let inCell = false
    for (let p = sdt.parentNode; p; p = p.parentNode)
      if ((p as XmlElement).localName === 'tc') inCell = true
    return { alias, inCell, paras: paras.length ? paras.map(text) : [text(content)] }
  })
}

async function saveAndReopen(page: Page, info: TestInfo, name: string) {
  const saved = await saveDownload(page, info, name)
  const reopened = await open(page, `reopened-${name}`, saved.bytes)
  return { saved: controls(saved.bytes), ...reopened }
}

test('Docs content controls: an edit inside a control and Enter at the start of a controlled paragraph survive a save and a reopen', async ({
  page,
}, info) => {
  const name = '29-content-controls-forms.docx'
  const bytes = await readFile(resolve(repoRoot, 'fixtures/docs', name))
  const before = controls(bytes)
  const { content } = await open(page, name, bytes)

  // a plain-text control in a table cell and a locked one in a body paragraph
  const company = content.locator('td [data-inline-sdt]', { hasText: 'Enter the company name.' })
  await expect(company).toHaveCount(1)
  await caretIn(page, company, 5)
  await page.keyboard.type(' now')
  // the text the locator matched on has changed: look again by the new text
  await expect(
    content.locator('td [data-inline-sdt]', { hasText: 'Enter now the company name.' }),
  ).toHaveCount(1)
  const reference = content.locator('[data-inline-sdt]', { hasText: 'REF-2026-0419' })
  await expect(reference).toHaveCount(1)
  await caretIn(page, reference, 3)
  await page.keyboard.type('X')
  await expect(content.locator('[data-inline-sdt]', { hasText: 'REFX-2026-0419' })).toHaveCount(1)

  // Enter at the very start of the rich-text control's first paragraph
  const notes = content.locator('p[data-sdt]', { hasText: 'Notes for the host' })
  await caretIn(page, notes, 0)
  await page.keyboard.press('Enter')
  await expect(content.locator('p[data-sdt]', { hasText: 'Notes for the host' })).toHaveCount(1)

  const { saved, content: again } = await saveAndReopen(page, info, 'controls.docx')
  expect(saved).toHaveLength(before.length)
  expect(saved.find((c) => c.alias === 'Company')).toMatchObject({
    inCell: true,
    paras: ['Enter now the company name.'],
  })
  expect(saved.find((c) => c.alias === 'Reference')?.paras).toEqual(['REFX-2026-0419'])
  // the paragraph Enter opened stays inside the control, before the text, as in Word
  const savedNotes = saved.find((c) => c.alias === 'Notes')!
  expect(savedNotes.paras.filter(Boolean)).toEqual([
    'Notes for the host: the visitor needs escort in the boiler house.',
    'Second paragraph inside the same control, italic and plain.',
  ])
  expect(savedNotes.paras[0]).toBe('')
  // the other controls are untouched
  for (const c of before.filter((c) => !['Company', 'Reference', 'Notes'].includes(c.alias)))
    expect(saved).toContainEqual(c)

  await expect(
    again.locator('td [data-inline-sdt]', { hasText: 'Enter now the company name.' }),
  ).toHaveCount(1)
  await expect(again.locator('[data-inline-sdt]', { hasText: 'REFX-2026-0419' })).toHaveCount(1)
  await expect(again.locator('p[data-sdt]', { hasText: 'Notes for the host' })).toHaveCount(1)
  await expect(
    again.locator('p[data-sdt]', { hasText: 'Second paragraph inside the same control' }),
  ).toHaveCount(1)
})

test('Docs content controls in a cell: removing the paragraphs between them and Enter at a control’s start keep every control', async ({
  page,
}, info) => {
  test.skip(!existsSync(FDO78333), 'the local corpus is not fetched (fixtures/corpus/README.md)')
  const bytes = await readFile(FDO78333)
  const before = controls(bytes)
  const { content } = await open(page, 'fdo78333.docx', bytes)
  const cell = content.locator('td').first()
  const paras = cell.locator('p')
  const count = await paras.count()

  // the empty paragraph after the first control goes (Delete at the end of the control's text)
  const first = cell.locator('p', { hasText: 'Bilješke' })
  await caretIn(page, first, 'Bilješke – Ekonometrijska radionica'.length)
  await page.keyboard.press('Delete')
  // the empty paragraph after the second control goes the other way (Backspace from it)
  const second = cell.locator('p', { hasText: 'EKONOMETRIJA' })
  const after = second.locator('xpath=following-sibling::p[1]')
  await after.evaluate((el) => {
    ;(el.closest('.ProseMirror') as HTMLElement).focus()
    el.ownerDocument.getSelection()!.collapse(el, 0)
  })
  await selectionRead(after)
  await page.keyboard.press('Backspace')
  await expect(paras).toHaveCount(count - 2)
  // Enter at the very start of the second control's paragraph
  await caretIn(page, second, 0)
  await page.keyboard.press('Enter')
  await expect(paras).toHaveCount(count - 1)

  const { saved, content: again } = await saveAndReopen(page, info, 'fdo78333.docx')
  expect(saved).toHaveLength(before.length)
  const texts = (list: Control[]) =>
    list.filter((c) => c.inCell).map((c) => c.paras.filter((p) => p.trim()).join('|'))
  expect(texts(saved)).toEqual(texts(before))
  const cellAgain = again.locator('td').first()
  for (const text of ['Bilješke – Ekonometrijska radionica', 'EKONOMETRIJA', '2012./2013.'])
    await expect(cellAgain.locator('p[data-sdt]', { hasText: text })).toHaveCount(1)
  await expect(cellAgain.locator('p', { hasText: 'VJEŽBE 9, 10, 12 i 15' })).toHaveCount(1)
})

test('Docs a control’s paragraphs in a cell join and go one by one, and the control keeps the rest', async ({
  page,
}, info) => {
  test.skip(!existsSync(HC008), 'the local corpus is not fetched (fixtures/corpus/README.md)')
  const bytes = await readFile(HC008)
  const before = controls(bytes).find((c) => c.inCell)!
  expect(before.paras).toHaveLength(3)
  const { content } = await open(page, 'hc008.docx', bytes)
  const para = (text: string) => content.locator('td p[data-sdt]', { hasText: text })

  // join the second paragraph into the first (Backspace at its start)
  await caretIn(page, para('To select new dates'), 0)
  await page.keyboard.press('Backspace')
  await expect(para('To select new dates')).toHaveCount(1)
  await expect(para('To replace the picture')).toContainText('To select new dates')
  // remove the third paragraph: its text, then the empty paragraph
  const third = para('To try out a different set')
  await third.evaluate((el) => {
    ;(el.closest('.ProseMirror') as HTMLElement).focus()
    const range = el.ownerDocument.createRange()
    range.selectNodeContents(el)
    const sel = el.ownerDocument.getSelection()!
    sel.removeAllRanges()
    sel.addRange(range)
  })
  await selectionRead(third)
  await page.keyboard.press('Delete')
  await page.keyboard.press('Backspace')
  await expect(content.locator('td p', { hasText: 'To try out a different set' })).toHaveCount(0)

  const { saved, content: again } = await saveAndReopen(page, info, 'hc008.docx')
  const control = saved.find((c) => c.inCell)!
  expect(control.alias).toBe(before.alias)
  expect(control.paras).toEqual([before.paras[0]! + before.paras[1]!])
  expect(saved).toHaveLength(controls(bytes).length)
  await expect(again.locator('td p[data-sdt]', { hasText: 'To select new dates' })).toHaveCount(1)
  await expect(again.locator('td p', { hasText: 'To try out a different set' })).toHaveCount(0)
})
