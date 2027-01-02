// SPDX-License-Identifier: Apache-2.0
import type { DocDefaults, ParsedDocFull, StyleDisplay, StyleInfo } from '@gladoffice/docx-engine'
import { darkPageColor } from '@gladoffice/docs-core/editor/dark-page'
import {
  paraBorderCss,
  paraBorderPadding,
  paraBorderPaddingDecls,
} from '@gladoffice/docs-core/editor/hf-dom'
import {
  firstLineDecls,
  paraBoxDecls,
  sideLineDecls,
  startIndentDecls,
} from '@gladoffice/docs-core/editor/para-box'

/** lines laid out on list geometry: list items and the numbered stray line of a textbox anchor */
const LIST_LINES = '.doc-li, .doc-li-stray'

/** the rules for a style's indent, first line and box, which list items lay out their own way */
export function styleIndentRules(styleId: string, d: StyleDisplay): string[] {
  const s = `[data-style="${CSS.escape(styleId)}"]`
  const rules: string[] = []
  // first-line indent must not hit list items (hanging is expressed by the
  // marker box; a style text-indent double-shifts the first line and leaks
  // into the ::before marker) — w:hanging feeds the fallback chain instead
  if (d.indentFirstLineTwips != null) {
    const pt = (d.indentFirstLineTwips / 20).toFixed(1)
    rules.push(`.doc-page ${s}:not(${LIST_LINES}) { ${firstLineDecls(pt).join(';')} }`)
    if (d.indentFirstLineTwips < 0)
      rules.push(`.doc-page :is(${LIST_LINES})${s} { --style-li-hang:${pt.slice(1)}pt }`)
  }
  // Word merges indents per property (direct ind > numbering level ind > style ind), never
  // adds them: list items run on --li-left geometry, so the style indent must not also apply
  // as a margin — it only feeds the --li-left fallback chain (styles.css)
  if (d.indentLeftTwips != null) {
    const pt = (d.indentLeftTwips / 20).toFixed(1)
    rules.push(
      `.doc-page ${s}:not(${LIST_LINES}) { ${startIndentDecls(pt).join(';')} }`,
      `.doc-page :is(${LIST_LINES})${s} { --style-li-left:${pt}pt }`,
    )
  }
  if (d.borderSides || (d.shadingFill && d.shadingFill !== 'auto')) {
    const sides = (['l', 'r'] as const).flatMap((side) => {
      const line = d.borderSides?.[side]
      return line ? sideLineDecls(side, line, parseFloat(paraBorderCss(line))) : []
    })
    const decls = [...sides, ...paraBoxDecls(true)].join(';')
    rules.push(`.doc-page ${s}:not(${LIST_LINES}, .doc-para-frame) { ${decls} }`)
    const drawn = (['l', 'r'] as const).filter((side) => d.borderSides?.[side]).join('')
    const inside = paraBorderPaddingDecls(paraBorderPadding(drawn)).join(';')
    if (inside)
      rules.push(
        `:is(.page-hf-editor ${s}:not(${LIST_LINES}), .doc-page ${s}.doc-para-frame) { ${inside} }`,
      )
  }
  return rules
}

/** the style's w:basedOn chain ends at the default paragraph style (it inherits Normal) */
export function chainReachesDefault(styles: Map<string, StyleInfo>, info: StyleInfo): boolean {
  const seen = new Set<string>()
  let cur: StyleInfo | undefined = info
  while (cur && !seen.has(cur.styleId)) {
    if (cur.isDefault) return true
    seen.add(cur.styleId)
    cur = cur.basedOn ? styles.get(cur.basedOn) : undefined
  }
  return false
}

/**
 * A style rule's colour, weight and slant (light and dark page). A paragraph style off the
 * Normal chain takes the document defaults, not the character format Normal puts on
 * .doc-page (docs-word-fidelity.md 9, Rec2015_018); its size is reset the same way.
 */
export function styleRunDecls(
  styles: Map<string, StyleInfo>,
  info: StyleInfo,
  d: StyleDisplay,
  normal: StyleDisplay | undefined,
  docDef: DocDefaults | undefined,
): { decls: string[]; darkDecls: string[] } {
  const decls: string[] = []
  const darkDecls: string[] = []
  const off =
    info.type === 'paragraph' && !info.isDefault && !chainReachesDefault(styles, info)
      ? normal
      : undefined
  if (off?.sizeHalfPoints && !d.sizeHalfPoints && !info.headingLevel) {
    const pt = (docDef?.sizeHalfPoints ?? 20) / 2
    decls.push(`font-size:${pt}pt`, `--doc-base-fs:${pt}pt`)
  }
  const color = d.color ?? (off?.color ? (docDef?.color ?? 'auto') : undefined)
  if (color === 'auto') decls.push('color:var(--docs-paper-ink)')
  else if (color) {
    decls.push(`color:#${color}`)
    darkDecls.push(`color:${darkPageColor(color)}`)
  }
  // explicit off (w:val="0") must out-rule an inherited on from .doc-page defaults
  const bold = d.bold ?? (off?.bold ? (docDef?.bold ?? false) : undefined)
  if (bold) decls.push('font-weight:600')
  else if (bold === false) decls.push('font-weight:400')
  const italic = d.italic ?? (off?.italic ? (docDef?.italic ?? false) : undefined)
  if (italic) decls.push('font-style:italic')
  else if (italic === false) decls.push('font-style:normal')
  return { decls, darkDecls }
}

/** The paragraphs of a style. A list item made here names none until its save gives it the list one. */
export function spacedAs(styleId: string, parsed: ParsedDocFull): string {
  const styled = `[data-style="${CSS.escape(styleId)}"]`
  return styleId === parsed.listParagraphStyleId
    ? `:is(${styled}, .doc-li:not([data-style], [data-idx]))`
    : styled
}
