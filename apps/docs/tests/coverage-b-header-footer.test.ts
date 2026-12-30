// SPDX-License-Identifier: Apache-2.0
// Coverage map part b (docs/testing/coverage.md): Header & Footer tools and the Insert tab's
// header/footer commands, checked in the document and in the saved DOCX through the whole Docs root.
import { expect, it, vi } from 'vitest'
import { flushSync } from 'svelte'
import { platform } from '@gladoffice/platform'
import { strFromU8, unzipSync } from 'fflate'
import { parseDocx, readSections } from '@gladoffice/docx-engine'
import { buildDocx } from '../../../packages/docx-engine/tests/helpers/build-docx'
import { nativeRetirementDocs } from './helpers/native-retirement-docs'

type View = Awaited<ReturnType<typeof nativeRetirementDocs>>
const W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main'
const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
const PART = 'application/vnd.openxmlformats-officedocument.wordprocessingml'

/** a header (and a footer) part; `page` puts a PAGE field after the text */
function hfPart(kind: 'header' | 'footer', text: string, page = false) {
  const tag = kind === 'header' ? 'hdr' : 'ftr'
  const field = page ? '<w:fldSimple w:instr="PAGE"><w:r><w:t>1</w:t></w:r></w:fldSimple>' : ''
  return {
    path: `word/${kind}1.xml`,
    contentType: `${PART}.${kind}+xml`,
    xml: `<w:${tag} xmlns:w="${W}"><w:p><w:r><w:t xml:space="preserve">${text}</w:t></w:r>${field}</w:p></w:${tag}>`,
  }
}
async function open(options: { page?: boolean; sections?: 1 | 2; footer?: boolean } = {}) {
  const view = await nativeRetirementDocs()
  const kinds = options.footer ? (['header', 'footer'] as const) : (['header'] as const)
  const firstSection =
    options.sections === 2
      ? '<w:p><w:pPr><w:sectPr><w:pgSz w:w="12240" w:h="15840"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440" w:header="720" w:footer="720"/></w:sectPr></w:pPr><w:r><w:t>First section</w:t></w:r></w:p>'
      : ''
  const bytes = await buildDocx({
    bodyXml: `${firstSection}<w:p><w:r><w:t>Body text</w:t></w:r></w:p>`,
    sectPrExtra: kinds
      .map((kind) => `<w:${kind}Reference w:type="default" r:id="rId${kind}"/>`)
      .join(''),
    extraRels: kinds
      .map((kind) => `<Relationship Id="rId${kind}" Type="${REL}/${kind}" Target="${kind}1.xml"/>`)
      .join(''),
    extraParts: kinds.map((kind) => hfPart(kind, `Kept ${kind} `, options.page)),
  })
  expect(
    await view.controller.initializeDocument({
      file: { id: 'hf.docx', name: 'HF.docx' },
      docxBytes: bytes,
      parsed: await parseDocx(bytes),
    }),
  ).toBe(true)
  flushSync()
  return view
}
function click(node: HTMLElement) {
  node.click()
  flushSync()
}
/** a control by its coverage id (data-command) and value, or a menu opener (data-opens) */
function button(root: ParentNode, command: string, value?: string, attribute = 'data-command') {
  const found = root.querySelector<HTMLButtonElement>(
    `[${attribute}="${command}"]${value === undefined ? '' : `[data-value="${value}"]`}`,
  )
  expect(found, `Missing ${command} ${value ?? ''}`).not.toBeNull()
  return found!
}
const opener = (root: ParentNode, id: string) => button(root, id, undefined, 'data-opens')
function tools(view: View) {
  return view.target.querySelector<HTMLElement>('.hf-ribbon-body')!
}
/** Insert › Header › Edit Header: the header strip of the caret's section opens */
async function editHeader(view: View) {
  click(view.target.querySelector<HTMLElement>('[data-ribbon-tab="insert"]')!)
  click(opener(view.target, 'insert.header'))
  click(button(view.target, 'insert.header-footer-edit', 'header'))
  await vi.waitFor(() => expect(view.controller.hfEditing?.kind).toBe('header'))
  await vi.waitFor(() => expect(tools(view)).not.toBeNull())
}
async function saved(view: View) {
  const { bytes } = await view.controller.serializeDocument()
  const files = unzipSync(bytes)
  return {
    parsed: await parseDocx(bytes),
    xml: (path: string) => (files[path] ? strFromU8(files[path]) : ''),
  }
}

it('Header & Footer › Different Odd & Even Pages turns on evenAndOddHeaders in the saved DOCX', async () => {
  const view = await open()
  await editHeader(view)
  click(button(tools(view), 'hf.evenOddHf'))
  expect(view.controller.evenOddHf).toBe(true)
  expect((await saved(view)).xml('word/settings.xml')).toContain('<w:evenAndOddHeaders')
  await editHeader(view)
  click(button(tools(view), 'hf.evenOddHf'))
  expect(view.controller.evenOddHf).toBe(false)
  expect((await saved(view)).xml('word/settings.xml')).not.toContain('<w:evenAndOddHeaders')
})

it('Different First Page and Different Odd & Even keep the strip of the first page open for typing', async () => {
  const view = await open()
  await editHeader(view)
  const type = (text: string) =>
    view.controller.hfEditorRef.current!.editor.commands.insertContent(text)
  click(button(tools(view), 'hf.evenOddHf'))
  await vi.waitFor(() => expect(view.controller.hfEditorRef.current).toBeTruthy())
  expect(view.target.contains(view.controller.hfEditorRef.current!.editor.view.dom)).toBe(true)
  click(button(tools(view), 'hf.titlePg'))
  await vi.waitFor(() => expect(view.controller.hfEditing).toMatchObject({ variant: 'first' }))
  expect(view.target.contains(view.controller.hfEditorRef.current!.editor.view.dom)).toBe(true)
  type('Cover')
  const { parsed } = await saved(view)
  expect(parsed.headerFirst?.text).toContain('Cover')
  expect(parsed.headerText).toContain('Kept header')
})

it('Header & Footer › Header › Remove Header empties the saved header and keeps the body', async () => {
  const view = await open()
  await editHeader(view)
  click(opener(tools(view), 'hf.header'))
  click(button(tools(view), 'hf.remove', 'header'))
  const { parsed } = await saved(view)
  expect(parsed.headerText ?? '').toBe('')
  expect(parsed.blocks.some((block) => block.runs?.some((run) => run.text === 'Body text'))).toBe(
    true,
  )
})

it('Header & Footer › Page Number positions put an aligned PAGE field in the saved part', async () => {
  for (const [key, kind, align] of [
    ['ribbonPnTopRight', 'header', 'right'],
    ['ribbonPnBottomCenter', 'footer', 'center'],
  ] as const) {
    const view = await open()
    await editHeader(view)
    click(opener(tools(view), 'hf.pageNumber'))
    click(button(tools(view), 'hf.pageNumber', key))
    const { parsed, xml } = await saved(view)
    expect(kind === 'header' ? parsed.headerHasPageNumber : parsed.footerHasPageNumber).toBe(true)
    const part = Object.values(unzipSync((await view.controller.serializeDocument()).bytes))
      .map((bytes) => strFromU8(bytes))
      .find((text) => text.includes(kind === 'header' ? '<w:hdr' : '<w:ftr') && /PAGE/.test(text))
    expect(part, `${kind} part with PAGE`).toBeDefined()
    expect(part).toContain(`<w:jc w:val="${align}"/>`)
    expect(xml('word/document.xml')).toContain(`<w:${kind}Reference`)
  }
})

it('Header & Footer › Remove Page Numbers drops the PAGE field and keeps the text', async () => {
  const view = await open({ page: true, footer: true })
  expect((await saved(view)).parsed.headerHasPageNumber).toBe(true)
  await editHeader(view)
  click(opener(tools(view), 'hf.pageNumber'))
  click(button(tools(view), 'hf.removePageNumbers'))
  const { parsed } = await saved(view)
  expect(parsed.headerHasPageNumber).toBe(false)
  expect(parsed.headerText).toContain('Kept header')
})

it('Header & Footer › Link to Previous relinks a later section and unlinks it into its own part', async () => {
  // the footer is the last section's own part; the first section has none
  const view = await open({ sections: 2, footer: true })
  const editFooter = async () => {
    click(view.target.querySelector<HTMLElement>('[data-ribbon-tab="insert"]')!)
    click(opener(view.target, 'insert.footer'))
    click(button(view.target, 'insert.header-footer-edit', 'footer'))
    await vi.waitFor(() =>
      expect(view.controller.hfEditing).toMatchObject({ kind: 'footer', section: 1 }),
    )
    await vi.waitFor(() => expect(tools(view)).not.toBeNull())
  }
  const footerRefs = async () =>
    readSections((await saved(view)).parsed).map((section) => !!section.footerRefs.default)
  expect(await footerRefs()).toEqual([false, true])
  // saving commits and closes an open strip, so each toggle opens the footer first
  const toggleLink = async () => {
    await editFooter()
    const link = button(tools(view), 'hf.linkToPrevious')
    expect(link.disabled).toBe(false)
    click(link)
  }
  // linking discards the section's own footer after the user confirms it
  const confirm = vi.spyOn(platform.dialogs, 'confirm').mockResolvedValue(true)
  await toggleLink()
  expect(confirm).toHaveBeenCalledOnce()
  await Promise.resolve()
  expect(await footerRefs()).toEqual([false, false])
  expect((await saved(view)).parsed.footerText ?? '').not.toContain('Kept footer')
  // unlinking: the second section gets a footer part of its own again
  await toggleLink()
  expect(await footerRefs()).toEqual([false, true])
})

it('Insert › Page Number positions save a PAGE field at that place', async () => {
  const view = await open()
  click(view.target.querySelector<HTMLElement>('[data-ribbon-tab="insert"]')!)
  click(opener(view.target, 'insert.pagenum'))
  click(button(view.target, 'insert.pagenum', 'ribbonPnBottomRight'))
  const bytes = (await view.controller.serializeDocument()).bytes
  const parsed = await parseDocx(bytes)
  expect(parsed.footerHasPageNumber).toBe(true)
  const footer = Object.values(unzipSync(bytes))
    .map((part) => strFromU8(part))
    .find((text) => text.includes('<w:ftr'))!
  expect(footer).toContain('<w:jc w:val="right"/>')
  expect(footer).toMatch(/PAGE/)
})

it('Insert › Header › Remove Header empties the saved header', async () => {
  const view = await open({ footer: true })
  click(view.target.querySelector<HTMLElement>('[data-ribbon-tab="insert"]')!)
  click(opener(view.target, 'insert.footer'))
  click(button(view.target, 'insert.header-footer-remove', 'footer'))
  click(opener(view.target, 'insert.header'))
  click(button(view.target, 'insert.header-footer-remove', 'header'))
  const { parsed } = await saved(view)
  expect(parsed.headerText ?? '').toBe('')
  expect(parsed.footerText ?? '').toBe('')
})
