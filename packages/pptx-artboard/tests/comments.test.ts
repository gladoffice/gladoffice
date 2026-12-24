// SPDX-License-Identifier: Apache-2.0
// Comments (docs/spec/editors.md, Comments).
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { describe, expect, it } from 'vitest'
import { createDocument, createPage } from '@gladoffice/artboard/model'
import { getSlideComments, openPptx } from '@gladoffice/pptx-engine'
import { validatePptx, xmllintAvailable } from '../../../tools/ooxml-validate/validate-pptx.mjs'
import { exportPptx, importPptx, savePptxOnto, type PptxBase } from '../src/index'

const comment = (id: string, author: string, text: string, x: number, y: number) => ({
  id,
  author,
  text,
  at: '2026-10-01T09:30:00.000Z',
  x,
  y,
})

describe('comments', () => {
  it("the import report counts a slide's threaded comments of PowerPoint 365, and a save keeps them", async () => {
    const doc = createDocument({ width: 1920, height: 1080, name: 'Threads' })
    doc.pages = [createPage(), createPage()]
    const zip = unzipSync((await exportPptx(doc)).bytes)
    const part = 'ppt/comments/modernComment_100_0.xml'
    const cm = (id: string, replies: string) =>
      `<p188:cm id="{${id}}" authorId="{A}" created="2026-12-01T09:00:00.000">${replies}<p188:txBody><a:bodyPr/><a:p><a:r><a:t>Why?</a:t></a:r></a:p></p188:txBody></p188:cm>`
    const reply = '<p188:reply id="{R}" authorId="{A}" created="2026-12-01T10:00:00.000"/>'
    zip[part] = strToU8(
      `<p188:cmLst xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:p188="http://schemas.microsoft.com/office/powerpoint/2018/8/main">${cm('1', `<p188:replyLst>${reply}</p188:replyLst>`)}${cm('2', '')}</p188:cmLst>`,
    )
    const rels = 'ppt/slides/_rels/slide2.xml.rels'
    zip[rels] = strToU8(
      strFromU8(zip[rels]!).replace(
        '</Relationships>',
        '<Relationship Id="rId70" Type="http://schemas.microsoft.com/office/2018/10/relationships/comments" Target="../comments/modernComment_100_0.xml"/></Relationships>',
      ),
    )
    const bytes = zipSync(zip)
    const { doc: opened, report, source } = await importPptx(bytes)
    expect(report.items).toContainEqual({
      code: 'comment.threaded',
      severity: 'lost',
      slide: 1,
      count: 3,
    })
    expect(report.items.filter((i) => i.slide === 0 && i.code.startsWith('comment'))).toEqual([])
    const base: PptxBase = { bytes, source, snapshot: structuredClone(opened) }
    opened.pages[1]!.comments = [comment('c', 'Grace', 'a new one', 300, 300)]
    const saved = (await savePptxOnto(opened, base)).bytes
    expect(strFromU8(unzipSync(saved)[part]!)).toBe(strFromU8(zip[part]!))
    // the new comment is at its own place, not looked for in the threaded part
    expect((await importPptx(saved)).doc.pages[1]!.comments![0]).toMatchObject({ x: 300, y: 300 })
  })

  it('comments round-trip through PowerPoint', async () => {
    const doc = createDocument({ width: 1920, height: 1080, name: 'Comments' })
    doc.pages = [createPage(), createPage()]
    doc.pages[1]!.comments = [
      comment('a', 'Ada Lovelace', 'Check this number', 400, 200),
      comment('b', 'Grace Hopper', 'Line one\nline <two> & more', 1600, 900),
    ]
    const { bytes } = await exportPptx(doc)
    if (xmllintAvailable()) expect(await validatePptx(bytes)).toEqual([])
    const { doc: back } = await importPptx(bytes)
    expect(back.pages[0]!.comments).toBeUndefined()
    const got = back.pages[1]!.comments!
    expect(got.map((c) => [c.author, c.text, c.x, c.y, c.at])).toEqual([
      ['Ada Lovelace', 'Check this number', 400, 200, '2026-10-01T09:30:00.000Z'],
      ['Grace Hopper', 'Line one\nline <two> & more', 1600, 900, '2026-10-01T09:30:00.000Z'],
    ])
  })

  it('saving adds new comments, deletes removed ones and keeps the rest', async () => {
    const doc = createDocument({ width: 1920, height: 1080, name: 'Comments' })
    doc.pages = [createPage(), createPage()]
    doc.pages[0]!.comments = [
      comment('a', 'Ada', 'keep me', 100, 100),
      comment('b', 'Ada', 'delete me', 200, 100),
    ]
    const { bytes: original } = await exportPptx(doc)
    const { doc: opened, source } = await importPptx(original)
    const base: PptxBase = { bytes: original, source, snapshot: structuredClone(opened) }

    // unchanged: the comments part keeps its bytes
    const same = await savePptxOnto(opened, base)
    const part = (b: Uint8Array) =>
      Object.entries(unzipSync(b)).find(([n]) => /^ppt\/comments\//.test(n))![1]
    expect(strFromU8(part(same.bytes))).toBe(strFromU8(part(original)))

    const edited = structuredClone(opened)
    edited.pages[0]!.comments = [
      edited.pages[0]!.comments![0]!,
      comment('c', 'Grace', 'new one', 300, 300),
    ]
    edited.pages[1]!.comments = [comment('d', 'Grace', 'on slide two', 50, 60)]
    const saved = await savePptxOnto(edited, base)
    const deck = await openPptx(saved.bytes)
    const texts = (i: number) =>
      getSlideComments(deck.archive, deck.deck.slides[i]!.path).map((c) => c.text)
    expect(texts(0)).toEqual(['keep me', 'new one'])
    expect(texts(1)).toEqual(['on slide two'])

    // a page inserted after a commented slide starts without its comments
    const inserted = structuredClone(opened)
    inserted.pages.splice(1, 0, createPage())
    const withNew = await openPptx((await savePptxOnto(inserted, base)).bytes)
    expect(getSlideComments(withNew.archive, withNew.deck.slides[1]!.path)).toEqual([])

    // the refs the save hands back let the next save delete a comment it added
    const next = structuredClone(edited)
    next.pages[0]!.comments = [next.pages[0]!.comments![0]!]
    const again = await savePptxOnto(next, {
      bytes: saved.bytes,
      source: saved.source,
      snapshot: structuredClone(edited),
    })
    const deck2 = await openPptx(again.bytes)
    expect(getSlideComments(deck2.archive, deck2.deck.slides[0]!.path).map((c) => c.text)).toEqual([
      'keep me',
    ])
  })
})
