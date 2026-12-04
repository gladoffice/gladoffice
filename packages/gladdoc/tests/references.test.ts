// SPDX-License-Identifier: Apache-2.0
// What a .gladdoc's text references, read only as the decoder reads it (docs/spec/gladdoc.md,
// Ownership): never a sentence that looks like a path or a raw reference.
import { readdirSync, readFileSync } from 'node:fs'
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { describe, expect, it, vi } from 'vitest'
import { listingOf } from '@gladoffice/platform/package-entries'
import { parseFragment } from '../src/xml'

// the XML reader as it is, its fragment parses observed
vi.mock('../src/xml', async (original) => {
  const xml = await original<typeof import('../src/xml')>()
  return { ...xml, parseFragment: vi.fn(xml.parseFragment) }
})
import {
  checkGladdoc,
  docxToGladdoc,
  gladdocFolderFormat,
  gladdocListedEntries,
  gladdocToDocx,
} from '../src/index'

const fixture = (name: string) =>
  new Uint8Array(readFileSync(new URL(`../../../fixtures/docs/${name}`, import.meta.url)))
const text = (bytes: Uint8Array | undefined) => new TextDecoder().decode(bytes)

/** the package with one more paragraph saying `sentence` in its body */
function saying(sentence: string) {
  const entries = new Map(docxToGladdoc(fixture('01-styles-headings.docx')))
  const body = text(entries.get('text/document.gdt'))
  entries.set('text/document.gdt', strToU8(`${body.trimEnd()}\n0a1b2c3d p | ${sentence}\n`))
  return entries
}

const errors = (entries: Map<string, Uint8Array>) =>
  checkGladdoc(entries).filter((issue) => issue.severity === 'error')

describe('the references of a .gladdoc', () => {
  it('a path in a sentence never owns a medium, nor needs one', async () => {
    const medium = 'media/458d6876c298d8d9.png'
    const entries = saying(`See ${medium} for the original.`)
    // no such file: the sentence needs none
    expect(errors(entries)).toEqual([])
    // a user's file of that name: the sentence does not make it the document's
    entries.set(medium, strToU8('png'))
    expect(gladdocListedEntries(entries)!.has(medium)).toBe(false)
    expect(await gladdocFolderFormat.refuses(listingOf(entries))).toBeUndefined()
  })

  it('a medium a picture uses is owned, and a missing one refuses', () => {
    const entries = new Map(docxToGladdoc(fixture('06-images-inline.docx')))
    const media = [...entries.keys()].filter((path) => path.startsWith('media/'))
    const listed = gladdocListedEntries(entries)!
    for (const path of media) expect(listed.has(path), path).toBe(true)
    entries.delete(media[0]!)
    expect(errors(entries)).toContainEqual(
      expect.objectContaining({ code: 'missing', message: `no entry ${media[0]}` }),
    )
  })

  it('a picture description that looks like a reference names no medium', () => {
    const docx = unzipSync(fixture('06-images-inline.docx'))
    docx['word/document.xml'] = strToU8(
      strFromU8(docx['word/document.xml']!)
        .replace('descr="Report banner"', 'descr="@image:media/logo.png"')
        .replace('title="Logo"', 'title="@image:media/title.png"'),
    )
    const entries = new Map(docxToGladdoc(zipSync(docx)))
    // the description rides in the package as written
    expect([...entries.values()].some((bytes) => text(bytes).includes('media/logo.png'))).toBe(true)
    expect(errors(entries)).toEqual([])
    // the real pictures still count
    const media = [...entries.keys()].filter((path) => path.startsWith('media/'))
    expect(media.length).toBeGreaterThan(0)
    entries.delete(media[0]!)
    expect(errors(entries)).toContainEqual(
      expect.objectContaining({ code: 'missing', message: `no entry ${media[0]}` }),
    )
  })

  it('a raw fragment names media only through its relationship attributes', () => {
    const entries = saying('Logo ⟦x:0123456789abcdef⟧')
    entries.set(
      'raw/0123456789abcdef.xml',
      strToU8(
        '<w:r><w:drawing><wp:docPr id="1" name="P" descr="@image:media/logo.png"/>' +
          '<a:blip r:embed="@image:media/real.png"/></w:drawing></w:r>',
      ),
    )
    const missing = errors(entries).filter((issue) => issue.code === 'missing')
    expect(missing.map((issue) => issue.message)).toEqual(['no entry media/real.png'])
  })

  it('pictures under another relationships prefix are owned, checked and exported', () => {
    const source = unzipSync(fixture('06-images-inline.docx'))
    const main = strFromU8(source['word/document.xml']!)
    expect(main).toContain('xmlns:r=')
    source['word/document.xml'] = strToU8(
      main.replace(/xmlns:r=/g, 'xmlns:rel=').replace(/(\s)r:(\w+=)/g, '$1rel:$2'),
    )
    const images = (zip: Record<string, Uint8Array>) =>
      Object.keys(zip).filter((p) => p.startsWith('word/media/') && !p.endsWith('/'))
    const pictures = images(source)
    expect(pictures.length).toBeGreaterThan(0)
    const entries = new Map(docxToGladdoc(zipSync(source)))
    const media = [...entries.keys()].filter((path) => path.startsWith('media/'))
    const listed = gladdocListedEntries(entries)!
    for (const path of media) expect(listed.has(path), path).toBe(true)
    expect(errors(entries)).toEqual([])
    const back = unzipSync(gladdocToDocx(entries))
    expect(images(back)).toHaveLength(pictures.length)
  })

  it('a footnote that rebinds r: to relationships owns its picture', () => {
    const RNS = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
    const source = unzipSync(fixture('06-images-inline.docx'))
    const main = strFromU8(source['word/document.xml']!)
    const run = /<w:r><w:drawing>[\s\S]*?<\/w:drawing><\/w:r>/.exec(main)![0]
    const picture = run.replace(/r:embed="[^"]*"/, 'r:embed="rId99"')
    source['word/document.xml'] = strToU8(
      main.replace('</w:p>', '<w:r><w:footnoteReference w:id="1"/></w:r></w:p>'),
    )
    source['word/footnotes.xml'] = strToU8(
      strFromU8(source['word/footnotes.xml']!)
        .replace(`xmlns:r="${RNS}"`, 'xmlns:r="urn:example:vendor"')
        .replace(
          '</w:footnotes>',
          `<w:footnote w:id="1" xmlns:r="${RNS}"><w:p>${picture}</w:p></w:footnote></w:footnotes>`,
        ),
    )
    source['word/_rels/footnotes.xml.rels'] = strToU8(
      '<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
        `<Relationship Id="rId99" Type="${RNS}/image" Target="media/foot.png"/></Relationships>`,
    )
    const png = Object.keys(source).find((p) => /^word\/media\/.+\.png$/.test(p))!
    source['word/media/foot.png'] = new Uint8Array([...source[png]!, 0])
    const entries = new Map(docxToGladdoc(zipSync(source)))
    const media = [...entries.keys()].filter((path) => path.startsWith('media/'))
    expect(media).toHaveLength(7)
    const listed = gladdocListedEntries(entries)!
    for (const path of media) expect(listed.has(path), path).toBe(true)
    expect(errors(entries)).toEqual([])
    const back = unzipSync(gladdocToDocx(entries))
    const images = Object.keys(back).filter((p) => p.startsWith('word/media/') && !p.endsWith('/'))
    expect(images).toHaveLength(7)
  })

  it('a fragment under the same declarations in 100 footnotes is read once', () => {
    const RNS = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
    const entries = new Map(docxToGladdoc(fixture('01-styles-headings.docx')))
    const medium = 'media/0123456789abcdef.png'
    const raw = 'raw/fedcba9876543210.xml'
    entries.set(medium, strToU8('png'))
    entries.set(
      raw,
      strToU8(`<w:r><w:drawing><a:blip r:embed="@image:${medium}"/></w:drawing></w:r>`),
    )
    const notes = Array.from({ length: 100 }, (_, i) => {
      const id = (0xa0000000 + i).toString(16)
      const p = (0xb0000000 + i).toString(16)
      return `${id} footnote xmlns:r=${RNS}\n  ${p} p | ⟦x:fedcba9876543210⟧`
    })
    entries.set(
      'footnotes/a0000000.gdt',
      strToU8(`#gdt 1\n#part word/footnotes.xml\n${notes.join('\n')}\n`),
    )
    vi.mocked(parseFragment).mockClear()
    expect(gladdocListedEntries(entries)!.has(medium)).toBe(true)
    expect(vi.mocked(parseFragment).mock.calls.filter(([, where]) => where === raw)).toHaveLength(1)
  })

  it('a fragment whose r: is bound to another namespace names no medium', () => {
    const entries = saying('Logo ⟦x:0123456789abcdef⟧')
    entries.set(
      'raw/0123456789abcdef.xml',
      strToU8(
        '<w:r xmlns:r="urn:example:vendor"><w:drawing>' +
          '<a:blip r:embed="@image:media/vendor.png"/></w:drawing></w:r>',
      ),
    )
    expect(errors(entries).filter((issue) => issue.code === 'missing')).toEqual([])
  })

  it('"Example x=0123456789abcdef" opens, edits and saves through the encoder', () => {
    const entries = saying('Example x=0123456789abcdef and {x=fedcba9876543210}')
    expect(errors(entries)).toEqual([])
    const docx = unzipSync(gladdocToDocx(entries))
    const main = strFromU8(docx['word/document.xml']!)
    expect(main).toContain('Example x=0123456789abcdef')
    // an edit in Word, then the save
    docx['word/document.xml'] = strToU8(main.replace('Northwind', 'Southwind'))
    const saved = docxToGladdoc(zipSync(docx), { previous: entries })
    expect(text(saved.get('text/document.gdt'))).toContain('Example x=0123456789abcdef')
    expect(text(saved.get('text/document.gdt'))).toContain('Southwind')
    expect(saved.has('raw/0123456789abcdef.xml')).toBe(false)
    expect(errors(saved)).toEqual([])
  })

  it('a conflict-marker line in a note beside the package never refuses it', () => {
    const entries = new Map(docxToGladdoc(fixture('01-styles-headings.docx')))
    entries.set('notes.txt', strToU8('Summary\n=======\n'))
    expect(errors(entries)).toEqual([])
    // one in a file the reader reads still does
    const body = text(entries.get('text/document.gdt'))
    entries.set('text/document.gdt', strToU8(`${body}=======\n`))
    expect(errors(entries)).toContainEqual(expect.objectContaining({ code: 'conflict' }))
  })

  it('no source of the package scans text for media/, raw/ or x= with a pattern', () => {
    const src = new URL('../src/', import.meta.url)
    const literal = /\/((?:\\.|[^/\n\\])+)\/([a-z]*)/g
    const found: string[] = []
    for (const name of readdirSync(src).filter((file) => file.endsWith('.ts')))
      for (const [, body, flags] of readFileSync(new URL(name, src), 'utf8').matchAll(literal))
        if (
          /media\\\/|raw\\\/|x=|⟦x/.test(body!) &&
          (!body!.startsWith('^') || flags!.includes('g'))
        )
          found.push(`${name}: /${body}/${flags}`)
    // a name test of one entry (`/^raw\/…$/`) is no scan of text
    expect(found).toEqual([])
  })
})
