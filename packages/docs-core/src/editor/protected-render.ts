// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import {} from '@tiptap/pm/state'
import {} from '@tiptap/pm/tables'
import { IS_MAC } from '@gladoffice/i18n'
import {
  cssAutoLineMult,
  cssFontFamily,
  cssGridLineBase,
  cssLineHeight,
  lineHeightFactor,
} from '../line-metrics'
import { t } from '../i18n/locale'
import type { FieldDisplay, FormulaDisplay } from '@gladoffice/docx-engine'

/**
 * Custom schema mirroring the docx-engine Block model 1:1.
 * Every top-level node carries `docxIndex` (patch anchor, null = new) and
 * `aiChanged` (diff highlighting for AI edits).
 */

import type { DomSpec } from './extensions/block-attrs'
import { NOT_EXPORTED } from './not-exported'
import { runSpanSpecs, textSpanSpec, textSpecs } from './protected-render/textbox'
export {
  renderChartSpec,
  chartPlotWidth,
  CHART_MAX_WIDTH_PX,
  CHART_TITLE_ROW_PX,
  chartTitleRowPx,
} from './protected-render/chart'
export {
  textboxIsFilled,
  textboxBoxStyle,
  runSpanSpecs,
  textSpecs,
  renderTextboxSpec,
} from './protected-render/textbox'
export type { RunNeighbours } from './protected-render/textbox'
export { cellBoxesSpec, renderTableSpec } from './protected-render/table'

// Word: links and TOC entries jump on modifier+click only
const jumpHint = () => (IS_MAC ? t('editorJumpHintMac') : t('editorJumpHintWin'))

/** w:leader glyphs Word repeats at their natural advance (heavy = bold underscores) */
const TOC_LEADER_GLYPH: Record<NonNullable<FieldDisplay['leader']>, string> = {
  none: '',
  dot: '.',
  hyphen: '-',
  underscore: '_',
  heavy: '_',
  middleDot: '\u00b7',
}

/** Rendering of a field result; safe visible text becomes editable: a contents line on
 *  double-click, any other on a click. */
export function renderFieldSpec(field: FieldDisplay, leftOut?: unknown): DomSpec | null {
  const text = textSpecs(leftOut)
  if (field.kind === 'tocLine') {
    const attrs: Record<string, string> = {
      class: `doc-toc-line doc-toc-l${Math.min(field.level ?? 1, 4)}${field.deleted ? ' doc-del' : ''}`,
      'data-toc-title': field.left ?? '',
      title: jumpHint(),
      ...(field.deleted && NOT_EXPORTED),
    }
    if (field.anchor) attrs['data-toc-anchor'] = field.anchor
    const titleAttrs: Record<string, string> = { class: 'doc-toc-title', contenteditable: 'false' }
    if (field.runStyleId) titleAttrs['data-style'] = field.runStyleId
    // direct pPr/run metrics of the entry paragraph beat the inherited body size
    const tocStyles: string[] = []
    if (field.szHalfPoints) tocStyles.push(`font-size:${field.szHalfPoints / 2}pt`)
    if (field.fontFamily) {
      tocStyles.push(
        `--doc-line-factor:${lineHeightFactor(field.fontFamily)}`,
        `font-family:${cssFontFamily(field.fontFamily)}`,
      )
    }
    if (field.bold) tocStyles.push('font-weight:bold')
    const tocLh = cssLineHeight(field.lineRule, field.lineRawTwips, field.lineSpacing)
    // an own face needs its own strut: the inherited computed line-height
    // would carry the body face's factor; the inherited multiple still applies
    // (same --doc-line-max contract as cssLineHeight)
    if (tocLh) tocStyles.push(`line-height:${tocLh}`)
    else if (field.fontFamily)
      tocStyles.push(
        'line-height:var(--doc-line-max, calc(var(--doc-line-factor,1.2) * var(--doc-line-mult,1)))',
      )
    // --doc-line-max reads the multiple from this var on the same element
    const tocMult = cssAutoLineMult(field.lineRule, field.lineRawTwips, field.lineSpacing)
    if (tocMult && tocMult !== 1) tocStyles.push(`--doc-line-mult:${tocMult}`)
    if (tocStyles.length > 0) attrs.style = tocStyles.join(';')
    const numAttrs: Record<string, string> = { class: 'doc-toc-num', contenteditable: 'false' }
    if (field.indentLeftTwips != null)
      (field.num ? numAttrs : titleAttrs).style = `padding-left:${field.indentLeftTwips / 20}pt`
    const num: DomSpec[] = field.num ? [['span', numAttrs, ...text(field.num, false)]] : []
    return [
      'div',
      attrs,
      ...num,
      ['span', titleAttrs, ...(field.left ? text(field.left) : ['\u00a0'])],
      // real leader glyphs (clipped to the free width), not a border decoration:
      // Word/LO leader dots are text, and exported-PDF text comparison sees them
      [
        'span',
        {
          class: `doc-toc-dots${field.leader === 'heavy' ? ' doc-toc-leader-heavy' : ''}`,
          contenteditable: 'false',
        },
        TOC_LEADER_GLYPH[field.leader ?? 'dot'].repeat(220),
      ],
      ['span', { class: 'doc-toc-page', contenteditable: 'false' }, ...text(field.right)],
    ]
  }
  if (field.kind === 'pageBreak') {
    return [
      'div',
      { class: 'doc-field-pagebreak', ...NOT_EXPORTED },
      ['span', {}, t('editorPageBreak')],
    ]
  }
  // an empty result (a paragraph holding only a SET field) is an empty line
  if (field.kind === 'text' && field.left !== undefined) {
    // carry the result runs' face/size: the passthrough div otherwise inherits
    // the document default and mis-snaps on a typed line grid. Spaces must
    // survive inline: prosemirror-view injects a higher-specificity
    // `.ProseMirror [contenteditable=false] { white-space: normal }`
    const styles: string[] = ['white-space:pre-wrap']
    if (field.szHalfPoints) styles.push(`font-size:${field.szHalfPoints / 2}pt`)
    if (field.align) styles.push(`text-align:${field.align}`)
    if (field.fontFamily) {
      styles.push(
        `--doc-line-factor:${lineHeightFactor(field.fontFamily)}`,
        `font-family:${cssFontFamily(field.fontFamily)}`,
      )
    }
    if (field.szHalfPoints || field.fontFamily || field.lineRule) {
      // explicit w:spacing beats the single-spacing snap; either way the line
      // strut must recompute from the field's own size/face, not the
      // wrapper's document-default computed box
      styles.push(
        `line-height:${cssLineHeight(field.lineRule, field.lineRawTwips, field.lineSpacing) ?? cssGridLineBase()}`,
      )
      const mult = cssAutoLineMult(field.lineRule, field.lineRawTwips, field.lineSpacing)
      if (mult && mult !== 1) styles.push(`--doc-line-mult:${mult}`)
    }
    const attrs: Record<string, string> = {
      class: 'doc-field-text',
      contenteditable: 'false',
      style: styles.join(';'),
      ...(field.deleted && NOT_EXPORTED),
    }
    // formatted result runs (italic citations, a drop-cap letter before body
    // text); the wrapper keeps the dominant size for the line strut
    // EQ layouts: the MathML host is empty in the spec; buildProtectedDom fills it
    if (field.runs)
      return [
        'div',
        attrs,
        ...field.runs.flatMap((r) => {
          if (!r.math) return runSpanSpecs(r)
          const [, style] = textSpanSpec({ ...r, link: undefined }) as [string, object]
          const attrs = {
            ...style,
            class: 'doc-inline-math doc-field-math',
            'data-omml': r.math.omml,
          }
          return [['span', attrs, r.text] as DomSpec]
        }),
      ]
    return ['div', attrs, ...(field.left ? text(field.left) : [['br']])]
  }
  return null
}

export function renderFormulaSpec(formula: FormulaDisplay): DomSpec {
  const tokenStrip: DomSpec = [
    'span',
    formula.mathml
      ? { class: 'doc-formula doc-formula-has-math', ...NOT_EXPORTED }
      : { class: 'doc-formula' },
    ...formula.tokens.map((token, index): DomSpec => [
      'span',
      {
        class: 'doc-formula-token',
        'data-token-index': String(index),
        contenteditable: 'false',
      },
      token || '\u00a0',
    ]),
  ]
  if (!formula.mathml) return tokenStrip
  // the MathML host is empty in the spec; buildProtectedDom injects the markup
  // (renderSpec cannot emit raw MathML)
  return [
    'span',
    { class: 'doc-formula-wrap' },
    [
      'span',
      {
        class: 'doc-formula-math',
        contenteditable: 'false',
        // the paragraph's size, as Word draws an equation whose runs give none (equations.md 3)
        ...(formula.sizeHalfPoints ? { style: `font-size:${formula.sizeHalfPoints / 2}pt` } : {}),
      },
    ],
    tokenStrip,
  ]
}
