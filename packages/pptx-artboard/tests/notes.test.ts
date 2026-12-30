// SPDX-License-Identifier: Apache-2.0
// Speaker notes keep the formatting PowerPoint gave them (docs/spec/pptx-mapping.md, Notes).
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { describe, expect, it } from 'vitest'
import { createDocument } from '@gladoffice/artboard/model'
import { exportPptx, importPptx, savePptxOnto } from '../src/index'

const NOTES = 'ppt/notesSlides/notesSlide1.xml'
const DECK = resolve(import.meta.dirname, '../../../fixtures/slides/10-notes-sections-links.pptx')
const BODY =
  '<p:txBody><a:bodyPr><a:normAutofit/></a:bodyPr><a:lstStyle/>' +
  '<a:p><a:pPr lvl="1"/><a:r><a:rPr lang="en-GB" b="1"/><a:t>Welcome </a:t></a:r><a:r><a:rPr lang="en-GB"/><a:t>everybody</a:t></a:r></a:p>' +
  '<a:p><a:r><a:rPr lang="en-GB" i="1"/><a:t>Slowly,</a:t></a:r><a:br><a:rPr lang="en-GB"/></a:br><a:r><a:rPr lang="en-GB"/><a:t>then faster</a:t></a:r></a:p>' +
  '<a:p><a:endParaRPr lang="en-GB"/></a:p></p:txBody>'

async function open() {
  const zip = unzipSync(new Uint8Array(readFileSync(DECK)))
  zip[NOTES] = strToU8(
    strFromU8(zip[NOTES]!).replace(
      /(<p:ph\b[^>]*type="body"[\s\S]*?)<p:txBody>[\s\S]*?<\/p:txBody>/,
      (_all, head: string) => head + BODY,
    ),
  )
  const bytes = zipSync(zip)
  const { doc, source } = await importPptx(bytes)
  const base = { bytes, source, snapshot: structuredClone(doc) }
  const page = doc.pages.find((p) => p.notes?.startsWith('Welcome'))!
  const save = async () => strFromU8(unzipSync((await savePptxOnto(doc, base)).bytes)[NOTES]!)
  return { page, save }
}

describe('speaker notes', () => {
  it.each([
    ['hlinkClick', false],
    ['hlinkClick', true],
    ['hlinkMouseOver', false],
    ['hlinkMouseOver', true],
  ] as const)(
    'clearing linked speaker notes removes the private address from the file (%s, linked paragraph end %s)',
    async (kind, linkedEnd) => {
      const original = createDocument({ width: 1280, height: 720, name: 'Budget' })
      original.pages[0]!.notes = 'Review budget'
      const zip = unzipSync((await exportPptx(original)).bytes)
      const rels = 'ppt/notesSlides/_rels/notesSlide1.xml.rels'
      const url = 'https://internal.example/budget'
      const link = `<a:${kind} r:id="rId3"/>`
      zip[NOTES] = strToU8(
        strFromU8(zip[NOTES]!)
          .replace(/<a:rPr[^>]*\/>/, `<a:rPr>${link}</a:rPr>`)
          .replace(
            '</a:r></a:p>',
            linkedEnd ? `</a:r><a:endParaRPr>${link}</a:endParaRPr></a:p>` : '</a:r></a:p>',
          ),
      )
      zip[rels] = strToU8(
        strFromU8(zip[rels]!).replace(
          '</Relationships>',
          `<Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink" Target="${url}" TargetMode="External"/></Relationships>`,
        ),
      )
      const bytes = zipSync(zip)
      const { doc, source } = await importPptx(bytes)
      const snapshot = structuredClone(doc)
      expect(doc.pages[0]!.notes).toBe('Review budget')
      doc.pages[0]!.notes = ''
      const saved = unzipSync((await savePptxOnto(doc, { bytes, source, snapshot })).bytes)
      expect(strFromU8(saved[NOTES]!)).not.toContain('Review budget')
      expect(strFromU8(saved[NOTES]!)).not.toContain(kind)
      expect(strFromU8(saved[rels]!)).not.toContain(url)
    },
  )

  it('a soft break in the notes is a new line', async () => {
    expect((await open()).page.notes).toBe('Welcome everybody\nSlowly,\nthen faster')
  })

  it('a word typed into the notes keeps their formatting, breaks and language', async () => {
    const { page, save } = await open()
    page.notes = page.notes!.replace('everybody', 'you all').replace('faster', 'fast')
    expect(await save()).toContain(
      BODY.replace('everybody', 'you all').replace('then faster', 'then fast'),
    )
  })

  it('a line added to the notes leaves the others', async () => {
    const { page, save } = await open()
    page.notes = page.notes!.replace('\n', '\nPause\n')
    expect(await save()).toContain(
      BODY.replace(
        '<a:p><a:r><a:rPr lang="en-GB" i="1"/>',
        (next) =>
          `<a:p><a:pPr lvl="1"/><a:r><a:rPr lang="en-GB"/><a:t>Pause</a:t></a:r></a:p>${next}`,
      ),
    )
  })

  it('new notes name no language', async () => {
    const doc = createDocument({ width: 1280, height: 720, name: 'Notes' })
    doc.pages[0]!.notes = 'Hello\n\nthere'
    const notes = strFromU8(unzipSync((await exportPptx(doc)).bytes)[NOTES]!)
    expect(notes).toContain('<a:t>Hello</a:t>')
    expect(notes).not.toContain('lang=')
  })
})
