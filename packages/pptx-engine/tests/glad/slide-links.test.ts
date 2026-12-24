// SPDX-License-Identifier: Apache-2.0
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { expect, it } from 'vitest'
import { deleteSlide, openPptx, savePptx } from '../../src/glad'
import { relsPathFor, resolveTarget } from '../../src/zip'

const here = dirname(fileURLToPath(import.meta.url))

it('removes the links to the slide from SmartArt and its place in the outline view', async () => {
  const opened = await openPptx(
    readFileSync(join(here, '../../../../fixtures/slides/06-smartart.pptx')),
  )
  const { archive, deck } = opened
  const R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
  const text = (path: string) => archive.readText(path) ?? ''
  const write = (path: string, xml: string) => archive.entries.set(path, Buffer.from(xml))
  const victim = deck.slides.length - 1
  const name = deck.slides[victim]!.path.slice('ppt/'.length)
  const link = (part: string, target: string) =>
    write(
      relsPathFor(part),
      `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${R}/slide" Target="${target}"/></Relationships>`,
    )
  const diagrams = ['ppt/diagrams/data1.xml', 'ppt/diagrams/drawing1.xml']
  const words = (part: string) => [...text(part).matchAll(/<a:t>([^<]*)/g)].map((m) => m[1])
  const before = diagrams.map(words)
  for (const part of diagrams) {
    link(part, `../${name}`)
    write(
      part,
      text(part).replace(
        /<a:rPr\b([^>]*?)(\/>|>)/,
        (_all, attrs: string, end: string) =>
          `<a:rPr${attrs}><a:hlinkClick xmlns:r="${R}" r:id="rId1" action="ppaction://hlinksldjump"/>${end === '/>' ? '</a:rPr>' : ''}`,
      ),
    )
    expect(text(part)).toContain('hlinksldjump')
  }
  link('ppt/viewProps.xml', name)
  write(
    'ppt/viewProps.xml',
    `<p:viewPr xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:r="${R}"><p:outlineViewPr><p:cViewPr/><p:sldLst><p:sld r:id="rId1" collapse="1"/></p:sldLst></p:outlineViewPr></p:viewPr>`,
  )
  expect(deleteSlide(opened, victim)).toBe(true)
  for (const part of [...diagrams, 'ppt/viewProps.xml']) {
    expect([...archive.readRels(part).values()], part).toEqual([])
    expect(text(part), part).not.toMatch(/hlinksldjump|r:id="rId1"/)
  }
  expect(diagrams.map(words)).toEqual(before)
})

// relationships that name a part the package has not got make PowerPoint repair the file
it('removes what pointed at the slide elsewhere, and keeps its text, shapes and pictures', async () => {
  const opened = await openPptx(
    readFileSync(join(here, '../../../../fixtures/slides/10-notes-sections-links.pptx')),
  )
  const { archive, deck } = opened
  const text = (path: string) => archive.readText(path) ?? ''
  const write = (path: string, xml: string) => archive.entries.set(path, Buffer.from(xml))
  const agenda = deck.slides[1]!.path
  const victim = deck.slides[4]!.path
  const notes = 'ppt/notesSlides/notesSlide1.xml'
  const jump = (kind: string, rid: string) =>
    `<a:${kind} xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" r:id="${rid}" action="ppaction://hlinksldjump"/>`
  const rid = /Id="(rId\d+)"[^>]*Target="slide5\.xml"/.exec(text(relsPathFor(agenda)))![1]!
  const zoom =
    '<mc:AlternateContent xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006">' +
    '<mc:Choice xmlns:pslz="http://schemas.microsoft.com/office/powerpoint/2016/slidezoom" Requires="pslz">' +
    '<p:graphicFrame><p:nvGraphicFramePr><p:cNvPr id="90" name="Zoom"/><p:cNvGraphicFramePr/><p:nvPr/></p:nvGraphicFramePr>' +
    '<p:xfrm><a:off x="1" y="1"/><a:ext cx="9" cy="9"/></p:xfrm><a:graphic><a:graphicData uri="http://schemas.microsoft.com/office/powerpoint/2016/slidezoom">' +
    '<pslz:sldZm><pslz:sldZmObj sldId="260" cId="0"/></pslz:sldZm></a:graphicData></a:graphic></p:graphicFrame></mc:Choice>' +
    `<mc:Fallback><p:pic><p:nvPicPr><p:cNvPr id="90" name="Zoom">${jump('hlinkClick', rid)}</p:cNvPr><p:cNvPicPr/><p:nvPr/></p:nvPicPr>` +
    '<p:blipFill><a:blip r:embed="rId8"/></p:blipFill><p:spPr><a:xfrm><a:off x="1" y="1"/><a:ext cx="9" cy="9"/></a:xfrm></p:spPr></p:pic></mc:Fallback></mc:AlternateContent>'
  write(
    agenda,
    text(agenda)
      .replace(/(<p:cNvPr id="2"[^>]*)\/>/, `$1>${jump('hlinkHover', rid)}</p:cNvPr>`)
      .replace('</p:spTree>', () => `${zoom}</p:spTree>`),
  )
  write(
    relsPathFor(notes),
    text(relsPathFor(notes)).replace(
      '</Relationships>',
      '<Relationship Id="rId77" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide" Target="../slides/slide5.xml"/></Relationships>',
    ),
  )
  write(notes, text(notes).replace('<a:r>', `<a:r><a:rPr>${jump('hlinkClick', 'rId77')}</a:rPr>`))
  write(
    'ppt/presentation.xml',
    text('ppt/presentation.xml').replace(
      /(<p:notesSz [^>]*>)/,
      '$1<p:custShowLst><p:custShow name="Short" id="0"><p:sldLst><p:sld r:id="rId7"/><p:sld r:id="rId12"/></p:sldLst></p:custShow></p:custShowLst>',
    ),
  )
  const linked = await openPptx(await savePptx(opened))
  expect(linked.archive.readText(agenda)).toContain('hlinkHover')
  expect(linked.archive.readText(notes)).toContain('rId77')

  expect(deleteSlide(linked, 4)).toBe(true)
  const back = await openPptx(await savePptx(linked))
  for (const part of back.archive.entries.keys())
    for (const rel of back.archive.readRels(part).values())
      if (rel.targetMode !== 'External')
        expect(back.archive.has(resolveTarget(part, rel.target)), `${part}: ${rel.target}`).toBe(
          true,
        )
  const xml = back.archive.readText(agenda)!
  const words = (x: string) => [...x.matchAll(/<a:t>([^<]*)/g)].map((m) => m[1])
  expect(words(xml)).toEqual(words(text(agenda)))
  expect(xml).not.toMatch(new RegExp(`hlinkHover|sldZm|AlternateContent|"${rid}"`))
  expect(xml).toContain('name="Zoom"')
  // the agenda's links to the other slides and to the web stay
  expect(xml.match(/<a:hlinkClick\b/g)).toHaveLength(5)
  expect(back.archive.readText(notes)).not.toContain('rId77')
  const pres = back.archive.readText('ppt/presentation.xml')!
  expect(pres).toContain('<p:sldLst><p:sld r:id="rId7"/></p:sldLst>')
  expect(pres).not.toContain('id="260"')
  expect(back.archive.entries.has(victim)).toBe(false)
})
