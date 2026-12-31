// SPDX-License-Identifier: Apache-2.0
// Comments (docs/spec/editors.md, Comments).
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { describe, expect, it } from 'vitest'
import { createDocument, createPage, createShape } from '@gladoffice/artboard/model'
import { getSlideComments, openPptx } from '@gladoffice/pptx-engine'
import { validatePptx, xmllintAvailable } from '../../../tools/ooxml-validate/validate-pptx.mjs'
import { readGlad, writeGlad } from '@gladoffice/artboard/export/glad-package'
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
  it('threads of PowerPoint 365 open read-only, and a save keeps their part', async () => {
    const doc = createDocument({ width: 1920, height: 1080, name: 'Threads' })
    doc.pages = [createPage(), createPage()]
    doc.pages[1]!.elements = [createShape({ x: 400, y: 200, width: 300, height: 100 })]
    const zip = unzipSync((await exportPptx(doc)).bytes)
    const part = 'ppt/comments/modernComment_100_0.xml'
    const spid = /<p:sp>[\s\S]*?<p:cNvPr id="(\d+)"/.exec(
      strFromU8(zip['ppt/slides/slide2.xml']!),
    )![1]
    const body = (...lines: string[]) =>
      `<p188:txBody><a:bodyPr/>${lines.map((l) => `<a:p><a:r><a:t>${l}</a:t></a:r></a:p>`).join('')}</p188:txBody>`
    const cm = (id: string, status: string, inner: string) =>
      `<p188:cm id="{${id}}" authorId="{A}"${status} created="2026-12-01T09:00:00.000">${inner}</p188:cm>`
    const reply = `<p188:reply id="{R}" authorId="{b}" created="2026-12-01T10:00:00.000">${body('Because')}</p188:reply>`
    const onShape = `<ac:deMkLst><pc:sldMk cId="1" sldId="257"/><ac:spMk id="${spid}" creationId="{0}"/></ac:deMkLst><p188:pos x="63500" y="31750"/>`
    zip['ppt/authors.xml'] = strToU8(
      '<p188:authorLst><p188:author id="{A}" name="Ada &amp; Co" userId="a"/><p188:author id="{B}" name="Bo" userId="b"/></p188:authorLst>',
    )
    zip[part] = strToU8(
      `<p188:cmLst xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:p188="http://schemas.microsoft.com/office/powerpoint/2018/8/main">${cm('1', ' status="resolved"', `${onShape}<p188:replyLst>${reply}</p188:replyLst>${body('Why?', 'a &lt; b')}`)}${cm('2', '', body('Two'))}</p188:cmLst>`,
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
    expect(report.items.filter((i) => i.code.startsWith('comment'))).toEqual([])
    expect(opened.pages[0]!.comments).toBeUndefined()
    const threads = opened.pages[1]!.comments!
    const [root, answer, two] = threads
    const at = '2026-12-01T09:00:00.000'
    expect(threads).toHaveLength(3)
    // 63,500 and 31,750 EMU from the shape's corner
    expect(root).toMatchObject({ author: 'Ada & Co', text: 'Why?\na < b', at, x: 410, y: 205 })
    expect(root).toMatchObject({ resolved: true, readOnly: true })
    expect(answer).toMatchObject({
      author: 'Bo',
      text: 'Because',
      parent: root!.id,
      readOnly: true,
    })
    expect(two).toMatchObject({ text: 'Two', readOnly: true })
    expect(two!.resolved).toBeUndefined()

    const base: PptxBase = { bytes, source, snapshot: structuredClone(opened) }
    opened.pages[1]!.comments = [...threads, comment('c', 'Grace', 'a new one', 300, 300)]
    const saved = (await savePptxOnto(opened, base)).bytes
    expect(strFromU8(unzipSync(saved)[part]!)).toBe(strFromU8(zip[part]!))
    // the new comment is at its own place, and no thread is written a second time
    const again = (await importPptx(saved)).doc.pages[1]!.comments!
    expect(again).toHaveLength(4)
    expect(again[0]).toMatchObject({ text: 'a new one', x: 300, y: 300 })

    // the slide deleted, its part goes; brought back after that save, its words are written again
    const without = { ...opened, pages: [opened.pages[0]!] }
    const gone = await savePptxOnto(without, base)
    expect(unzipSync(gone.bytes)[part]).toBeUndefined()
    const back = await savePptxOnto(opened, {
      bytes: gone.bytes,
      source: gone.source,
      snapshot: structuredClone(without),
    })
    const words = (await importPptx(back.bytes)).doc.pages[1]!.comments!.map((c) => c.text)
    expect(words).toEqual(['Why?\na < b', 'Because', 'Two', 'a new one'])

    // a .glad has no part of PowerPoint's: there they are ordinary comments
    const glad = await readGlad(await writeGlad(opened))
    expect(glad.pages[1]!.comments).toHaveLength(4)
    expect(glad.pages[1]!.comments!.some((c) => 'readOnly' in c)).toBe(false)
  })

  it('a slide brought back after a save has its own thread, not that of one that looks like it', async () => {
    const doc = createDocument({ width: 1920, height: 1080, name: 'Alike' })
    const box = (x: number) => createShape({ x, y: 200, width: 300, height: 100 })
    doc.pages = [
      { ...createPage(), elements: [box(100)] },
      { ...createPage(), elements: [box(900)] },
    ]
    const zip = unzipSync((await exportPptx(doc)).bytes)
    for (const n of [1, 2]) {
      zip[`ppt/comments/modernComment_${n}.xml`] = strToU8(
        `<p188:cmLst><p188:cm id="{${n}}" authorId="{A}" created="2026-12-01T09:00:00"><p188:txBody><a:p><a:r><a:t>On ${n}</a:t></a:r></a:p></p188:txBody></p188:cm></p188:cmLst>`,
      )
      const rels = `ppt/slides/_rels/slide${n}.xml.rels`
      zip[rels] = strToU8(
        strFromU8(zip[rels]!).replace(
          '</Relationships>',
          `<Relationship Id="rId70" Type="http://schemas.microsoft.com/office/2018/10/relationships/comments" Target="../comments/modernComment_${n}.xml"/></Relationships>`,
        ),
      )
    }
    const bytes = zipSync(zip)
    const { doc: opened, source } = await importPptx(bytes)
    const without = { ...opened, pages: [opened.pages[0]!] }
    const base = { bytes, source, snapshot: structuredClone(opened) }
    const gone = await savePptxOnto(without, base)
    const back = await savePptxOnto(opened, {
      bytes: gone.bytes,
      source: gone.source,
      snapshot: structuredClone(without),
    })
    const { pages } = (await importPptx(back.bytes)).doc
    expect(pages.map((p) => p.comments!.map((c) => c.text))).toEqual([['On 1'], ['On 2']])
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
