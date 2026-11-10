// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import { describe, expect, it } from 'vitest'
import { Editor } from '@tiptap/core'
import { buildBlankDocx, parseDocx, type StyleInfo } from '@gladoffice/docx-engine'
import { editorExtensions } from '@gladoffice/docs-core/editor/extensions'
import { translate, type StringKey } from '@gladoffice/docs-core/i18n/locale'
import {
  activeStyleKey,
  allStyleEntries,
  builtInStyleId,
  missingBuiltInUpsert,
  collectUsedStyleIds,
  headingStyleId,
  quickStyleEntries,
  styleLabel,
  stylePreviewCss,
} from '../src/renderer/style-gallery'

const WORD_GALLERY = [
  'Normal',
  'No Spacing',
  'heading 1',
  'heading 2',
  'heading 3',
  'heading 4',
  'heading 5',
  'heading 6',
  'Title',
  'Subtitle',
  'Subtle Emphasis',
  'Emphasis',
  'Intense Emphasis',
  'Strong',
  'Quote',
  'Intense Quote',
  'Subtle Reference',
  'Intense Reference',
  'Book Title',
  'List Paragraph',
  'caption',
  'HTML Code',
  'HTML Preformatted',
]
const BUILT_IN_IDS = [
  'Normal',
  'NoSpacing',
  'Heading1',
  'Heading2',
  'Heading3',
  'Heading4',
  'Heading5',
  'Heading6',
  'Title',
  'Subtitle',
  'SubtleEmphasis',
  'Emphasis',
  'IntenseEmphasis',
  'Strong',
  'Quote',
  'IntenseQuote',
  'SubtleReference',
  'IntenseReference',
  'BookTitle',
  'ListParagraph',
  'Caption',
  'HTMLCode',
  'HTMLPreformatted',
]

async function blankStyles() {
  return (await parseDocx(await buildBlankDocx())).styles
}

const style = (over: Partial<StyleInfo> & { styleId: string }): StyleInfo => ({
  name: over.styleId,
  type: 'paragraph',
  ...over,
})
const mapOf = (...infos: StyleInfo[]) => new Map(infos.map((s) => [s.styleId, s]))

describe('quick style gallery (Word order and hiding)', () => {
  it("the gallery always offers Word's built-in styles in Word's order", async () => {
    // a new document, a document without any style and one without headings: the same set
    const blank = await blankStyles()
    expect(quickStyleEntries(blank, new Set()).map((s) => s.name)).toEqual(WORD_GALLERY)
    expect(quickStyleEntries(new Map(), new Set()).map((s) => s.styleId)).toEqual(BUILT_IN_IDS)
    const plain = mapOf(style({ styleId: 'Normal', isDefault: true, qFormat: true }))
    expect(quickStyleEntries(plain, new Set()).map((s) => s.styleId)).toEqual(BUILT_IN_IDS)
    expect(allStyleEntries(plain).map((s) => s.styleId)).toEqual(BUILT_IN_IDS)
  })

  it('the blank template defines Caption, Code and Inline Code', async () => {
    const styles = await blankStyles()
    expect(styles.get('Caption')).toMatchObject({ name: 'caption', type: 'paragraph' })
    expect(styles.get('HTMLPreformatted')).toMatchObject({
      name: 'HTML Preformatted',
      type: 'paragraph',
      display: { font: 'Consolas', sizeHalfPoints: 20, shadingFill: 'F2F3F5' },
    })
    expect(styles.get('HTMLCode')).toMatchObject({
      name: 'HTML Code',
      type: 'character',
      display: { font: 'Consolas', sizeHalfPoints: 20 },
    })
  })

  it("a document's own built-in definition wins over the default one", () => {
    const own = style({ styleId: 'berschrift1', name: 'heading 1', headingLevel: 1, qFormat: true })
    const quote = style({ styleId: 'Zitat', name: 'Quote', uiPriority: 29, qFormat: true })
    const styles = mapOf(style({ styleId: 'Normal', isDefault: true, qFormat: true }), own, quote)
    const entries = quickStyleEntries(styles, new Set())
    expect(entries).toContain(own)
    expect(entries).toContain(quote)
    expect(entries.map((s) => s.styleId)).not.toContain('Heading1')
    expect(entries.map((s) => s.styleId)).not.toContain('Quote')
    expect(entries.indexOf(own)).toBe(2)
    expect(missingBuiltInUpsert({ styleId: 'Heading1' }, styles)).toBeNull()
    expect(missingBuiltInUpsert({ styleId: 'Quote' }, styles)).toBeNull()
    expect(builtInStyleId('Zitat', styles)).toBe('Quote')
    expect(builtInStyleId('Quote', styles)).toBe('Quote')
    expect(builtInStyleId('Custom', styles)).toBeUndefined()
  })

  it('applying a missing built-in style adds its definition first', () => {
    const styles = mapOf(style({ styleId: 'Body', isDefault: true, qFormat: true }))
    expect(missingBuiltInUpsert({ styleId: 'Normal' }, styles)).toBeNull()
    expect(missingBuiltInUpsert({ styleId: 'Custom' }, styles)).toBeNull()
    expect(missingBuiltInUpsert({ styleId: 'Heading2' }, styles)).toEqual({
      styleId: 'Heading2',
      type: 'paragraph',
      name: 'heading 2',
      builtIn: true,
      quickFormat: true,
      uiPriority: 9,
      basedOn: 'Body',
      next: 'Body',
      pPr: {
        keepNext: true,
        keepLines: true,
        spaceBeforeTwips: 40,
        spaceAfterTwips: 0,
        outlineLevel: 2,
      },
      rPr: { font: 'Calibri Light', sizeHalfPoints: 26, color: '2F5496' },
    })
    expect(missingBuiltInUpsert({ styleId: 'HTMLCode' }, styles)).toMatchObject({
      type: 'character',
      name: 'HTML Code',
      rPr: { font: 'Consolas' },
    })
    expect(missingBuiltInUpsert({ styleId: 'HTMLCode' }, styles)).not.toHaveProperty('basedOn')
  })

  it("built-in previews show each style's look", () => {
    const entries = new Map(quickStyleEntries(new Map(), new Set()).map((s) => [s.styleId, s]))
    expect(stylePreviewCss(entries.get('Heading1')!)).toMatchObject({
      fontSize: '20px',
      color: '#2F5496',
    })
    expect(stylePreviewCss(entries.get('Heading1')!).fontFamily).toContain('Calibri Light')
    expect(stylePreviewCss(entries.get('Strong')!).fontWeight).toBe(700)
    expect(stylePreviewCss(entries.get('Quote')!).fontStyle).toBe('italic')
    expect(stylePreviewCss(entries.get('SubtleReference')!).fontVariant).toBe('small-caps')
    expect(stylePreviewCss(entries.get('HTMLPreformatted')!).fontFamily).toContain('Consolas')
    expect(stylePreviewCss(entries.get('HTMLCode')!).fontFamily).toContain('Consolas')
    expect(entries.get('Heading4')!.headingLevel).toBe(4)
  })

  it('All styles lists the hidden headings and TOC levels too, never linked character shells', async () => {
    const styles = await blankStyles()
    const all = allStyleEntries(styles).map((s) => s.styleId)
    expect(all).toContain('Heading6')
    expect(all).toContain('TOC1')
    expect(all).toContain('Hyperlink')
  })

  it('orders by uiPriority, then by name (numeric aware), default style always present', () => {
    const styles = mapOf(
      style({ styleId: 'Z', name: 'Zeta', qFormat: true, uiPriority: 5 }),
      style({ styleId: 'H10', name: 'heading 10', qFormat: true, uiPriority: 9 }),
      style({ styleId: 'H9', name: 'heading 9', qFormat: true, uiPriority: 9 }),
      style({ styleId: 'Body', name: 'Body', isDefault: true }),
      style({ styleId: 'Hidden', name: 'Hidden', qFormat: true, semiHidden: true }),
      style({
        styleId: 'Shell',
        name: 'Shell',
        type: 'character',
        qFormat: true,
        linkedCharShell: true,
      }),
      style({ styleId: 'Tbl', name: 'Grid', type: 'table', qFormat: true }),
    )
    const ids = quickStyleEntries(styles, new Set(['Hidden'])).map((s) => s.styleId)
    expect(ids.filter((id) => !BUILT_IN_IDS.includes(id))).toEqual(['Body', 'Z', 'H9', 'H10'])
    expect(ids.slice(0, 3)).toEqual(['Body', 'NoSpacing', 'Z'])
  })

  it('semiHidden styles unhide only with unhideWhenUsed and a use in the document', () => {
    const styles = mapOf(
      style({ styleId: 'Normal', isDefault: true, qFormat: true }),
      style({ styleId: 'A', qFormat: true, semiHidden: true, unhideWhenUsed: true, uiPriority: 1 }),
      style({ styleId: 'B', qFormat: true, semiHidden: true, uiPriority: 2 }),
    )
    const custom = (used: Set<string>) =>
      quickStyleEntries(styles, used)
        .map((s) => s.styleId)
        .filter((id) => !BUILT_IN_IDS.includes(id))
    expect(custom(new Set())).toEqual([])
    expect(custom(new Set(['A', 'B']))).toEqual(['A'])
  })

  it('falls back to the visible styles when nothing carries qFormat', () => {
    const styles = mapOf(
      style({ styleId: 'Normal', isDefault: true }),
      style({ styleId: 'Body2', name: 'Body Text' }),
      style({ styleId: 'Secret', semiHidden: true }),
    )
    expect(
      quickStyleEntries(styles, new Set())
        .map((s) => s.styleId)
        .filter((id) => !BUILT_IN_IDS.includes(id)),
    ).toEqual(['Body2'])
  })

  it('finds the document’s heading style by level even under a localized id', () => {
    const styles = mapOf(
      style({ styleId: '1', name: 'heading 1', headingLevel: 1 }),
      style({ styleId: 'Custom', name: 'Chapter', headingLevel: 2 }),
      style({ styleId: 'Child', name: 'Child', headingLevel: 2, headingLevelInherited: true }),
    )
    expect(headingStyleId(styles, 1)).toBe('1')
    expect(headingStyleId(styles, 2)).toBe('Custom')
    expect(headingStyleId(styles, 3)).toBeUndefined()
  })

  it('collects used hidden styles from headings, paragraph styles and runs', async () => {
    const styles = new Map(await blankStyles())
    styles.set(
      'HiddenChar',
      style({
        styleId: 'HiddenChar',
        type: 'character',
        qFormat: true,
        semiHidden: true,
        unhideWhenUsed: true,
      }),
    )
    const editor = new Editor({
      element: document.createElement('div'),
      extensions: editorExtensions,
      content: {
        type: 'doc',
        content: [
          { type: 'docHeading', attrs: { level: 3 }, content: [{ type: 'text', text: 'h3' }] },
          {
            type: 'docParagraph',
            attrs: { styleId: 'Heading4' },
            content: [{ type: 'text', text: 'p' }],
          },
          {
            type: 'docParagraph',
            content: [
              {
                type: 'text',
                text: 'run',
                marks: [{ type: 'docTextStyle', attrs: { styleId: 'HiddenChar' } }],
              },
            ],
          },
        ],
      },
    })
    const used = collectUsedStyleIds(editor.state.doc, styles)
    expect([...used].sort()).toEqual(['Heading3', 'Heading4', 'HiddenChar'])
    expect(collectUsedStyleIds(null, styles).size).toBe(0)
    editor.destroy()
  })

  it('highlights the character style at the caret, else the paragraph style', async () => {
    const styles = await blankStyles()
    expect(
      activeStyleKey({ charStyleId: 'Strong', paraStyleId: 'Title', headingLevel: null }, styles),
    ).toBe('char:Strong')
    expect(
      activeStyleKey({ charStyleId: null, paraStyleId: 'Title', headingLevel: null }, styles),
    ).toBe('para:Title')
    expect(activeStyleKey({ charStyleId: null, paraStyleId: null, headingLevel: 2 }, styles)).toBe(
      'para:Heading2',
    )
    expect(
      activeStyleKey({ charStyleId: null, paraStyleId: null, headingLevel: null }, styles),
    ).toBe('para:Normal')
  })

  it('labels built-ins like Word and previews the resolved formatting', async () => {
    const styles = await blankStyles()
    const t = (key: string, params?: Record<string, string | number>) =>
      key === 'ribbonStyleHeadingN' ? `H ${params?.n}` : key
    expect(styleLabel(styles.get('Heading1')!, t as never)).toBe('ribbonStyleHeading1')
    expect(styleLabel({ name: 'heading 7' }, t as never)).toBe('H 7')
    expect(styleLabel({ name: 'Custom note' }, t as never)).toBe('Custom note')
    const intense = stylePreviewCss(styles.get('IntenseEmphasis')!)
    expect(intense.fontStyle).toBe('italic')
    expect(intense.color).toBe('#2F5496')
    expect(stylePreviewCss(styles.get('IntenseReference')!).fontVariant).toBe('small-caps')
    expect(stylePreviewCss(styles.get('Title')!).fontSize).toBe('20px')
  })

  it("built-in style labels follow Word's localized names", () => {
    const t = (key: StringKey, values?: Record<string, string | number>) =>
      translate('de', key, values)
    const label = (name: string) => styleLabel({ name }, t)
    expect(label('heading 1')).toBe(translate('de', 'ribbonStyleHeading1'))
    expect(label('heading 5')).toBe(translate('de', 'ribbonStyleHeadingN', { n: '5' }))
    expect(label('caption')).toBe(translate('de', 'ribbonStyleCaption'))
    expect(label('HTML Preformatted')).toBe(translate('de', 'ribbonStyleCode'))
    expect(label('HTML Code')).toBe(translate('de', 'ribbonStyleInlineCode'))
    // the plain names other programs use for the same styles
    expect(label('Code')).toBe(translate('de', 'ribbonStyleCode'))
    expect(label('Inline Code')).toBe(translate('de', 'ribbonStyleInlineCode'))
    expect(label('Note')).toBe(translate('de', 'ribbonStyleNote'))
    expect(label('Hyperlink')).toBe(translate('de', 'ribbonStyleHyperlink'))
    expect(label('toc 3')).toBe(translate('de', 'ribbonStyleTocN', { n: '3' }))
    expect(translate('en', 'ribbonStyleCode')).toBe('Code')
    expect(translate('en', 'ribbonStyleInlineCode')).toBe('Inline Code')
    expect(translate('en', 'ribbonStyleCaption')).toBe('Caption')
    expect(translate('en', 'ribbonStyleNote')).toBe('Note')
  })

  it('style previews keep authored colours readable on a dark card', () => {
    const black = stylePreviewCss({
      styleId: 'Ink',
      name: 'Ink',
      type: 'paragraph',
      display: { color: '000000' },
    })
    expect(black.color).toBe('#000000')
    const [r, g, b] = black.darkColor!.match(/[0-9a-f]{2}/gi)!.map((hex) => parseInt(hex, 16))
    expect(Math.min(r, g, b)).toBeGreaterThan(160)
  })
})
