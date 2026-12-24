// SPDX-License-Identifier: Apache-2.0
// Equations in PowerPoint files (docs/spec/editors.md, Equations).
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { describe, expect, it } from 'vitest'
import {
  createDocument,
  createImage,
  createText,
  type ImageElement,
  type TextElement,
} from '@gladoffice/artboard/model'
import { validatePptx, xmllintAvailable } from '../../../tools/ooxml-validate/validate-pptx.mjs'
import { exportPptx, importPptx, savePptxOnto } from '../src/index'

const repo = resolve(import.meta.dirname, '../../..')
const png = `data:image/png;base64,${readFileSync(resolve(repo, 'apps/web/public/icon-192.png')).toString('base64')}`

describe('equations', () => {
  it('equations round-trip through PowerPoint as pictures with their LaTeX', async () => {
    const doc = createDocument({ width: 1920, height: 1080, name: 'Maths' })
    const latex = 'x = \\frac{-b \\pm \\sqrt{b^2 - 4ac}}{2a}'
    doc.pages[0]!.elements.push(
      createImage({ src: png, x: 100, y: 100, width: 400, height: 120, equation: latex }),
    )
    const { bytes } = await exportPptx(doc)
    if (xmllintAvailable()) expect(await validatePptx(bytes)).toEqual([])
    const xml = strFromU8(unzipSync(bytes)['ppt/slides/slide1.xml']!)
    expect(xml).toMatch(/name="Equation 1" descr="x = \\frac\{-b \\pm/)
    const { doc: back } = await importPptx(bytes)
    const el = back.pages[0]!.elements.find((e) => e.type === 'image') as ImageElement
    expect(el.equation).toBe(latex)
  })

  const SLIDE = 'ppt/slides/slide1.xml'
  const MATH =
    '<a14:m><m:oMathPara xmlns:m="http://schemas.openxmlformats.org/officeDocument/2006/math"><m:oMath><m:f><m:num><m:r><a:rPr lang="en-US" i="1"><a:latin typeface="Cambria Math"/></a:rPr><m:t>a</m:t></m:r></m:num><m:den><m:r><a:rPr lang="en-US" i="1"><a:latin typeface="Cambria Math"/></a:rPr><m:t>b</m:t></m:r></m:den></m:f></m:oMath></m:oMathPara></a14:m>'

  /** a deck whose text box holds `words` and an equation, as PowerPoint writes one: the box
   * itself, and a picture of it for readers without a14 */
  async function powerPointEquation(words: string) {
    const doc = createDocument({ width: 1920, height: 1080, name: 'Maths' })
    doc.pages[0]!.elements.push(
      createImage({ src: png, x: 900, y: 600, width: 100, height: 100 }),
      createText({ text: 'WORDS', x: 100, y: 100, width: 400, height: 120 }),
    )
    const zip = unzipSync((await exportPptx(doc)).bytes)
    const xml = strFromU8(zip[SLIDE]!)
    const rId = /<a:blip r:embed="([^"]+)"/.exec(xml)![1]!
    const box = /<p:sp>(?:(?!<\/p:sp>)[\s\S])*WORDS[\s\S]*?<\/p:sp>/.exec(xml)![0]
    const run = /<a:r>(?:(?!<\/a:r>)[\s\S])*WORDS<\/a:t><\/a:r>/.exec(box)![0]
    const choice = box.replace(run, () => (words ? run.replace('WORDS', words) : '') + MATH)
    const fallback = box
      .replace(run, '<a:r><a:rPr lang="en-US"/><a:t> </a:t></a:r>')
      .replace(
        /<\/p:spPr>/,
        `<a:blipFill><a:blip r:embed="${rId}"/><a:stretch><a:fillRect l="-10000" r="-15000"/></a:stretch></a:blipFill></p:spPr>`,
      )
    zip[SLIDE] = strToU8(
      xml.replace(
        box,
        () =>
          `<mc:AlternateContent xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006"><mc:Choice xmlns:a14="http://schemas.microsoft.com/office/drawing/2010/main" Requires="a14">${choice}</mc:Choice><mc:Fallback>${fallback}</mc:Fallback></mc:AlternateContent>`,
      ),
    )
    const bytes = zipSync(zip)
    const imported = await importPptx(bytes)
    const base = { bytes, source: imported.source, snapshot: structuredClone(imported.doc) }
    const saved = async () =>
      strFromU8(unzipSync((await savePptxOnto(imported.doc, base)).bytes)[SLIDE]!)
    return { ...imported, el: imported.doc.pages[0]!.elements[1]!, saved }
  }

  it('a box with nothing but an equation shows PowerPoint’s picture of it, and moved it stays the equation', async () => {
    const { el, report, saved } = await powerPointEquation('')
    expect(el.type).toBe('image')
    expect((el as ImageElement).src).toMatch(/^data:image\/png/)
    // the picture stands out of the box by a tenth and by 15 %: that much of it is cut
    expect((el as ImageElement).stretch?.l).toBeCloseTo(0.08, 3)
    expect((el as ImageElement).stretch?.r).toBeCloseTo(0.12, 3)
    expect(report.compat).toEqual([])
    el.x += 50
    const xml = await saved()
    expect(xml).toContain(MATH)
    expect(xml.match(/<a:off x="952500" y="635000"\/>/g)).toHaveLength(2)
  })

  it('a box with words and an equation is text, and typing into it keeps the equation', async () => {
    const { el, saved } = await powerPointEquation('Half of it: ')
    expect(el.type).toBe('text')
    expect((el as TextElement).text).toBe('Half of it: a/b')
    const run = (el as TextElement).paragraphs![0]!.runs[0]!
    run.text = 'A third of it: '
    ;(el as TextElement).text = 'A third of it: a/b'
    const typed = await saved()
    expect(typed).toContain(MATH)
    expect(typed).toContain('<a:t>A third of it: </a:t>')
  })
})
