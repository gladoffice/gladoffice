// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import type { Run } from '@gladoffice/docx-engine'
import { charScaleEm, textHasComplexScript, wordKerns } from '../../line-metrics'
import { inlineMathML } from '../equation'
import { charScaleXAttr } from '../text-effects'
import type { PmMark, PmNode } from '../convert'
import { boxInTextAttrs } from '../floating-z-order'
import { symDisplayText } from './generated-blocks'
import { FLAG_MARKS, withoutFormatRecord } from '../revision-fields'
import { keptOf, keptOfLink } from './run-kept'

export function runsToInline(runs: Run[]): PmNode[] {
  const nodes: PmNode[] = []
  const names = new Set<string>()
  for (const run of runs) {
    if (run.rangeMark?.bookmark) {
      const { name, end } = run.rangeMark
      if (end) names.delete(name)
      else names.add(name)
      continue
    }
    // an atom keeps what stands around it; its own look is in its attributes
    const marks = runMarks(run)
    if (names.size) marks.push({ type: 'bookmark', attrs: { names: [...names] } })
    const wrappers = marks.filter((m) => WRAPPER_MARKS.has(m.type))
    const around = wrappers.length ? { marks: wrappers } : {}
    if (run.math) {
      nodes.push({
        type: 'docInlineMath',
        ...around,
        attrs: {
          omml: run.math.omml,
          mathml: inlineMathML(run.math.omml),
          // a file's formula has its LaTeX read from the OMML on demand (equations.md, 2)
          latex: null,
          text: run.text,
          // a MathType object read as an equation: its own markup, until the equation is edited
          ...(run.math.oleXml ? keptOf(run, 'math') : {}),
        },
      })
      continue
    }
    if (run.eqLayout || run.mathTypeFieldXml !== undefined) {
      nodes.push({
        type: 'docEqLayout',
        ...around,
        attrs: { base: run.text, layout: run.eqLayout ?? null, ...keptOf(run, 'label') },
      })
      continue
    }
    if (run.ruby) {
      nodes.push({
        type: 'docRuby',
        ...around,
        attrs: { base: run.text, rt: run.ruby.rt, xml: run.ruby.xml },
      })
      continue
    }
    if (run.noteRef) {
      nodes.push({
        type: 'docNoteRef',
        ...around,
        attrs: {
          kind: run.noteRef.kind,
          id: run.noteRef.id,
          num: parseInt(run.text, 10) || 1,
          ...(run.noteRef.customMark === undefined ? {} : { mark: run.noteRef.customMark }),
          ...(run.noteRef.customMark === undefined && /^\d+$/.test(run.text)
            ? {}
            : { label: run.text }),
          ...(run.noteRef.hidden ? { hidden: true } : {}),
          ...keptOf(run, 'noteRef'),
        },
      })
      continue
    }
    // \n = soft line break, \f = in-paragraph page break, \v = column break, \u001e = text wrapping break
    const breakMarks = marks.length > 0 ? { marks } : {}
    // eslint-disable-next-line no-control-regex
    for (const segment of symDisplayText(run).split(/([\n\f\v\u001e])/)) {
      if (segment === '\n') nodes.push({ type: 'hardBreak', ...breakMarks })
      else if (segment === '\f')
        nodes.push({ type: 'hardBreak', attrs: { pageBreak: true }, ...breakMarks })
      else if (segment === '\v')
        nodes.push({ type: 'hardBreak', attrs: { colBreak: true }, ...breakMarks })
      else if (segment === '\u001e')
        nodes.push({ type: 'hardBreak', attrs: { wrapBreak: true }, ...breakMarks })
      else if (segment !== '') {
        nodes.push({ type: 'text', text: segment, ...(marks.length > 0 ? { marks } : {}) })
      }
    }
    // A run can carry both w:t text and a w:drawing; generate.ts writes the
    // text before the drawing, so emit the image after the text segments
    if (run.image) {
      const { box } = run.image
      nodes.push({
        type: 'docInlineImage',
        ...around,
        attrs: {
          imageHref: run.imageHref ?? null,
          dataUrl: run.image.dataUrl,
          widthPx: run.image.widthPx ?? null,
          heightPx: run.image.heightPx ?? null,
          xml: run.image.xml,
          replace: run.image.newImage,
          wrap: run.image.wrap ?? null,
          offsetXEmu: run.image.offsetXEmu ?? null,
          offsetYEmu: run.image.offsetYEmu ?? null,
          relV: run.image.relV ?? null,
          relH: run.image.relH ?? null,
          posH: run.image.posH ?? null,
          posV: run.image.posV ?? null,
          wrapDistTopEmu: run.image.wrapDistTopEmu ?? null,
          wrapDistBottomEmu: run.image.wrapDistBottomEmu ?? null,
          wrapDistLeftEmu: run.image.wrapDistLeftEmu ?? null,
          wrapDistRightEmu: run.image.wrapDistRightEmu ?? null,
          border: run.image.border ?? null,
          lineCenterV: run.image.lineCenterV ?? false,
          rotDeg: run.image.rotDeg ?? null,
          flipH: run.image.flipH ?? false,
          flipV: run.image.flipV ?? false,
          z: run.image.zOrder ?? null,
          zNormalized: run.image.zOrderNormalized ?? null,
          rule: run.image.rule
            ? {
                ...run.image.rule,
                ...(run.sizeHalfPoints ? { sizeHalfPoints: run.sizeHalfPoints } : {}),
              }
            : null,
          rawRPr: run.rawRPr ?? null,
          ...(box ? { ...boxInTextAttrs([box]), boxRead: box } : {}),
        },
      })
    }
    if (run.xeTerm !== undefined) {
      const code = run.fldXml ? runMarks({ text: '', ...run.fldFormat }) : []
      nodes.push({
        type: 'docXeMark',
        ...(code.length ? { marks: [...code, ...wrappers] } : around),
        attrs: {
          term: run.xeTerm,
          ...(run.xeSwitches ? { switches: run.xeSwitches } : {}),
          ...keptOf(run, 'marker'),
        },
      })
    }
  }
  markLeadRule(nodes)
  return nodes
}

/** the marks that stand around an atom (equation, picture, note reference…), not its look */
export const WRAPPER_MARKS = new Set(['link', 'ins', 'del', 'comment', 'bookmark', 'inlineSdt'])

const isRuleNode = (n: PmNode): boolean => n.type === 'docInlineImage' && !!n.attrs?.rule

/** a rule opening a paragraph that goes on with content sits on a compact line in
 *  Word (rule height + ~5.5pt), unlike a rule alone or after text (a full line) */
function markLeadRule(nodes: PmNode[]): void {
  const first = nodes[0]
  if (!first || !isRuleNode(first)) return
  if (nodes.slice(1).some((n) => !isRuleNode(n))) first.attrs = { ...first.attrs, leadRule: true }
}

/** above those the reader gives a file's citations, which it counts from 1 */
let nextFieldId = 2 ** 32
/** tells equal fields side by side apart */
export const newFieldId = () => nextFieldId++
/** the runs of one citation share theirs */
const fieldIdOf = (run: Run) => run.zoteroFieldId ?? newFieldId()

/** the format of a run as the editor records it (formatSnapshot) */
function runFormat(run: Run): Record<string, unknown> {
  const marks = runMarks(run)
  const style = marks.find(({ type }) => type === 'docTextStyle')?.attrs ?? {}
  return {
    ...Object.fromEntries(FLAG_MARKS.map((flag) => [flag, marks.some((m) => m.type === flag)])),
    ...Object.fromEntries(Object.entries(style).filter(([, value]) => value !== null)),
  }
}

export function runMarks(run: Run): PmMark[] {
  const marks: PmMark[] = []
  if (run.bold) marks.push({ type: 'bold' })
  if (run.italic) marks.push({ type: 'italic' })
  if (run.underline) marks.push({ type: 'underline' })
  if (run.strike) marks.push({ type: 'strike' })
  // the document's own target is kept for saving, whatever it is (relative path,
  // file:, UNC share); LinkMark renders only an allowed one as a navigable href
  if (run.link)
    marks.push({
      type: 'link',
      attrs: {
        href: run.link.href,
        rId: run.link.rId ?? null,
        tooltip: run.link.tooltip ?? null,
        plain: run.link.plain === true,
        field: run.link.field ?? null,
        ...keptOfLink(run.link),
      },
    })
  if (run.refField !== undefined)
    marks.push({
      type: 'refField',
      attrs: {
        name: run.refField,
        instr: run.refInstr ?? null,
        dirty: run.fldDirty === true,
        fieldId: fieldIdOf(run),
        ...keptOf(run, 'field'),
      },
    })
  if (run.sym)
    marks.push({
      type: 'docSym',
      attrs: {
        font: run.sym.font,
        char: run.sym.char,
        boxGlyph: run.sdtCheckboxXml ? run.text : null,
      },
    })
  if (run.ptab) marks.push({ type: 'docPtab', attrs: { xml: run.ptab } })
  if (run.instrField !== undefined) {
    marks.push({
      type: 'instrField',
      attrs: {
        instr: run.instrField,
        beginXml: run.fldBeginXml ?? null,
        dirty: run.fldDirty === true,
        fieldId: fieldIdOf(run),
        fieldPart: run.zoteroFieldPart ?? null,
        ...(run.fldCodeXml ? { code: run.fldCodeXml } : {}),
        ...(run.fldSimple !== undefined ? { simple: run.fldSimple } : {}),
        ...keptOf(run, 'field'),
      },
    })
  }
  if (run.sdtCheckboxXml !== undefined)
    marks.push({ type: 'ctrlCheckbox', attrs: { sdtPr: run.sdtCheckboxXml } })
  if (run.sdt)
    marks.push({
      type: 'inlineSdt',
      attrs: {
        key: run.sdt.key,
        pr: run.sdt.pr,
        endPr: run.sdt.endPr ?? null,
        text: run.sdt.text,
        parent: run.sdt.parent ?? null,
      },
    })
  if (run.commentIds?.length)
    marks.push({ type: 'comment', attrs: { ids: run.commentIds.join(' ') } })
  for (const type of ['ins', 'del'] as const) {
    const info = run[type]
    if (!info) continue
    marks.push({
      type,
      attrs: {
        author: info.author,
        date: info.date ?? null,
        dateUtc: info.dateUtc ?? null,
        id: info.id ?? null,
        move: info.move ?? null,
      },
    })
  }
  if (run.rPrChange) {
    marks.push({
      type: 'rprChange',
      attrs: {
        author: run.rPrChange.author,
        date: run.rPrChange.date ?? null,
        dateUtc: run.rPrChange.dateUtc ?? null,
        id: run.rPrChange.id ?? null,
        old: run.was ? runFormat(run.was) : (run.rPrChange.old ?? null),
      },
    })
  }
  if (
    run.color ||
    run.sizeHalfPoints ||
    run.font ||
    run.fontAscii ||
    run.charSpacingTwips !== undefined ||
    run.charScalePct ||
    run.kernHalfPoints !== undefined ||
    run.highlight ||
    run.shading ||
    run.shadingDisplay ||
    run.textOutline ||
    run.textEffect ||
    run.dstrike ||
    run.glow ||
    run.positionHalfPoints ||
    run.bdr ||
    run.vertAlign ||
    run.em ||
    run.bold === false ||
    run.italic === false ||
    run.caps ||
    run.vanish ||
    run.eastAsiaLang ||
    run.cs ||
    run.rtl !== undefined ||
    run.styleId ||
    run.rawRPr
  ) {
    // an inline-block cannot wrap and drops inherited underlines: only
    // whitespace-free, undecorated runs get the real glyph compression
    const scaleX =
      run.charScalePct && !/\s/.test(run.text) && !run.underline && !run.strike && !run.link
        ? charScaleXAttr(run.text, run.charScalePct, charScaleEm(run.text, run.charScalePct))
        : null
    marks.push({
      type: 'docTextStyle',
      attrs: {
        color: run.color ?? null,
        sizeHalfPoints: run.sizeHalfPoints ?? null,
        font: run.font ?? null,
        eaSlotEmpty: run.eaSlotEmpty ?? null,
        fontAscii: run.fontAscii ?? null,
        eastAsiaFont: run.eastAsiaFont ?? null,
        // cs chain only kicks in for complex-script text (Word's w:cs semantics)
        csFont: run.csFont && textHasComplexScript(run.text) ? run.csFont : null,
        charSpacingTwips: run.charSpacingTwips ?? null,
        charScaleEm: run.charScalePct && !scaleX ? charScaleEm(run.text, run.charScalePct) : null,
        charScaleX: scaleX,
        charScalePct: run.charScalePct ?? null,
        kern: wordKerns(run.kernHalfPoints, run.sizeHalfPoints) ?? null,
        kernHalfPoints: run.kernHalfPoints ?? null,
        highlight: run.highlight ?? null,
        shading: run.shading ?? null,
        shadingDisplay: run.shadingDisplay ?? null,
        textOutline: run.textOutline ? JSON.stringify(run.textOutline) : null,
        textEffect: run.textEffect ?? null,
        dstrike: run.dstrike ?? null,
        glow: run.glow ? JSON.stringify(run.glow) : null,
        positionHalfPoints: run.positionHalfPoints ?? null,
        bdr: run.bdr ? JSON.stringify(run.bdr) : null,
        vertAlign: run.vertAlign ?? null,
        em: run.em ?? null,
        boldOff: run.bold === false || null,
        italicOff: run.italic === false || null,
        caps: run.caps ?? null,
        vanish: run.vanish ?? null,
        vanishOwn: run.vanishOwn ?? null,
        eaLang: run.eastAsiaLang ?? null,
        cs: run.cs ?? null,
        rtl: run.rtl ?? null,
        styleId: run.styleId ?? null,
        // the mark above holds the file's record of a format change
        rawRPr: withoutFormatRecord(run.rawRPr) ?? null,
        themeRFonts: run.themeRFonts ? JSON.stringify(run.themeRFonts) : null,
        themeColor: run.themeColor ?? null,
      },
    })
  }
  return marks
}
