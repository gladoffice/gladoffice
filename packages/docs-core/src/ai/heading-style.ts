// SPDX-License-Identifier: Apache-2.0
import type { Editor } from '@tiptap/core'
import type { Node as PmNode } from '@tiptap/pm/model'
import type { StyleInfo } from '@gladoffice/docx-engine'
import { headingLevelOf } from '../editor/headings'

/**
 * The open document's paragraph style for a heading level: the first style with that
 * heading level, the same pick the docx parser makes for `headingStyleIds`, which the
 * generator writes for a heading without a styleId. Giving AI-made headings this id at
 * once makes the live view (the `[data-style]` rules) match the saved file.
 * Null when the document has no style for the level.
 */
export function headingStyleIdFor(editor: Editor, level: number): string | null {
  const styles = (editor.storage as { listNumbering?: { styles?: Map<string, StyleInfo> } })
    .listNumbering?.styles
  for (const info of styles?.values() ?? []) if (info.headingLevel === level) return info.styleId
  return null
}

/** The heading level of a block of the open document (headingLevelOf with its styles). */
export const headingLevelIn = (editor: Editor, node: PmNode): number | undefined =>
  headingLevelOf(node.type.name, node.attrs, editor.storage.listNumbering?.styles)

type NumberedStyles = ReadonlyMap<
  string,
  Pick<StyleInfo, 'headingLevel' | 'headingOutlineOff' | 'numPr'>
>

/**
 * A numbered heading's attributes at another level: a number of its own stays, one its style gives
 * becomes that of the same list's style. Null when it is no numbered heading, or no style of the
 * level gives a number.
 */
export function numberedHeadingAt(
  styles: NumberedStyles | undefined,
  node: PmNode,
  level: number,
): Record<string, unknown> | null {
  const { attrs } = node
  if (node.type.name !== 'docListItem' || !headingLevelOf('docListItem', attrs, styles)) return null
  const at = [...(styles ?? [])].filter(([, s]) => s.headingLevel === level && !s.headingOutlineOff)
  if (!at.length) return { ...attrs, outlineLevel: level }
  const numberOf = (numPr: StyleInfo['numPr']) => (numPr === 'none' ? undefined : numPr)
  const given = numberOf(styles!.get(String(attrs.styleId))?.numPr)
  if (given?.numId !== attrs.numId || given?.ilvl !== attrs.ilvl)
    return { ...attrs, styleId: at[0]![0], outlineLevel: null }
  for (const [styleId, { numPr }] of at)
    if (numberOf(numPr)?.numId === given!.numId)
      return { ...attrs, ...numberOf(numPr), styleId, outlineLevel: null }
  return null
}

interface JsonBlock {
  type: string
  attrs?: Record<string, unknown>
}

/** Fills styleId on top-level heading JSON blocks that have none (AI insertions). */
export function withHeadingStyles<T extends JsonBlock>(editor: Editor, nodes: T[]): T[] {
  return nodes.map((n) => {
    if (n.type !== 'docHeading' || n.attrs?.styleId) return n
    const styleId = headingStyleIdFor(editor, Number(n.attrs?.level) || 1)
    return styleId ? { ...n, attrs: { ...n.attrs, styleId } } : n
  })
}
