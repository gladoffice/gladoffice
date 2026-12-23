// SPDX-License-Identifier: Apache-2.0
/**
 * Display and inline OMML (docs/spec/docs-word-fidelity.md, section 6; corpus tdf130907,
 * WC023-Table-4-Row-Image-After-Delete-1-Row).
 */
import { describe, expect, it } from 'vitest'
import { parseDocx, saveDocx } from '../src/index'
import { buildDocx } from './helpers/build-docx'

const OMATH = '<m:oMath><m:r><m:t>A=πr</m:t></m:r></m:oMath>'
const mathPara = (jc?: string) =>
  `<w:p><m:oMathPara>${jc ? `<m:oMathParaPr><m:jc m:val="${jc}"/></m:oMathParaPr>` : ''}${OMATH}</m:oMathPara></w:p>`

describe('OMML display and inline equations', () => {
  it("oMathPara jc sets the display equation's alignment", async () => {
    const jcs = ['left', 'right', 'center', 'centerGroup', undefined]
    const parsed = await parseDocx(await buildDocx({ bodyXml: jcs.map(mathPara).join('') }))
    const aligns = parsed.blocks
      .filter((b) => b.formulaDisplay)
      .map((b) => b.formulaDisplay!.align ?? 'center')
    expect(aligns).toEqual(['left', 'right', 'center', 'center', 'center'])
  })

  it('a bare oMath next to text in its paragraph is an inline run', async () => {
    const parsed = await parseDocx(
      await buildDocx({
        bodyXml: `<w:p>${OMATH}<w:r><w:t xml:space="preserve"> </w:t></w:r></w:p>`,
      }),
    )
    const block = parsed.blocks[0]
    expect(block.type).toBe('paragraph')
    expect(block.formulaDisplay).toBeUndefined()
    expect(block.runs?.find((r) => r.math)?.math?.omml).toBe(OMATH)
  })

  it('text beside a display equation stays in its paragraph, and an edit keeps both', async () => {
    const bytes = await buildDocx({
      bodyXml:
        '<w:p><w:r><w:t>The area is</w:t><w:br/></w:r>' +
        `<m:oMathPara>${OMATH}</m:oMathPara><w:r><w:t>as shown.</w:t></w:r></w:p>`,
    })
    const parsed = await parseDocx(bytes)
    const block = parsed.blocks[0]
    expect(block.type).toBe('paragraph')
    expect(block.runs!.map((r) => r.text).join('')).toBe('The area is\nA=πras shown.')
    const display = `<m:oMathPara>${OMATH}</m:oMathPara>`
    expect(block.runs!.find((r) => r.math)?.math?.omml).toBe(display)
    const runs = block.runs!.map((r) => (r.text === 'as shown.' ? { ...r, text: 'as drawn.' } : r))
    const saved = await saveDocx(parsed, [
      { kind: 'generated', block: { type: 'paragraph', runs } },
    ])
    const again = (await parseDocx(saved)).blocks[0]
    expect(again.runs!.map((r) => r.text).join('')).toBe('The area is\nA=πras drawn.')
    expect(again.runs!.find((r) => r.math)?.math?.omml).toBe(display)
  })

  it('several display equations beside text keep a wrapper each', async () => {
    const pr = '<m:oMathParaPr><m:jc m:val="left"/></m:oMathParaPr>'
    const parsed = await parseDocx(
      await buildDocx({
        bodyXml:
          `<w:p><w:r><w:t>Both:</w:t></w:r><m:oMathPara>${pr}${OMATH}${OMATH}</m:oMathPara>` +
          `<w:r><w:t>and</w:t></w:r>${OMATH}</w:p>`,
      }),
    )
    const math = parsed.blocks[0].runs!.flatMap((r) => (r.math ? [r.math.omml] : []))
    const display = `<m:oMathPara>${pr}${OMATH}</m:oMathPara>`
    expect(math).toEqual([display, display, OMATH])
  })

  it('a display equation inside a table cell is kept', async () => {
    const parsed = await parseDocx(
      await buildDocx({
        bodyXml:
          '<w:tbl><w:tblGrid><w:gridCol w:w="3000"/></w:tblGrid><w:tr><w:tc>' +
          `${mathPara()}</w:tc></w:tr></w:tbl><w:p/>`,
      }),
    )
    const cell = parsed.blocks[0].table!.rows[0][0]
    const runs = cell.richParas?.[0]?.runs ?? []
    expect(runs.find((r) => r.math)?.math?.omml).toBe(`<m:oMathPara>${OMATH}</m:oMathPara>`)
    // Word centres a display equation (centerGroup) in its cell
    expect(cell.richParas?.[0]?.align).toBe('center')
  })

  it('an opened display equation reads no LaTeX', async () => {
    const parsed = await parseDocx(await buildDocx({ bodyXml: mathPara() }))
    const formula = parsed.blocks[0].formulaDisplay!
    // the LaTeX is read from the OMML on demand (docs/spec/equations.md, 2)
    expect(formula.omml).toBe(OMATH)
    expect(formula.latex).toBeUndefined()
  })

  it("a display equation takes its paragraph style's size", async () => {
    const big =
      '<w:style w:type="paragraph" w:styleId="Big"><w:name w:val="Big"/>' +
      '<w:rPr><w:sz w:val="36"/></w:rPr></w:style>'
    const parsed = await parseDocx(
      await buildDocx({
        extraStylesXml: big,
        bodyXml:
          `<w:p><w:pPr><w:pStyle w:val="Big"/></w:pPr><m:oMathPara>${OMATH}</m:oMathPara></w:p>` +
          mathPara(),
      }),
    )
    const sizes = parsed.blocks.map((b) => b.formulaDisplay?.sizeHalfPoints)
    // Big's 18 pt, then Normal's (the test styles' default)
    expect(sizes[0]).toBe(36)
    expect(sizes[1]).toBeGreaterThan(0)
    expect(sizes[1]).not.toBe(36)
  })
})
