// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
/**
 * Header/footer strips size their lines by their runs (Word), shrink-only:
 * an all-8pt header measured at the 10.5pt strip strut pushed the body top
 * ~1px and cost every two-column page of SAS prod_043 its 42nd grid row.
 */
import { describe, expect, it } from 'vitest'
import {
  hfDeclaredStrutPt,
  hfParaLineHeightCss,
  makeGapHfEl,
} from '@gladoffice/docs-core/editor/hf-dom'

const p = (runs: object[]) => ({ runs }) as never

describe('hfDeclaredStrutPt', () => {
  it('largest declared size when every text run declares one', () => {
    expect(hfDeclaredStrutPt([p([{ text: '学会誌', sizeHalfPoints: 16 }])])).toBe(8)
    expect(
      hfDeclaredStrutPt([
        p([
          { text: 'a', sizeHalfPoints: 16 },
          { text: 'b', sizeHalfPoints: 18 },
        ]),
      ]),
    ).toBe(9)
  })

  it('a text run without a size inherits the strip base (null)', () => {
    expect(hfDeclaredStrutPt([p([{ text: 'a', sizeHalfPoints: 16 }, { text: 'b' }])])).toBe(null)
  })

  it('whitespace-only runs never veto and only size empty paragraphs', () => {
    expect(hfDeclaredStrutPt([p([{ text: ' ' }, { text: 'x', sizeHalfPoints: 16 }])])).toBe(8)
    expect(hfDeclaredStrutPt([p([{ text: ' ', sizeHalfPoints: 24 }])])).toBe(12)
    expect(
      hfDeclaredStrutPt([
        p([
          { text: ' ', sizeHalfPoints: 24 },
          { text: 'x', sizeHalfPoints: 16 },
        ]),
      ]),
    ).toBe(8)
  })

  it('empty part yields null', () => {
    expect(hfDeclaredStrutPt([])).toBe(null)
    expect(hfDeclaredStrutPt([p([])])).toBe(null)
  })
})

describe('makeGapHfEl strip strut', () => {
  it('shrinks the strip font to the declared run size (shrink-only via min())', () => {
    const el = makeGapHfEl({
      kind: 'header',
      value: { text: '', paras: [p([{ text: '学会誌', sizeHalfPoints: 16 }])] } as never,
      pageNo: 1,
      pageTotal: 1,
    })
    expect(el.style.fontSize).toBe('min(8pt, var(--hf-default-fs, 10.5pt))')
  })

  // Rec2015_018's footer: bold 7 pt by its style alone
  it("a line's runs are drawn with what its style gives and they do not say", () => {
    const styleRun = { sizeHalfPoints: 14, bold: true, font: 'Arial', fontAscii: 'Arial' }
    const el = makeGapHfEl({
      kind: 'footer',
      value: {
        text: '',
        paras: [
          { styleRun, runs: [{ text: 'Mapping' }, { text: 'v', bold: false, sizeHalfPoints: 20 }] },
          { runs: [], cells: [{ paras: [[{ text: 'cell' }]], paraProps: [{ styleRun }] }] },
        ],
      } as never,
      pageNo: 1,
      pageTotal: 1,
    })
    const [first, second, cell] = [...el.querySelectorAll<HTMLElement>('span')].map((s) => s.style)
    expect([first.fontWeight, first.fontSize]).toEqual(['600', '7pt'])
    expect(first.fontFamily).toContain('Arial')
    expect([second.fontWeight, second.fontSize]).toEqual(['normal', '10pt'])
    expect([cell.fontWeight, cell.fontSize]).toEqual(['600', '7pt'])
  })

  // FDO78292: four 10 pt lines under a 20 pt one are 12.2 pt apart in Word's PDF
  it('a paragraph whose runs all declare a smaller size takes it', () => {
    const el = makeGapHfEl({
      kind: 'footer',
      value: {
        text: '',
        paras: [
          p([{ text: 'U.S. Department of the Interior', sizeHalfPoints: 20 }]),
          p([{ text: 'If you require assistance', sizeHalfPoints: 40 }]),
        ],
      } as never,
      pageNo: 1,
      pageTotal: 1,
    })
    const [small, large] = el.querySelectorAll<HTMLElement>('.page-hf-para')
    expect(small.style.fontSize).toBe('min(10pt, var(--hf-default-fs, 10.5pt))')
    // the strip base already follows the largest paragraph
    expect(el.style.fontSize).toBe('min(20pt, var(--hf-default-fs, 10.5pt))')
    expect(large.style.fontSize).toBe('')
  })

  it('a paragraph with an inheriting run keeps the strip base', () => {
    const el = makeGapHfEl({
      kind: 'footer',
      value: {
        text: '',
        paras: [p([{ text: 'a', sizeHalfPoints: 20 }, { text: 'b' }])],
      } as never,
      pageNo: 1,
      pageTotal: 1,
    })
    expect(el.querySelector<HTMLElement>('.page-hf-para')!.style.fontSize).toBe('')
  })

  it('leaves the strip base when a run inherits its size', () => {
    const el = makeGapHfEl({
      kind: 'header',
      value: { text: '', paras: [p([{ text: '学会誌' }])] } as never,
      pageNo: 1,
      pageTotal: 1,
    })
    expect(el.style.fontSize).toBe('')
  })
})

describe('strip paragraph line spacing', () => {
  it('maps the style-resolved w:spacing to a plain factor multiple or a fixed height', () => {
    expect(hfParaLineHeightCss({ lineRule: 'auto', lineRawTwips: 240, lineSpacing: 1 })).toBe(
      'calc(var(--doc-line-factor,1.2) * 1)',
    )
    expect(hfParaLineHeightCss({ lineRule: 'auto', lineRawTwips: 324 })).toBe(
      'calc(var(--doc-line-factor,1.2) * 1.35)',
    )
    expect(hfParaLineHeightCss({ lineRule: 'exact', lineRawTwips: 360 })).toBe('18.0pt')
    expect(hfParaLineHeightCss({})).toBe(null)
  })

  it('sets the paragraph line-height so the probe measures a single 8pt line', () => {
    const el = makeGapHfEl({
      kind: 'header',
      value: {
        text: '',
        paras: [
          {
            lineRule: 'auto',
            lineRawTwips: 240,
            lineSpacing: 1,
            runs: [{ text: 'Header', sizeHalfPoints: 16 }],
          },
          { runs: [{ text: 'Second', sizeHalfPoints: 16 }] },
        ],
      } as never,
      pageNo: 1,
      pageTotal: 1,
    })
    const paras = el.querySelectorAll<HTMLElement>('.page-hf-para')
    expect(paras[0].style.lineHeight).toBe('calc(var(--doc-line-factor,1.2) * 1)')
    expect(paras[1].style.lineHeight).toBe('')
  })
})

describe('makeGapHfEl blank paragraph size', () => {
  it('sizes a run-less paragraph line by its mark / style size', () => {
    const el = makeGapHfEl({
      kind: 'header',
      value: {
        text: '',
        paras: [{ runs: [] }, { runs: [], emptyRunSizeHalfPoints: 24 }] as never,
      },
      pageNo: 1,
      pageTotal: 1,
    })
    const paras = el.querySelectorAll<HTMLElement>('.page-hf-para')
    expect(paras[0].style.fontSize).toBe('')
    expect(paras[1].style.fontSize).toBe('12pt')
  })
})
