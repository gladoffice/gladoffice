// SPDX-License-Identifier: Apache-2.0
import type { DocDefaults, ParsedDocFull, StyleDisplay, StyleInfo } from '@gladoffice/docx-engine'
import { darkPageColor } from '@gladoffice/docs-core/editor/dark-page'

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
