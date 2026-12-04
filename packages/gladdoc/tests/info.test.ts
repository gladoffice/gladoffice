// SPDX-License-Identifier: Apache-2.0
// docs/format/gladdoc.md, Info: the common metadata in document.json's `info`, lifted out of
// docProps/core.xml and written back, with what Word cannot hold kept from the previous version.
import { readFileSync } from 'node:fs'
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { describe, expect, it } from 'vitest'
import { readDocInfo } from '@gladoffice/ooxml-repair/doc-info'
import { writeDocInfo } from '@gladoffice/ooxml-repair/doc-info-write'
import {
  checkGladdoc,
  docxToGladdoc,
  gladdocToDocx,
  readGladdocInfo,
  type GladdocFiles,
} from '../src/index'
import { MIMETYPE } from '../src/known'

/** the hidden-data fixture: title, creator, keywords and subject in core.xml, a company */
const docx = new Uint8Array(
  readFileSync(new URL('../../ooxml-repair/tests/fixtures/hidden-data.docx', import.meta.url)),
)
const json = (files: GladdocFiles) => JSON.parse(strFromU8(files.get('document.json')!))
const core = (files: GladdocFiles) => strFromU8(files.get('parts/docProps/core.xml')!)
const withJson = (files: GladdocFiles, edit: (j: any) => void): GladdocFiles => {
  const j = json(files)
  edit(j)
  return new Map([...files, ['document.json', strToU8(JSON.stringify(j))]])
}
const coreOfDocx = (bytes: Uint8Array) => strFromU8(unzipSync(bytes)['docProps/core.xml']!)

const FULL = {
  title: 'Open plan',
  description: 'What we build next',
  keywords: ['north, south', 'plan'],
  authors: [{ name: 'Jane Doe', role: 'editor' }, { name: 'Ann Lee' }],
  license: 'CC-BY-4.0',
  licenseText: 'Attribution to the team',
  source: 'https://example.org/plan',
  language: ['fr', 'en'],
}
/** the fixture's own fields, which writeDocInfo would otherwise remove */
const OWN = { subject: 'Takeover', company: 'Acme Corp' }

describe('the Info of a .gladdoc', () => {
  it('info round-trips every field and the docx holds what Word can', async () => {
    const office = await writeDocInfo(docx, 'docx', { ...FULL, ...OWN })
    const files = docxToGladdoc(office, { info: FULL })
    expect(json(files)).toMatchObject({ minor: 0, info: FULL })
    // the metadata lives in one place: core.xml keeps the rest
    expect(core(files)).not.toMatch(/dc:title|dc:creator|cp:keywords|dc:description|dc:language/)
    expect(core(files)).toContain('<dc:subject>Takeover</dc:subject>')
    expect(readGladdocInfo(files)).toEqual({ ...FULL, subject: 'Takeover', company: 'Acme Corp' })
    // decoded, Word holds the lists as one string, the primary language, no license
    const back = gladdocToDocx(files)
    expect(readDocInfo(back)).toEqual({
      title: 'Open plan',
      description: 'What we build next',
      keywords: ['north', 'south', 'plan'],
      authors: [{ name: 'Jane Doe' }, { name: 'Ann Lee' }],
      language: ['fr'],
      subject: 'Takeover',
      company: 'Acme Corp',
    })
    expect(coreOfDocx(back)).toContain('<cp:keywords>north, south; plan</cp:keywords>')
    // and encoded again over the file, nothing changes
    expect(docxToGladdoc(back, { previous: files })).toEqual(files)
  })

  it("a docx's core.xml metadata is lifted into info and written back", () => {
    const files = docxToGladdoc(docx)
    expect(json(files).info).toEqual({
      title: 'Secret plan',
      keywords: ['merger'],
      authors: [{ name: 'Jane Doe' }],
    })
    expect(core(files)).not.toContain('Secret plan')
    const back = coreOfDocx(gladdocToDocx(files))
    expect(back).toMatch(
      /<cp:coreProperties[^>]*><dc:title>Secret plan<\/dc:title><dc:creator>Jane Doe<\/dc:creator><cp:keywords>merger<\/cp:keywords><dc:subject>Takeover<\/dc:subject>/,
    )
    expect(readDocInfo(gladdocToDocx(files))).toEqual(readDocInfo(docx))
  })

  it('a value info cannot give back exactly stays in core.xml', async () => {
    const odd = await writeDocInfo(docx, 'docx', {
      title: 'T',
      keywords: ['a', 'b'],
      authors: [{ name: 'Jane Doe' }],
    })
    const entries = unzipSync(odd)
    entries['docProps/core.xml'] = strToU8(
      coreOfDocx(odd)
        .replace('a; b', 'a, b')
        .replace('</cp:coreProperties>', '<dc:language>en_US</dc:language></cp:coreProperties>'),
    )
    const files = docxToGladdoc(zipSync(entries))
    expect(json(files).info).toEqual({ title: 'T', authors: [{ name: 'Jane Doe' }] })
    expect(core(files)).toContain('<cp:keywords>a, b</cp:keywords>')
    expect(core(files)).toContain('<dc:language>en_US</dc:language>')
    expect(readGladdocInfo(files)).toMatchObject({ keywords: ['a', 'b'], language: ['en_US'] })
    expect(coreOfDocx(gladdocToDocx(files))).toContain('<cp:keywords>a, b</cp:keywords>')
  })

  it('an unrelated Info edit leaves what info cannot hold in core.xml, and the file reopens', async () => {
    const odd = await writeDocInfo(docx, 'docx', { title: 'T', ...OWN })
    const entries = unzipSync(odd)
    entries['docProps/core.xml'] = strToU8(
      coreOfDocx(odd)
        .replace(/<dc:title>T<\/dc:title>/, '<dc:title xml:lang="en-GB">T</dc:title>')
        .replace('</cp:coreProperties>', '<dc:language>en_US</dc:language></cp:coreProperties>'),
    )
    // the dialog's path: the Info as read, only the description changed, then the save
    const read = readDocInfo(zipSync(entries))
    const chosen = { ...read, description: 'About' }
    const saved = await writeDocInfo(zipSync(entries), 'docx', chosen)
    const files = docxToGladdoc(saved, { info: chosen })
    expect(json(files).info).toEqual({ description: 'About' })
    expect(core(files)).toContain('<dc:title xml:lang="en-GB">T</dc:title>')
    expect(core(files)).toContain('<dc:language>en_US</dc:language>')
    expect(checkGladdoc(files).filter((i) => i.severity === 'error')).toEqual([])
    expect(readGladdocInfo(files)).toMatchObject({ title: 'T', language: ['en_US'] })
  })

  it('an untouched over-limit keyword list does not block a save of another Info edit', async () => {
    const odd = await writeDocInfo(docx, 'docx', { title: 'T', ...OWN })
    const many = Array.from({ length: 101 }, (_, i) => `k${i}`).join(',')
    const entries = unzipSync(odd)
    entries['docProps/core.xml'] = strToU8(
      coreOfDocx(odd).replace(
        '</cp:coreProperties>',
        `<cp:keywords>${many}</cp:keywords></cp:coreProperties>`,
      ),
    )
    const opened = docxToGladdoc(zipSync(entries))
    expect(core(opened)).toContain(`<cp:keywords>${many}</cp:keywords>`)
    // the dialog gives back the whole Info as it read it, only the description changed
    const chosen = { ...readGladdocInfo(opened), description: 'About' }
    const files = docxToGladdoc(gladdocToDocx(opened), { info: chosen, previous: opened })
    expect(json(files).info).toEqual({ title: 'T', description: 'About' })
    expect(core(files)).toContain(`<cp:keywords>${many}</cp:keywords>`)
  })

  it('an author whose name holds ";" keeps the name and role on a resave', async () => {
    const info = { authors: [{ name: 'Doe;Jane', role: 'editor' }] }
    const files = docxToGladdoc(await writeDocInfo(docx, 'docx', { ...info, ...OWN }), { info })
    expect(json(files).info).toEqual(info)
    const again = docxToGladdoc(gladdocToDocx(files), { previous: files })
    expect(json(again).info).toEqual(info)
  })

  it('a docx without metadata has no info', () => {
    const entries = unzipSync(docx)
    delete entries['docProps/core.xml']
    const bare = docxToGladdoc(zipSync(entries))
    expect(json(bare).minor).toBe(0)
    expect(json(bare).info).toBeUndefined()
    expect(json(docxToGladdoc(docx)).minor).toBe(0)
  })

  it('a bad or unknown info field is refused with its path', () => {
    const files = docxToGladdoc(docx)
    const refused = (edit: (j: any) => void) =>
      checkGladdoc(withJson(files, edit)).find((i) => i.severity === 'error')
    expect(refused((j) => (j.info.colour = 'red'))).toMatchObject({
      code: 'field',
      path: 'document.json',
      message: expect.stringContaining('unknown field "info.colour"'),
    })
    expect(refused((j) => (j.info.authors = [{ name: 'A', role: 'a b' }]))?.message).toContain(
      'info.authors[0].role is not valid',
    )
    expect(refused((j) => (j.info.language = 'en'))?.message).toContain(
      'info.language is not valid',
    )
    expect(refused((j) => (j.info.license = 'MIT OR'))?.message).toContain(
      'info.license is not valid',
    )
    expect(() => gladdocToDocx(withJson(files, (j) => (j.info = 'x')))).toThrow(/info/)
    // a newer minor may add keys to info: they are ignored
    const newer = withJson(files, (j) => ((j.minor = 1), (j.info.colour = 'red')))
    expect(checkGladdoc(newer).filter((i) => i.severity === 'error')).toEqual([])
    expect(readGladdocInfo(newer).title).toBe('Secret plan')
  })

  it("the previous version's or the given info keeps what Word cannot hold", async () => {
    const office = await writeDocInfo(docx, 'docx', { ...FULL, ...OWN })
    const files = docxToGladdoc(office, { info: FULL })
    // a Word edit of the title keeps the roles, the license and the languages
    const edited = await writeDocInfo(gladdocToDocx(files), 'docx', {
      ...FULL,
      ...OWN,
      title: 'New plan',
    })
    expect(json(docxToGladdoc(edited, { previous: files })).info).toEqual({
      ...FULL,
      title: 'New plan',
    })
    // a changed author list drops the roles; a changed primary language the further ones
    const changed = await writeDocInfo(gladdocToDocx(files), 'docx', {
      ...FULL,
      ...OWN,
      authors: [{ name: 'Bo' }],
      language: ['de'],
    })
    expect(json(docxToGladdoc(changed, { previous: files })).info).toEqual({
      ...FULL,
      authors: [{ name: 'Bo' }],
      language: ['de'],
    })
    // the given info wins over the previous version's
    const given = {
      ...FULL,
      license: 'MIT',
      authors: [{ name: 'Jane Doe' }, { name: 'Ann Lee', role: 'translator' }],
    }
    expect(json(docxToGladdoc(office, { previous: files, info: given })).info).toEqual(given)
    // and is written as set, whatever Word's strings say; core.xml keeps none of its fields
    const set = { keywords: ['Paris, France', 'x'], authors: [{ name: 'Bo', role: 'editor' }] }
    const exact = docxToGladdoc(office, { info: set })
    expect(json(exact).info).toEqual({
      title: 'Open plan',
      description: 'What we build next',
      ...set,
      language: ['fr'],
    })
    expect(core(exact)).not.toMatch(/cp:keywords|dc:creator/)
    // without either, only what Word holds; keywords that hold a comma stay in core.xml
    const flat = docxToGladdoc(office)
    expect(json(flat).info).toEqual({
      title: 'Open plan',
      description: 'What we build next',
      authors: [{ name: 'Jane Doe' }, { name: 'Ann Lee' }],
      language: ['fr'],
    })
    expect(core(flat)).toContain('<cp:keywords>north, south; plan</cp:keywords>')
  })

  it('a decoded file without core.xml gets one with its relationship and content type', () => {
    const files: GladdocFiles = new Map(
      Object.entries({
        mimetype: MIMETYPE,
        'document.json': JSON.stringify({
          format: 'gladdoc',
          schema: 1,
          minor: 0,
          info: { title: 'Hand made', authors: [{ name: 'Ann', role: 'editor' }], license: 'MIT' },
          parts: [
            {
              part: 'word/document.xml',
              kind: 'text',
              file: 'text/document.gdt',
              root: {
                name: 'w:document',
                attrs: [
                  ['xmlns:w', 'http://schemas.openxmlformats.org/wordprocessingml/2006/main'],
                ],
              },
            },
          ],
        }),
        'text/document.gdt': '#gdt 1\n#part word/document.xml\n#body\n00000001 p | Hi\n',
      }).map(([k, v]) => [k, strToU8(v)]),
    )
    expect(checkGladdoc(files)).toEqual([])
    const out = gladdocToDocx(files)
    expect(readDocInfo(out)).toEqual({ title: 'Hand made', authors: [{ name: 'Ann' }] })
    const entries = unzipSync(out)
    expect(strFromU8(entries['[Content_Types].xml']!)).toContain('/docProps/core.xml')
    expect(strFromU8(entries['_rels/.rels']!)).toContain('Target="docProps/core.xml"')
    expect(readGladdocInfo(files)).toEqual({
      title: 'Hand made',
      authors: [{ name: 'Ann', role: 'editor' }],
      license: 'MIT',
    })
  })
})
