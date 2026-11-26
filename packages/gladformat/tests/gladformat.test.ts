// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import { unzipSync } from 'fflate'
import {
  CONFLICT_LINE,
  badMedia,
  conflictLines,
  enc,
  mediaName,
  packForm,
  parseXml,
  prettyXml,
  readZip,
  relativeTarget,
  resolveTarget,
  safePath,
  serializeXml,
  stableJson,
} from '../src/index'

describe('gladformat', () => {
  it('parses and writes XML, and reports malformed XML through the caller', () => {
    const x = parseXml('<a b="1"><c>t &amp; u</c><d/></a>')
    expect(serializeXml(x)).toBe('<a b="1"><c>t &amp; u</c><d/></a>')
    expect(prettyXml(x, false)).toBe('<a b="1">\n  <c>t &amp; u</c>\n  <d/>\n</a>\n')
    class MyError extends Error {}
    expect(() =>
      parseXml('<a><b></a>', 'x.xml', (m, w) => {
        throw new MyError(`${w}: ${m}`)
      }),
    ).toThrowError(MyError)
  })

  it('a literal CR LF in text and attributes reads as XML end-of-line handling says', () => {
    // XML 1.0 2.11: CR LF and a lone CR are a line feed; 3.3.3: a literal white-space
    // character in an attribute value is a space. A character reference keeps its CR.
    const x = parseXml('<a b="1\r\n2\r3\t4"><c>x\r\ny\rz &#13;</c></a>')
    expect(serializeXml(x)).toBe('<a b="1 2 3 4"><c>x\ny\nz &#13;</c></a>')
  })

  it('packs deterministically with the mimetype first and reads the ZIP back', () => {
    const files = new Map([
      ['b.txt', enc('b')],
      ['a.txt', enc('a')],
    ])
    const one = packForm(files, 'application/x-test')
    expect(packForm(new Map([...files].reverse()), 'application/x-test')).toEqual(one)
    expect(Object.keys(unzipSync(one))).toEqual(['mimetype', 'a.txt', 'b.txt'])
    expect([...readZip(one, (m) => new Error(m)).keys()]).toEqual(['mimetype', 'a.txt', 'b.txt'])
    expect(() => readZip(enc('no zip'), (m) => new RangeError(m))).toThrowError(RangeError)
  })

  it('keeps entry paths inside, finds conflict lines and checks media names', () => {
    expect(safePath('sheets/a.gst')).toBe(true)
    expect(safePath('../x')).toBe(false)
    expect(safePath('/x')).toBe(false)
    expect(CONFLICT_LINE.test('<<<<<<< HEAD')).toBe(true)
    const files = new Map([
      ['t.txt', enc('a\n=======\nb')],
      [mediaName(enc('x'), 'png'), enc('x')],
      ['media/0000000000000000.png', enc('y')],
    ])
    expect(conflictLines(files, (n) => n.endsWith('.txt'))).toEqual([['t.txt', 2]])
    expect(badMedia(files)).toEqual(['media/0000000000000000.png'])
  })

  it('resolves relationship targets and writes stable JSON', () => {
    expect(resolveTarget('xl/workbook.xml', 'worksheets/sheet1.xml')).toBe(
      'xl/worksheets/sheet1.xml',
    )
    expect(resolveTarget('xl/worksheets/sheet1.xml', '../media/a.png')).toBe('xl/media/a.png')
    expect(relativeTarget('xl/worksheets/sheet1.xml', 'xl/media/a.png')).toBe('../media/a.png')
    expect(stableJson({ a: 1, b: [1, 2], c: { d: 'e' } })).toBe(
      '{\n  "a": 1,\n  "b": [1, 2],\n  "c": {\n    "d": "e"\n  }\n}',
    )
  })
})
