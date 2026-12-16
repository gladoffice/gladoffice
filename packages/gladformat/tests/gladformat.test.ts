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
  newerMinorNotice,
  packForm,
  parseXml,
  prettyXml,
  readVersion,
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
    const fail = (m: string) => new Error(m)
    const one = packForm(files, 'application/x-test', fail)
    expect(packForm(new Map([...files].reverse()), 'application/x-test', fail)).toEqual(one)
    expect(Object.keys(unzipSync(one))).toEqual(['mimetype', 'a.txt', 'b.txt'])
    expect([...readZip(one, (m) => new Error(m)).keys()]).toEqual(['mimetype', 'a.txt', 'b.txt'])
    expect(() => readZip(enc('no zip'), (m) => new RangeError(m))).toThrowError(RangeError)
  })

  it('refuses to pack more entries than the reader opens, and packs the most it opens', () => {
    const fail = (m: string) => new RangeError(m)
    const many = (n: number) =>
      new Map(Array.from({ length: n }, (_, i) => [`e/${i}.txt`, enc('x')] as const))
    // with the mimetype, 10,000 entries in all
    const most = packForm(many(9999), 'application/x-test', fail)
    expect(readZip(most, (m) => new Error(m)).size).toBe(10000)
    expect(() => packForm(many(10000), 'application/x-test', fail)).toThrowError(RangeError)
  })

  it('a medium keeps its CRLF bytes, and one a checkout gave CRLF reads as the LF bytes its name says', () => {
    const crlf = enc('a\r\nb\r\n')
    const lf = enc('a\nb\n')
    const files = new Map([
      [mediaName(crlf, 'txt'), crlf],
      [mediaName(lf, 'txt'), crlf],
    ])
    const read = lfEntries(files, () => false)
    expect(read.get(mediaName(crlf, 'txt'))).toEqual(crlf)
    expect(read.get(mediaName(lf, 'txt'))).toEqual(lf)
    expect(badMedia(read)).toEqual([])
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

describe('the version rule the formats share', () => {
  const mine = { format: 'gladdoc', schema: 2, minor: 3 }
  const fail = (code: 'field' | 'schema', message: string): never => {
    throw new Error(`${code}: ${message}`)
  }
  const read = (v: Record<string, unknown>) => readVersion(v, mine, fail)

  it("the same schema and a minor up to the reader's opens as it is; no minor is 0", () => {
    expect(read({ schema: 2 })).toBe(false)
    expect(read({ schema: 2, minor: 0 })).toBe(false)
    expect(read({ schema: 2, minor: 3 })).toBe(false)
  })

  it('the same schema and a higher minor is newer: the reader ignores unknown fields and the file is read-only', () => {
    expect(read({ schema: 2, minor: 4 })).toBe(true)
  })

  it('a higher schema is refused as a newer GladOffice, a lower one as not read', () => {
    expect(() => read({ schema: 3 })).toThrowError(
      'This document was made with a newer GladOffice (file schema 3; this version reads 2). Update GladOffice to open it.',
    )
    // the one error every format gives for a newer major, which the shell words
    expect(() => read({ schema: 3, minor: 0 })).toThrowError(
      expect.objectContaining({
        code: 'newer_format',
        format: 'gladdoc',
        fileSchema: 3,
        appSchema: 2,
      }),
    )
    expect(() => read({ schema: 1 })).toThrowError('schema: schema is not 2')
  })

  it('a schema or minor that is not a whole number is a field error', () => {
    expect(() => read({ schema: '2' })).toThrowError('field: schema is not a number')
    expect(() => read({ schema: 2.5 })).toThrowError('field: schema is not a number')
    expect(() => read({ schema: 2, minor: -1 })).toThrowError(/field: minor is not/)
    expect(() => read({ schema: 2, minor: 1.5 })).toThrowError(/field: minor is not/)
    expect(() => read({ schema: 2, minor: '1' })).toThrowError(/field: minor is not/)
  })

  it('the notice says what a newer minor means', () => {
    expect(newerMinorNotice(4, mine)).toBe(
      'made by a newer GladOffice (schema 2, minor 4; this version reads minor 3): fields it does not know are ignored, so the file opens read-only: use Save As for a copy',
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
