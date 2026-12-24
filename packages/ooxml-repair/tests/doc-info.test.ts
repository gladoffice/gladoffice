// SPDX-License-Identifier: Apache-2.0
// Document properties: Info (docs/spec/document-info.md, Acceptance, Core).
import { describe, expect, it } from 'vitest'
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { readDocInfo } from '../src/doc-info'
import { writeDocInfo } from '../src/doc-info-write'
import type { DocInfo } from '../src/doc-info-fields'
import {
  newProblems,
  validateOoxml,
  xmllintAvailable,
} from '../../../tools/ooxml-validate/validate-pptx.mjs'
import { cleanDocx, hiddenDocx, hiddenPptx, hiddenXlsx } from './hidden-fixtures'

const parts = (bytes: Uint8Array) => unzipSync(bytes)
const text = (bytes: Uint8Array, name: string) => {
  const part = parts(bytes)[name]
  return part ? strFromU8(part) : undefined
}
/** the fixtures' Info (hidden-fixtures.ts CORE and app) */
const HELD: DocInfo = {
  title: 'Secret plan',
  keywords: ['merger'],
  authors: [{ name: 'Jane Doe' }],
  subject: 'Takeover',
  company: 'Acme Corp',
}

describe('document Info', () => {
  it('reads the Info of a docx, an xlsx and a pptx', () => {
    for (const bytes of [hiddenDocx(), hiddenXlsx(), hiddenPptx()]) {
      expect(readDocInfo(bytes)).toEqual(HELD)
      expect(readDocInfo(parts(bytes))).toEqual(HELD)
      expect(readDocInfo(new Map(Object.entries(parts(bytes))))).toEqual(HELD)
    }
  })

  it('a strict package reads and takes the company too', async () => {
    const source = parts(hiddenDocx())
    const strict = (name: string) =>
      strToU8(
        strFromU8(source[name]!)
          .replaceAll(
            'http://schemas.openxmlformats.org/officeDocument/2006/',
            'http://purl.oclc.org/ooxml/officeDocument/',
          )
          .replace('/extended-properties', '/extendedProperties'),
      )
    for (const name of ['_rels/.rels', 'docProps/app.xml']) source[name] = strict(name)
    const bytes = zipSync(source)
    expect(readDocInfo(bytes)).toEqual(HELD)
    const out = await writeDocInfo(bytes, 'docx', { ...HELD, company: 'NewCo' })
    expect(readDocInfo(out).company).toBe('NewCo')
    expect(text(out, 'docProps/app.xml')!.match(/<(\w+:)?Company/g)).toHaveLength(1)
    const none = await writeDocInfo(bytes, 'docx', { ...HELD, company: '' })
    const again = await writeDocInfo(none, 'docx', { ...HELD, company: 'NewCo' })
    expect(text(again, 'docProps/app.xml')).toContain('<Company>NewCo</Company>')
  })

  it('a package without properties reads as empty', () => {
    expect(readDocInfo(cleanDocx())).toEqual({})
    expect(readDocInfo(new Uint8Array([1, 2, 3]))).toEqual({})
  })

  it('writing the Info a package holds returns the same bytes', async () => {
    const bytes = hiddenDocx()
    expect(await writeDocInfo(bytes, 'docx', { ...HELD })).toBe(bytes)
    // what core.xml cannot hold changes nothing
    expect(await writeDocInfo(bytes, 'docx', { ...HELD, license: 'MIT', source: 'here' })).toBe(
      bytes,
    )
    const clean = cleanDocx()
    expect(await writeDocInfo(clean, 'docx', { title: '' })).toBe(clean)
  })

  it('a changed field rewrites only core.xml or app.xml', async () => {
    const bytes = hiddenPptx()
    const out = await writeDocInfo(bytes, 'pptx', {
      ...HELD,
      title: 'Open plan',
      category: 'Plans',
      description: 'Second draft',
    })
    expect(readDocInfo(out)).toEqual({
      ...HELD,
      title: 'Open plan',
      category: 'Plans',
      description: 'Second draft',
    })
    const before = parts(bytes)
    const after = parts(out)
    expect(Object.keys(after)).toEqual(Object.keys(before))
    const changed = Object.keys(after).filter(
      (name) => strFromU8(after[name]!) !== strFromU8(before[name]!),
    )
    // Word's title list repeats the old title, so app.xml's lists of the content go
    expect(changed).toEqual(['docProps/core.xml', 'docProps/app.xml'])
    expect(text(out, 'docProps/app.xml')).not.toContain('TitlesOfParts')
    // the fields Info does not hold stay
    expect(text(out, 'docProps/core.xml')).toContain(
      '<cp:lastModifiedBy>John Roe</cp:lastModifiedBy>',
    )
    expect(text(out, 'docProps/core.xml')).toContain('<dc:title>Open plan</dc:title>')

    const company = await writeDocInfo(bytes, 'pptx', { ...HELD, company: 'Beta Ltd' })
    expect(text(company, 'docProps/app.xml')).toContain('<Company>Beta Ltd</Company>')
    expect(text(company, 'docProps/app.xml')).toContain('<Manager>Big Boss</Manager>')
    expect(text(company, 'docProps/core.xml')).toBe(text(bytes, 'docProps/core.xml'))
  })

  it('lists are joined into one element and split back', async () => {
    const info: DocInfo = {
      keywords: ['plan', 'merger'],
      authors: [{ name: 'Ana', role: 'editor' }, { name: 'Doe, Jane' }],
      language: ['de-CH', 'en'],
    }
    const out = await writeDocInfo(cleanDocx(), 'docx', info)
    const core = text(out, 'docProps/core.xml')!
    expect(core).toContain('<dc:creator>Ana; Doe, Jane</dc:creator>')
    expect(core).toContain('<cp:keywords>plan; merger</cp:keywords>')
    expect(core).toContain('<dc:language>de-CH</dc:language>')
    expect(readDocInfo(out)).toEqual({
      keywords: ['plan', 'merger'],
      authors: [{ name: 'Ana' }, { name: 'Doe, Jane' }],
      language: ['de-CH'],
    })
  })

  it('characters XML cannot hold are dropped, and a CR is written as a reference', async () => {
    const info: DocInfo = {
      title: 'A\u0002B',
      description: 'one\r\ntwo',
      company: 'Acme\u000b',
      authors: [{ name: 'Ann\ud800' }],
    }
    const out = await writeDocInfo(cleanDocx(), 'docx', info)
    const core = text(out, 'docProps/core.xml')!
    expect(core).toContain('<dc:title>AB</dc:title>')
    expect(core).toContain('<dc:creator>Ann</dc:creator>')
    expect(core).toContain('<dc:description>one&#13;\ntwo</dc:description>')
    expect(text(out, 'docProps/app.xml')).toContain('<Company>Acme</Company>')
    // a CR LF reads back as it was written, so the same Info gives the same bytes
    expect(readDocInfo(out).description).toBe('one\r\ntwo')
    expect(await writeDocInfo(out, 'docx', info)).toBe(out)
  })

  it('an emptied field removes its element', async () => {
    const out = await writeDocInfo(hiddenXlsx(), 'xlsx', { title: 'Secret plan' })
    expect(readDocInfo(out)).toEqual({ title: 'Secret plan' })
    expect(text(out, 'docProps/core.xml')).not.toContain('creator')
    expect(text(out, 'docProps/app.xml')).not.toContain('Company')
  })

  it('a package without core.xml or app.xml gets them with relationships and content types', async () => {
    const out = await writeDocInfo(cleanDocx(), 'docx', { title: 'New', company: 'Acme' })
    expect(readDocInfo(out)).toEqual({ title: 'New', company: 'Acme' })
    expect(text(out, '_rels/.rels')).toContain('Target="docProps/core.xml"')
    expect(text(out, '_rels/.rels')).toContain('Target="docProps/app.xml"')
    const types = text(out, '[Content_Types].xml')!
    expect(types).toContain(
      '<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>',
    )
    expect(types).toContain('PartName="/docProps/app.xml"')
    // only what a field needs is added
    const titleOnly = await writeDocInfo(cleanDocx(), 'docx', { title: 'New' })
    expect(parts(titleOnly)['docProps/app.xml']).toBeUndefined()
  })

  it('a part that binds dc to another namespace gets one declaration per element', async () => {
    const files = parts(hiddenDocx())
    files['docProps/core.xml'] = strToU8(
      '<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="urn:other"><dc:thing>x</dc:thing></cp:coreProperties>',
    )
    const out = await writeDocInfo(zipSync(files), 'docx', { title: 'New' })
    expect(readDocInfo(out)).toEqual({ title: 'New' })
    const xml = text(out, 'docProps/core.xml')!
    for (const tag of xml.match(/<[^>]+>/g)!)
      expect(tag.match(/xmlns:dc=/g)?.length ?? 0, tag).toBeLessThan(2)
  })

  it('values with markup characters are escaped and read back', async () => {
    const info: DocInfo = {
      title: 'R&D <draft> "one"',
      description: 'line 1\nline 2',
      authors: [{ name: 'Ann & Bo' }],
    }
    const out = await writeDocInfo(cleanDocx(), 'docx', info)
    expect(readDocInfo(out)).toEqual(info)
    expect(text(out, 'docProps/core.xml')).toContain('R&amp;D &lt;draft&gt;')
  })

  it.skipIf(!xmllintAvailable())(
    'the written package passes the Office schema check',
    async () => {
      for (const [kind, make] of [
        ['docx', hiddenDocx],
        ['xlsx', hiddenXlsx],
        ['pptx', hiddenPptx],
        ['docx', cleanDocx],
      ] as const) {
        const source = make()
        const before = await validateOoxml(source)
        const out = await writeDocInfo(source, kind, {
          title: 'T',
          description: 'D',
          keywords: ['K', 'L'],
          authors: [{ name: 'A' }, { name: 'B', role: 'editor' }],
          language: ['en-GB'],
          subject: 'S',
          category: 'C',
          company: 'Co',
        })
        expect(newProblems(before, await validateOoxml(out))).toEqual([])
      }
    },
    60000,
  )
})
