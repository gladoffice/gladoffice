// SPDX-License-Identifier: Apache-2.0
// docs/spec/editors/spreadsheet.md, A workbook part in UTF-16
import { expect, it } from 'vitest'
import { utf8Part } from '../src/glad/utf8-part'

const xml = (encoding: string) =>
  `<?xml version="1.0" encoding="${encoding}" standalone="yes"?>\r\n<workbook name="価格 😀"/>`

function utf16(text: string, order: 'big' | 'little', mark: boolean) {
  const units = [...(mark ? '\ufeff' : ''), ...text].join('')
  const view = new DataView(new ArrayBuffer(units.length * 2))
  for (let i = 0; i < units.length; i++)
    view.setUint16(i * 2, units.charCodeAt(i), order === 'little')
  return new Uint8Array(view.buffer)
}

it.each([
  ['big', true],
  ['big', false],
  ['little', true],
  ['little', false],
] as const)('a part in UTF-16 (%s endian, mark %s) becomes UTF-8 and says so', (order, mark) => {
  const out = utf8Part(utf16(xml('UTF-16'), order, mark))
  expect(new TextDecoder('utf-8', { ignoreBOM: true }).decode(out!)).toBe(xml('UTF-8'))
})

it('a part in UTF-8, with a mark or without, and an empty one are left alone', () => {
  const bytes = new TextEncoder().encode(xml('UTF-8'))
  expect(utf8Part(bytes)).toBeNull()
  expect(utf8Part(new Uint8Array([0xef, 0xbb, 0xbf, ...bytes]))).toBeNull()
  expect(utf8Part(new Uint8Array(0))).toBeNull()
})
