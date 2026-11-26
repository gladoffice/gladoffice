// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import { unzipSync } from 'fflate'
import {
  CONFLICT_LINE,
  badMedia,
  conflictLines,
  enc,
  mediaName,
  lfEntries,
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

describe('line ends', () => {
  it('CRLF text entries read as LF; binary entries and LF entries are the same objects', () => {
    const text = enc('a\r\nb\r\n')
    const lf = enc('a\nb\n')
    const bin = new Uint8Array([0, 13, 10, 255])
    const files = new Map([
      ['sheets/x.gst', text],
      ['mimetype', lf],
      ['media/0123456789abcdef.png', bin],
    ])
    const out = lfEntries(files, (n) => !n.startsWith('media/'))
    expect(Array.from(out.get('sheets/x.gst')!)).toEqual(Array.from(lf))
    expect(out.get('mimetype')).toBe(lf)
    expect(out.get('media/0123456789abcdef.png')).toBe(bin)
    // nothing to change: the same map
    expect(lfEntries(out, (n) => !n.startsWith('media/'))).toBe(out)
  })
})
