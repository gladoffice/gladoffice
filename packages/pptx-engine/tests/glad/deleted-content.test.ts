// SPDX-License-Identifier: Apache-2.0
// What is deleted from a deck is in no part of the saved file, a chart's workbook included.
import { readFileSync } from 'node:fs'
import JSZip from 'jszip'
import PptxGenJS from 'pptxgenjs'
import { describe, expect, it } from 'vitest'
import {
  addSlideComment,
  deleteSlide,
  deleteSlideComment,
  editChartElement,
  getSlideComments,
  markChartEditable,
  openPptx,
  savePptx,
} from '../../src/glad'

/** the parts of a package that hold `text`, those of a package inside it too */
async function holders(bytes: Uint8Array, text: string, at = ''): Promise<string[]> {
  const out: string[] = []
  for (const file of Object.values((await JSZip.loadAsync(bytes)).files)) {
    if (file.dir) continue
    const part = await file.async('uint8array')
    if (Buffer.from(part).includes(text)) out.push(at + file.name)
    if (part[0] === 0x50 && part[1] === 0x4b)
      out.push(...(await holders(part, text, `${at}${file.name}/`)))
  }
  return out
}

describe('deleted content', () => {
  it('a chart made elsewhere loses its old figures and names from its workbook too when its data changes', async () => {
    const pres = new PptxGenJS()
    const old = [
      { name: 'Secret salaries', labels: ['Person A', 'Person B'], values: [987654, 123] },
    ]
    pres.addSlide().addChart('bar', old, { x: 1, y: 1, w: 6, h: 4 })
    const made = (await pres.write({ outputType: 'uint8array' })) as Uint8Array
    const words = ['987654', 'Secret salaries', 'Person A']
    for (const word of words)
      expect((await holders(made, word)).filter((p) => p.includes('.xlsx/'))).not.toEqual([])

    const opened = await openPptx(made)
    const slide = opened.deck.slides[0]!
    const chart = slide.elements.find((e) => e.type === 'chart')!
    markChartEditable(slide, chart.id)
    const patch = { categories: ['Q1', 'Q2'], series: [{ name: 'Sales', values: [41, 42] }] }
    expect(editChartElement(opened, 0, chart.id, patch)).toBe(true)
    const saved = await savePptx(opened)
    for (const word of words) expect(await holders(saved, word)).toEqual([])
    const books = Object.keys((await JSZip.loadAsync(saved)).files).filter((p) =>
      /embeddings\/./.test(p),
    )
    expect(books).toHaveLength(1)
  })

  const standard = () =>
    openPptx(readFileSync(new URL('../fixtures/01_standard_business.pptx', import.meta.url)))

  it('an author goes with the last comment of theirs, and the others stay', async () => {
    const opened = await standard()
    const gone = addSlideComment(opened, 0, { author: 'Ann Gone', text: 'One' })!
    const last = addSlideComment(opened, 1, { author: 'Ann Gone', text: 'Two' })!
    addSlideComment(opened, 0, { author: 'Bob Stays', text: 'Three' })
    expect(deleteSlideComment(opened, 0, gone)).toBe(true)
    expect(getSlideComments(opened.archive, opened.deck.slides[1]!.path)[0]!.author).toBe(
      'Ann Gone',
    )
    expect(deleteSlideComment(opened, 1, last)).toBe(true)
    const saved = await savePptx(opened)
    expect(await holders(saved, 'Ann Gone')).toEqual([])
    const [bob] = getSlideComments(opened.archive, opened.deck.slides[0]!.path)
    expect(bob).toMatchObject({ author: 'Bob Stays', text: 'Three' })
  })

  it("a deleted slide takes the authors only its comments had, PowerPoint 365's too", async () => {
    const opened = await standard()
    const { archive, deck } = opened
    const put = (path: string, xml: string) => archive.entries.set(path, Buffer.from(xml))
    addSlideComment(opened, 1, { author: 'Ann Gone', text: 'One' })
    const author = (id: string, name: string) =>
      `<p188:author id="${id}" name="${name}" userId="${name}@example.com" providerId="AD"><p188:extLst/></p188:author>`
    put(
      'ppt/authors.xml',
      `<p188:authorLst xmlns:p188="x">${author('{A}', 'Cat Gone')}${author('{B}', 'Dan Stays')}</p188:authorLst>`,
    )
    for (const [i, id] of [
      [0, '{B}'],
      [1, '{A}'],
    ] as const) {
      put(
        `ppt/comments/modernComment_${i}.xml`,
        `<p188:cmLst xmlns:p188="x"><p188:cm id="{1}" authorId="${id}"/></p188:cmLst>`,
      )
      const rels = deck.slides[i]!.path.replace(/([^/]+)$/, '_rels/$1.rels')
      put(
        rels,
        archive
          .readText(rels)!
          .replace(
            '</Relationships>',
            () =>
              `<Relationship Id="rIdM" Type="http://schemas.microsoft.com/office/2018/10/relationships/comments" Target="../comments/modernComment_${i}.xml"/></Relationships>`,
          ),
      )
    }
    // named only by a like, a reaction or a task of a comment that stays
    const more = ['{1C}', '{1D}', '{1E}']
    put(
      'ppt/authors.xml',
      archive
        .readText('ppt/authors.xml')!
        .replace(
          '</p188:authorLst>',
          () => more.map((id) => author(id, `Fan ${id}`)).join('') + '</p188:authorLst>',
        ),
    )
    put(
      'ppt/comments/modernComment_0.xml',
      `<p188:cmLst xmlns:p188="x"><p188:cm id="{1}" authorId="{B}" likes="{1c} {9}" assignedTo="{1D}"><p223:rxn xmlns:p223="y"><p223:instance authorId="{1E}"/></p223:rxn></p188:cm></p188:cmLst>`,
    )
    expect(deleteSlide(opened, 1)).toBe(true)
    for (const id of more) expect(archive.readText('ppt/authors.xml')).toContain(`name="Fan ${id}"`)
    const saved = await savePptx(opened)
    expect(await holders(saved, 'Gone')).toEqual([])
    expect(await holders(saved, 'Dan Stays')).toEqual(['ppt/authors.xml'])
  })
})
