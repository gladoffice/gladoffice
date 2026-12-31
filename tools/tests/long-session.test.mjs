// SPDX-License-Identifier: Apache-2.0
// What a long session compares, and when (docs/testing/long-sessions.md).
import assert from 'node:assert/strict'
import test from 'node:test'
import { JSDOM } from 'jsdom'
import { CELL_LINES, documentLines, isWaiting, twelfth } from '../../e2e/web/long-session/parts.ts'

test('a session that ends by its minutes has its checks at the twelfths of the time', () => {
  assert.equal(twelfth(100, 20_000, 24_000, 5), 0)
  assert.equal(twelfth(100, 20_000, 25_000, 5), 1)
  assert.equal(twelfth(900, 20_000, 290_000, 5), 11)
  // one that ends by its edits has them at the twelfths of those
  assert.equal(twelfth(200, 1200, 1000, 60), 2)
})

test('an empty paragraph is a line of the document', () => {
  const { window } = new JSDOM('<div contenteditable="true"></div>')
  const { document, getComputedStyle, NodeFilter } = window
  Object.assign(globalThis, { document, getComputedStyle, NodeFilter })
  const lines = (html) => {
    const editor = document.querySelector('div')
    editor.innerHTML = html
    return documentLines(editor)
  }
  const gap = '<div contenteditable="false"><p>drawn</p></div>'
  const table = '<table><tbody><tr><td>c</td></tr></tbody></table>'
  // jsdom gives <u> no line of its own
  const under = '<u style="text-decoration-line: underline">b</u>'
  assert.equal(
    lines(`<p style="text-align: left">a${under}</p>${gap}<p style="text-align: right"><br></p>`),
    '\nP left: []a[u]b\nP right: ',
  )
  assert.notEqual(lines('<p>a</p><p></p>'), lines('<p>a</p>'))
  assert.match(lines(table), /^\nTD \w*: \[\]c$/)
})

test('a line under a cell is part of its look, and its formula is still waited for', () => {
  const cells = (style, value, formula) => {
    const none = { getDisplayValue: () => '', getFormula: () => '', getCellStyleData: () => null }
    const one = {
      getDisplayValue: () => value,
      getFormula: () => formula,
      getCellStyleData: () => style,
      getA1Notation: () => 'A1',
    }
    const sheet = { getSheetName: () => 'S', getRange: (r, c) => (r || c ? none : one) }
    const api = { getActiveWorkbook: () => ({ getSheets: () => [sheet] }) }
    return new Function('api', CELL_LINES)(api)
  }
  assert.equal(cells({ bl: 1, ul: { s: 1 } }, '7', ''), 'S\nA1 bu 7 ')
  assert.equal(cells({ ul: { s: 0 } }, '7', ''), 'S\nA1  7 ')
  assert.equal(isWaiting(cells({ ul: { s: 1 } }, '', '=B1')), true)
  assert.equal(isWaiting(cells({ ul: { s: 1 } }, '7', '=B1')), false)
})
