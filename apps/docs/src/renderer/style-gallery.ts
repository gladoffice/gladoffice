// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import type { Node as PmNode } from '@tiptap/pm/model'
import type {
  DocDefaults,
  StyleDisplay,
  StyleInfo,
  StyleParaProps,
  StyleRunProps,
  StyleUpsert,
} from '@gladoffice/docx-engine'
import type { StringKey, TFunc } from '@gladoffice/docs-core/i18n/locale'
import { cssFontFamily } from '@gladoffice/docs-core/line-metrics'
import { darkPageColor } from '@gladoffice/docs-core/editor/dark-page'

export type StyleMap = ReadonlyMap<string, StyleInfo>

/** One of Word's built-in Quick Styles (docs/spec/docs-built-in-styles.md): Word's id, name and order */
interface BuiltInStyle {
  styleId: string
  name: string
  type: 'paragraph' | 'character'
  uiPriority: number
  rPr?: StyleRunProps
  pPr?: StyleParaProps
}

const para = (
  styleId: string,
  name: string,
  uiPriority: number,
  pPr: StyleParaProps,
  rPr?: StyleRunProps,
): BuiltInStyle => ({ styleId, name, type: 'paragraph', uiPriority, pPr, rPr })
const char = (
  styleId: string,
  name: string,
  uiPriority: number,
  rPr: StyleRunProps,
): BuiltInStyle => ({
  styleId,
  name,
  type: 'character',
  uiPriority,
  rPr,
})
/** Word's Office theme: accent1 4472C4 and its shade 2F5496 / 1F3763, text1 tints 404040 / 5A5A5A, text2 44546A */
const heading = (level: number, rPr: StyleRunProps): BuiltInStyle =>
  para(
    `Heading${level}`,
    `heading ${level}`,
    9,
    {
      keepNext: true,
      keepLines: true,
      spaceBeforeTwips: level === 1 ? 240 : 40,
      spaceAfterTwips: 0,
      outlineLevel: level,
    },
    { font: 'Calibri Light', ...rPr },
  )
const QUOTE_INDENT = { indentLeftTwips: 864, indentRightTwips: 864, align: 'center' } as const
const CODE_FONT = { font: 'Consolas', sizeHalfPoints: 20 }

/** Word's built-in Quick Styles in Word's gallery order, with Word's default definitions */
const BUILT_IN_STYLES: readonly BuiltInStyle[] = [
  para('Normal', 'Normal', 0, {}),
  para('NoSpacing', 'No Spacing', 1, { spaceAfterTwips: 0, lineSpacing: 1 }),
  heading(1, { sizeHalfPoints: 32, color: '2F5496' }),
  heading(2, { sizeHalfPoints: 26, color: '2F5496' }),
  heading(3, { sizeHalfPoints: 24, color: '1F3763' }),
  heading(4, { italic: true, color: '2F5496' }),
  heading(5, { color: '2F5496' }),
  heading(6, { color: '1F3763' }),
  para(
    'Title',
    'Title',
    10,
    { spaceAfterTwips: 0, lineSpacing: 1 },
    { font: 'Calibri Light', sizeHalfPoints: 56 },
  ),
  para('Subtitle', 'Subtitle', 11, { spaceAfterTwips: 160 }, { color: '5A5A5A' }),
  char('SubtleEmphasis', 'Subtle Emphasis', 19, { italic: true, color: '404040' }),
  char('Emphasis', 'Emphasis', 20, { italic: true }),
  char('IntenseEmphasis', 'Intense Emphasis', 21, { italic: true, color: '4472C4' }),
  char('Strong', 'Strong', 22, { bold: true }),
  para(
    'Quote',
    'Quote',
    29,
    { spaceBeforeTwips: 200, spaceAfterTwips: 160, ...QUOTE_INDENT },
    { italic: true, color: '404040' },
  ),
  para(
    'IntenseQuote',
    'Intense Quote',
    30,
    { spaceBeforeTwips: 360, spaceAfterTwips: 360, ...QUOTE_INDENT },
    { italic: true, color: '4472C4' },
  ),
  char('SubtleReference', 'Subtle Reference', 31, { smallCaps: true, color: '5A5A5A' }),
  char('IntenseReference', 'Intense Reference', 32, {
    bold: true,
    smallCaps: true,
    color: '4472C4',
  }),
  char('BookTitle', 'Book Title', 33, { bold: true, italic: true }),
  para('ListParagraph', 'List Paragraph', 34, { indentLeftTwips: 720 }),
  para(
    'Caption',
    'caption',
    35,
    { spaceAfterTwips: 200, lineSpacing: 1 },
    { italic: true, color: '44546A', sizeHalfPoints: 18 },
  ),
  char('HTMLCode', 'HTML Code', 99, CODE_FONT),
  para(
    'HTMLPreformatted',
    'HTML Preformatted',
    99,
    { spaceAfterTwips: 0, lineSpacing: 1, shadingFill: 'F2F3F5' },
    CODE_FONT,
  ),
]

const BUILT_IN_BY_ID = new Map(BUILT_IN_STYLES.map((b) => [b.styleId, b]))
const BUILT_IN_BY_NAME = new Map(BUILT_IN_STYLES.map((b) => [b.name.toLowerCase(), b]))

/** the table entry as a gallery card: the preview reads its definition */
function builtInInfo(b: BuiltInStyle): StyleInfo {
  const r = b.rPr ?? {}
  const p = b.pPr ?? {}
  const display: StyleDisplay = {}
  if (r.font) display.font = display.fontAscii = r.font
  if (r.sizeHalfPoints) display.sizeHalfPoints = r.sizeHalfPoints
  if (r.bold) display.bold = true
  if (r.italic) display.italic = true
  if (r.color) display.color = r.color
  if (r.smallCaps) display.caps = 'small'
  return {
    styleId: b.styleId,
    name: b.name,
    type: b.type,
    qFormat: true,
    uiPriority: b.uiPriority,
    ...(p.outlineLevel ? { headingLevel: p.outlineLevel } : {}),
    ...(b.styleId === 'Normal' ? { isDefault: true } : {}),
    display,
  }
}

/** the document's own definition of a built-in: by Word's name (ids are localized), else by id */
function documentBuiltIn(styles: StyleMap, b: BuiltInStyle): StyleInfo | undefined {
  if (b.styleId === 'Normal')
    return [...styles.values()].find((s) => s.type === 'paragraph' && s.isDefault)
  for (const info of styles.values())
    if (info.type === b.type && info.name.trim().toLowerCase() === b.name.toLowerCase()) return info
  const own = styles.get(b.styleId)
  return own?.type === b.type ? own : undefined
}

/** Word's id of the built-in a document style is (Heading1, Quote, HTMLCode…), whatever its own id */
export function builtInStyleId(
  styleId: string | null | undefined,
  styles?: StyleMap,
): string | undefined {
  if (!styleId) return undefined
  const info = styles?.get(styleId)
  const named = info && BUILT_IN_BY_NAME.get(info.name.trim().toLowerCase())
  if (named && named.type === info.type) return named.styleId
  return !info && BUILT_IN_BY_ID.has(styleId) ? styleId : undefined
}

/**
 * The definition to add before applying a built-in the document does not define
 * (null when it does, or for Normal, which is never added).
 */
export function missingBuiltInUpsert(
  info: Pick<StyleInfo, 'styleId'>,
  styles: StyleMap | undefined,
): StyleUpsert | null {
  const b = BUILT_IN_BY_ID.get(info.styleId)
  if (!b || b.styleId === 'Normal' || (styles && documentBuiltIn(styles, b))) return null
  const base = b.type === 'paragraph' ? defaultParagraphStyleId(styles) : undefined
  return {
    styleId: b.styleId,
    type: b.type,
    name: b.name,
    builtIn: true,
    quickFormat: true,
    uiPriority: b.uiPriority,
    ...(base ? { basedOn: base, next: base } : {}),
    ...(b.rPr ? { rPr: { ...b.rPr } } : {}),
    ...(b.pPr && Object.keys(b.pPr).length ? { pPr: { ...b.pPr } } : {}),
  }
}

/** the built-ins as cards: the document's own definition where it has one, the table's otherwise */
function builtInEntries(styles: StyleMap): StyleInfo[] {
  return BUILT_IN_STYLES.map((b) => documentBuiltIn(styles, b) ?? builtInInfo(b))
}

/** the order key: a document's own built-in without w:uiPriority keeps Word's */
const priority = (info: StyleInfo): number =>
  info.uiPriority ?? BUILT_IN_BY_NAME.get(info.name.trim().toLowerCase())?.uiPriority ?? 0

const byPriorityThenName = (a: StyleInfo, b: StyleInfo): number =>
  priority(a) - priority(b) ||
  a.name.localeCompare(b.name, document.documentElement.lang || 'en', {
    numeric: true,
    sensitivity: 'base',
  })

const listable = (info: StyleInfo): boolean =>
  (info.type === 'paragraph' || info.type === 'character') && !info.linkedCharShell

/**
 * Word's Quick Style gallery: Word's built-in Quick Styles always (the document's
 * own definition where it has one), then every other w:qFormat style, in
 * w:uiPriority order (name breaks ties); a semiHidden one joins once the document
 * uses it. Documents without any quick-style flags (converters, old generators)
 * also list their visible styles.
 */
export function quickStyleEntries(styles: StyleMap, used: ReadonlySet<string>): StyleInfo[] {
  const out = builtInEntries(styles)
  const others: StyleInfo[] = []
  for (const info of styles.values()) {
    if (!listable(info) || out.includes(info)) continue
    if (!info.qFormat) continue
    if (info.semiHidden && !(info.unhideWhenUsed && used.has(info.styleId))) continue
    others.push(info)
  }
  if (![...styles.values()].some((s) => listable(s) && s.qFormat)) {
    for (const info of styles.values()) {
      if (listable(info) && !info.semiHidden && !out.includes(info) && !others.includes(info))
        others.push(info)
    }
  }
  return [...out, ...others].sort(byPriorityThenName)
}

/** Styles pane "All styles": every paragraph and character style and the built-ins, same order */
export function allStyleEntries(styles: StyleMap): StyleInfo[] {
  const out = builtInEntries(styles)
  for (const info of styles.values()) if (listable(info) && !out.includes(info)) out.push(info)
  return out.sort(byPriorityThenName)
}

/** The paragraph style Word applies to unstyled paragraphs (w:default), by id */
export function defaultParagraphStyleId(styles: StyleMap | undefined): string | undefined {
  if (!styles) return undefined
  for (const info of styles.values())
    if (info.type === 'paragraph' && info.isDefault) return info.styleId
  return undefined
}

/** The document's own "heading N" style (its id varies: Heading1, "1", localized ids) */
export function headingStyleId(styles: StyleMap | undefined, level: number): string | undefined {
  if (!styles) return undefined
  let fallback: string | undefined
  for (const info of styles.values()) {
    if (info.type !== 'paragraph' || info.headingLevel !== level || info.headingLevelInherited)
      continue
    if (/^heading\s*[1-9]$/i.test(info.name) || info.styleId === `Heading${level}`)
      return info.styleId
    fallback ??= info.styleId
  }
  return fallback
}

/**
 * Style ids the document body uses, for the gallery's unhide-when-used rule.
 * Only the candidates that can change the gallery are looked for (semiHidden
 * quick styles), and runs are scanned only when one of them is a character style.
 */
export function collectUsedStyleIds(doc: PmNode | null, styles: StyleMap | undefined): Set<string> {
  const used = new Set<string>()
  if (!doc || !styles) return used
  const candidates = new Set<string>()
  let needRuns = false
  for (const info of styles.values()) {
    if (info.qFormat && info.semiHidden && info.unhideWhenUsed && listable(info)) {
      candidates.add(info.styleId)
      if (info.type === 'character') needRuns = true
    }
  }
  if (candidates.size === 0) return used
  const headingIds = new Map<number, string | undefined>()
  doc.descendants((node) => {
    if (!node.isTextblock) return true
    let id = typeof node.attrs.styleId === 'string' ? node.attrs.styleId : null
    if (!id && node.type.name === 'docHeading') {
      const level = Number(node.attrs.level) || 1
      if (!headingIds.has(level)) headingIds.set(level, headingStyleId(styles, level))
      id = headingIds.get(level) ?? null
    }
    if (id && candidates.has(id)) used.add(id)
    if (needRuns) {
      node.forEach((child) => {
        for (const m of child.marks) {
          const sid = m.type.name === 'docTextStyle' ? m.attrs.styleId : null
          if (typeof sid === 'string' && candidates.has(sid)) used.add(sid)
        }
      })
    }
    return false
  })
  return used
}

/** gallery / pane highlight: the character style at the caret wins, else the paragraph's style */
export function activeStyleKey(
  fs: { charStyleId: string | null; paraStyleId: string | null; headingLevel: number | null },
  styles: StyleMap | undefined,
): string {
  if (fs.charStyleId) return `char:${fs.charStyleId}`
  const paraId =
    fs.paraStyleId ??
    (fs.headingLevel !== null
      ? (headingStyleId(styles, fs.headingLevel) ?? `Heading${fs.headingLevel}`)
      : (defaultParagraphStyleId(styles) ?? 'Normal'))
  return `para:${paraId}`
}

export const styleKeyOf = (info: StyleInfo): string =>
  `${info.type === 'character' ? 'char' : 'para'}:${info.styleId}`

/** Word's built-in style names, localized like Word does in its gallery, and the plain
 *  names other programs give the same styles (Note, Code, Inline Code) */
const BUILT_IN_LABELS: Record<string, StringKey> = {
  normal: 'ribbonStyleNormal',
  'no spacing': 'ribbonStyleNoSpacing',
  'heading 1': 'ribbonStyleHeading1',
  'heading 2': 'ribbonStyleHeading2',
  'heading 3': 'ribbonStyleHeading3',
  title: 'ribbonStyleTitle',
  subtitle: 'ribbonStyleSubtitle',
  'subtle emphasis': 'ribbonStyleSubtleEmphasis',
  emphasis: 'ribbonStyleEmphasis',
  'intense emphasis': 'ribbonStyleIntenseEmphasis',
  strong: 'ribbonStyleStrong',
  quote: 'ribbonStyleQuote',
  'intense quote': 'ribbonStyleIntenseQuote',
  'subtle reference': 'ribbonStyleSubtleReference',
  'intense reference': 'ribbonStyleIntenseReference',
  'book title': 'ribbonStyleBookTitle',
  'list paragraph': 'ribbonStyleListParagraph',
  caption: 'ribbonStyleCaption',
  'html preformatted': 'ribbonStyleCode',
  'html code': 'ribbonStyleInlineCode',
  code: 'ribbonStyleCode',
  'inline code': 'ribbonStyleInlineCode',
  note: 'ribbonStyleNote',
  hyperlink: 'ribbonStyleHyperlink',
}

/** the one name a style shows under everywhere: gallery, Styles pane, dialogs and menus */
export function styleLabel(info: Pick<StyleInfo, 'name'>, t: TFunc): string {
  const name = info.name.trim()
  const key = BUILT_IN_LABELS[name.toLowerCase()]
  if (key) return t(key)
  const heading = /^heading\s*([1-9])$/i.exec(name)
  if (heading) return t('ribbonStyleHeadingN', { n: heading[1] })
  const toc = /^toc\s*([1-9])$/i.exec(name)
  if (toc) return t('ribbonStyleTocN', { n: toc[1] })
  return name.charAt(0).toUpperCase() + name.slice(1)
}

/** card preview: the style's resolved face, weight, slant, color and caps at gallery scale */
type PreviewCss = Partial<
  Pick<
    CSSStyleDeclaration,
    | 'fontFamily'
    | 'fontSize'
    | 'fontStyle'
    | 'textDecoration'
    | 'fontVariant'
    | 'textTransform'
    | 'color'
  >
> & {
  fontWeight?: number
  /** the colour on a dark card, remapped like the dark page */
  darkColor?: string
}

export function stylePreviewCss(info: StyleInfo, docDefaults?: DocDefaults): PreviewCss {
  const d = info.display ?? {}
  const css: PreviewCss = {}
  const face = d.fontAscii ?? d.font
  if (face) css.fontFamily = cssFontFamily(face)
  if (info.type === 'paragraph') {
    const pt = (d.sizeHalfPoints ?? docDefaults?.sizeHalfPoints ?? 22) / 2
    css.fontSize = `${Math.min(20, Math.max(11, Math.round((pt * 15) / 11)))}px`
  }
  if (d.bold ?? docDefaults?.bold) css.fontWeight = 700
  if (d.italic ?? docDefaults?.italic) css.fontStyle = 'italic'
  const deco = [d.underline ? 'underline' : '', d.strike ? 'line-through' : ''].filter(Boolean)
  if (deco.length) css.textDecoration = deco.join(' ')
  if (d.caps === 'small') css.fontVariant = 'small-caps'
  else if (d.caps === 'all') css.textTransform = 'uppercase'
  const color = d.color ?? docDefaults?.color
  if (color && color !== 'auto') {
    css.color = `#${color}`
    css.darkColor = darkPageColor(css.color)
  }
  return css
}
