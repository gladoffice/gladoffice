// SPDX-License-Identifier: Apache-2.0
// Document properties: Info (docs/spec/document-info.md, Acceptance, Core).
import { describe, expect, it } from 'vitest'
import { strFromU8, unzipSync } from 'fflate'
import { readDocInfo } from '../src/doc-info'
import { writeDocInfo } from '../src/doc-info-write'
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
const HELD = {
  title: 'Secret plan',
  author: 'Jane Doe',
  subject: 'Takeover',
  keywords: 'merger',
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

  it('a package without properties reads as empty', () => {
    expect(readDocInfo(cleanDocx())).toEqual({})
    expect(readDocInfo(new Uint8Array([1, 2, 3]))).toEqual({})
  })

  it('writing the Info a package holds returns the same bytes', async () => {
    const bytes = hiddenDocx()
    expect(await writeDocInfo(bytes, 'docx', { ...HELD })).toBe(bytes)
    const clean = cleanDocx()
    expect(await writeDocInfo(clean, 'docx', { title: '' })).toBe(clean)
  })

  it('a changed field rewrites only core.xml or app.xml', async () => {
    const bytes = hiddenPptx()
    const out = await writeDocInfo(bytes, 'pptx', {
      ...HELD,
      title: 'Open plan',
      category: 'Plans',
      comments: 'Second draft',
    })
    expect(readDocInfo(out)).toEqual({
      ...HELD,
      title: 'Open plan',
      category: 'Plans',
      comments: 'Second draft',
    })
    const before = parts(bytes)
    const after = parts(out)
    expect(Object.keys(after)).toEqual(Object.keys(before))
    const changed = Object.keys(after).filter(
      (name) => strFromU8(after[name]!) !== strFromU8(before[name]!),
    )
    expect(changed).toEqual(['docProps/core.xml'])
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

  it('values with markup characters are escaped and read back', async () => {
    const info = { title: 'R&D <draft> "one"', comments: 'line 1\nline 2', author: ' Ann ' }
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
          author: 'A',
          subject: 'S',
          keywords: 'K',
          category: 'C',
          comments: 'D',
          company: 'Co',
        })
        expect(newProblems(before, await validateOoxml(out))).toEqual([])
      }
    },
    60000,
  )
})
