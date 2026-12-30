// SPDX-License-Identifier: Apache-2.0
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { flushSync } from 'svelte'
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { parseDocx } from '@gladoffice/docx-engine'
import { collectFields } from '@gladoffice/docs-core/editor/field-codes'
import type { DocumentController } from '../src/renderer/document-controller.svelte'
import { after } from './helpers/checked-save'
import { nativeRetirementDocs } from './helpers/native-retirement-docs'

const page = '21-page-borders-watermark'
const table = '03-tables-basic'
const lists = '02-lists'
const path = 'word/document.xml'

function documentBytes(file: string) {
  const bytes = new Uint8Array(
    readFileSync(join(import.meta.dirname, '../../../fixtures/docs', file + '.docx')),
  )
  if (file !== page && file !== table) return bytes
  const parts = unzipSync(bytes)
  const xml = strFromU8(parts[path]!)
  parts[path] = strToU8(
    file === table
      ? xml
          .replace('<w:tr>', '<w:tr><w:trPr><w:trHeight w:val="437" w:hRule="atLeast"/></w:trPr>')
          .replace(
            '</w:tblPr>',
            '<w:tblCellMar><w:left w:type="dxa" w:w="131"/></w:tblCellMar></w:tblPr>',
          )
      : xml
          .replace(
            '<w:pStyle w:val="Title"/></w:pPr>',
            '<w:pStyle w:val="Heading1"/><w:spacing w:before="127" w:after="219" w:line="287" w:lineRule="auto"/>' +
              '<w:ind w:left="731" w:hanging="357"/></w:pPr><w:r><w:rPr><w:color w:val="8EAADB" w:themeColor="accent1" w:themeTint="99"/>' +
              '<w:sz w:val="23"/></w:rPr><w:t>Plan</w:t></w:r>',
          )
          .replace(
            '<w:pgNumType/>',
            '<w:pgNumType w:fmt="upperRoman" w:start="3" w:chapStyle="1" w:chapSep="hyphen"/>',
          )
          .replace('w:top="1440"', 'w:top="-1267"'),
  )
  return zipSync(parts)
}

const get = (selector: string) => document.querySelector<HTMLElement>(selector)!
const click = (selector: string) => flushSync(() => get(selector).click())
function menu(tab: string, group: string, command: string) {
  click(`[data-ribbon-tab="${tab}"]`)
  click(`[data-page-menu="${group}"]`)
  click(`[data-command="${tab}.${command}"]`)
}

it.each<[string, string, (vm: DocumentController) => void, string?]>([
  ['Paragraph', page, (vm) => vm.setShowParaDialog(true)],
  ['Font', page, (vm) => vm.setShowFontDialog(true)],
  ['Layout spacing', page, () => click('[data-ribbon-tab="layout"]')],
  [
    'Style',
    page,
    () => {
      flushSync(() =>
        get('[data-style-id="Heading1"]').dispatchEvent(
          new MouseEvent('contextmenu', { bubbles: true }),
        ),
      )
      click('.style-menu button')
    },
  ],
  ['Margins', page, () => menu('layout', 'margins', 'margins-custom')],
  ['Paper size', page, () => menu('layout', 'paper', 'paper-more')],
  ['Page number', page, (vm) => vm.ribbonActions.onPageNumFormat()],
  ['Watermark', page, () => menu('design', 'watermark', 'watermark-custom')],
  ['Table properties', table, (vm) => vm.setTableDialog('properties'), 'Region'],
  ['Cell margins', table, (vm) => vm.setTableDialog('cellMargins'), 'Region'],
  ['List indents', lists, (vm) => vm.setListDialog('indents'), 'Fire extinguishers'],
  ['Numbering value', lists, (vm) => vm.setListDialog('value'), 'Apply a personal'],
  ['Link', '15-hyperlinks-bookmarks', (vm) => vm.setShowLinkModal(true), 'Office Open XML'],
  ['Field', '28-fields-captions', (vm) => vm.setFieldEdit(collectFields(vm.editor.state.doc)[0]!)],
  [
    'Picture size',
    '06-images-inline',
    (vm) => vm.editor.commands.setNodeSelection(vm.editor.state.doc.firstChild!.nodeSize),
  ],
  ['Footnote', '12-footnotes-endnotes', (vm) => vm.editNote('footnote', '1')],
])('unchanged %s keeps the DOCX and Undo history', async (dialog, file, open, text) => {
  const { controller: vm } = await nativeRetirementDocs()
  const name = file + '.docx'
  const docxBytes = documentBytes(file)
  await vm.initializeDocument({
    file: { id: name, name },
    docxBytes,
    parsed: await parseDocx(docxBytes),
  })
  const { editor } = vm
  const before = editor.state.doc
  if (['Font', 'Paragraph', 'Layout spacing'].includes(dialog))
    editor.commands.setTextSelection({ from: 1, to: after(editor, 'Every page') })
  else editor.commands.setTextSelection(text ? after(editor, text, 1) : 1)
  editor.view.focus()
  flushSync()
  const status = vm.status
  flushSync(() => open(vm))
  if (dialog === 'Picture size' || dialog === 'Layout spacing') {
    const field = get(
      dialog === 'Picture size'
        ? '[data-command="picture.ribbonPicWidth"]'
        : '[data-command="layout.spaceBefore"]',
    )
    field.focus()
    field.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
    field.blur()
    flushSync()
  } else {
    for (const tab of document.querySelectorAll<HTMLElement>('dialog [role="tab"]'))
      flushSync(() => tab.click())
    click('.gladoffice-dialog-primary')
    expect(get('.gladoffice-dialog-primary')).toBeNull()
  }
  const { bytes } = await vm.serializeDocument()
  expect(strFromU8(unzipSync(bytes)[path]!)).toBe(strFromU8(unzipSync(docxBytes)[path]!))
  expect(Buffer.from(bytes).equals(docxBytes)).toBe(true)
  expect(editor.state.doc.eq(before)).toBe(true)
  expect(editor.can().undo()).toBe(false)
  expect(vm.hasUnsavedChanges).toBe(false)
  expect(vm.status).toBe(status)
})
