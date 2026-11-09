// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import type { Editor } from '@tiptap/core'
import type { Node as PmNode } from '@tiptap/pm/model'
import type { Transaction } from '@tiptap/pm/state'
import type { StyleInfo, StyleUpsert } from '@gladoffice/docx-engine'
import {
  defaultParagraphStyleId,
  headingStyleId,
  missingBuiltInUpsert,
  type StyleMap,
} from './style-gallery'

/** adds a style definition to the document (the style upserts); an error message, or null */
type AddStyleDefinition = (up: StyleUpsert) => string | null

/** a built-in the document lacks gets its definition first; true when the style id may be applied */
function ensureDefined(
  info: Pick<StyleInfo, 'styleId'>,
  styles: StyleMap | undefined,
  addDefinition?: AddStyleDefinition,
): boolean {
  if (styles?.has(info.styleId)) return true
  const up = missingBuiltInUpsert(info, styles)
  return !!up && !!addDefinition && addDefinition(up) === null
}

/** Word's Quick Style gallery keys on the shortcuts (Opt+Cmd+0..3) */
export function applyParagraphStyle(
  editor: Editor,
  key: 'p' | 'h1' | 'h2' | 'h3',
  styles?: StyleMap,
  addDefinition?: AddStyleDefinition,
): void {
  if (editor.isDestroyed || !editor.isEditable) return
  const level = key === 'p' ? null : Number(key.slice(1))
  let styleId = level ? headingStyleId(styles, level) : defaultParagraphStyleId(styles)
  if (level && !styleId && ensureDefined({ styleId: `Heading${level}` }, styles, addDefinition))
    styleId = `Heading${level}`
  applyParagraphStyleId(editor, styleId ?? null, level)
}

/** mark types Word counts as direct character formatting when a paragraph style is applied */
const DIRECT_MARKS = ['bold', 'italic', 'underline', 'strike'] as const
const DIRECT_TEXT_STYLE_ATTRS = ['color', 'sizeHalfPoints', 'font', 'fontAscii'] as const

/**
 * Word's rule for direct character formatting under a new paragraph style: a
 * property covering more than half of the paragraph's text is dropped from the
 * whole paragraph (it was standing in for the style), a smaller run keeps it.
 */
function shedMajorityDirectFormatting(tr: Transaction, pos: number): void {
  const node = tr.doc.nodeAt(pos)
  if (!node?.isTextblock) return
  const total = node.textContent.length
  if (total === 0) return
  const covered = new Map<string, number>()
  node.forEach((child) => {
    if (!child.isText) return
    const len = child.text!.length
    for (const m of child.marks) {
      if ((DIRECT_MARKS as readonly string[]).includes(m.type.name)) {
        covered.set(m.type.name, (covered.get(m.type.name) ?? 0) + len)
      } else if (m.type.name === 'docTextStyle') {
        for (const a of DIRECT_TEXT_STYLE_ATTRS) {
          if (m.attrs[a] != null) covered.set(`ts:${a}`, (covered.get(`ts:${a}`) ?? 0) + len)
        }
      }
    }
  })
  const shed = [...covered].filter(([, n]) => n * 2 > total).map(([k]) => k)
  if (shed.length === 0) return
  const start = pos + 1
  const end = pos + node.nodeSize - 1
  const schema = tr.doc.type.schema
  for (const k of shed) if (!k.startsWith('ts:')) tr.removeMark(start, end, schema.marks[k])
  const attrsToClear = shed.filter((k) => k.startsWith('ts:')).map((k) => k.slice(3))
  if (attrsToClear.length === 0) return
  const type = schema.marks.docTextStyle
  const jobs: Array<{ from: number; to: number; attrs: Record<string, unknown> | null }> = []
  node.forEach((child, offset) => {
    const m = child.marks.find((mm) => mm.type === type)
    if (!m || !attrsToClear.some((a) => m.attrs[a] != null)) return
    const attrs = { ...m.attrs }
    for (const a of attrsToClear) attrs[a] = null
    const keep = Object.values(attrs).some((v) => v != null && v !== false)
    jobs.push({
      from: start + offset,
      to: start + offset + child.nodeSize,
      attrs: keep ? attrs : null,
    })
  })
  for (const job of jobs) {
    tr.removeMark(job.from, job.to, type)
    if (job.attrs) tr.addMark(job.from, job.to, type.create(job.attrs))
  }
}

/**
 * Put a paragraph style on every paragraph the selection touches: a heading
 * style makes docHeading nodes, another style turns headings back into
 * paragraphs; list items keep their numbering unless they become headings.
 * Not for textbox sub-editors (no docHeading in their schema).
 */
export function applyParagraphStyleId(
  editor: Editor,
  styleId: string | null,
  headingLevel: number | null,
): void {
  if (editor.isDestroyed || !editor.isEditable) return
  editor
    .chain()
    .focus()
    .command(({ tr, state }) => {
      const { from, to } = tr.selection
      const schema = state.schema
      const targets: Array<{ pos: number; node: PmNode }> = []
      tr.doc.nodesBetween(from, to, (node, pos) => {
        if (!node.isTextblock) return true
        if (
          node.type.name === 'docParagraph' ||
          node.type.name === 'docHeading' ||
          node.type.name === 'docListItem'
        )
          targets.push({ pos, node })
        return false
      })
      for (const { pos, node } of targets) {
        let type = headingLevel
          ? schema.nodes.docHeading
          : node.type.name === 'docHeading'
            ? schema.nodes.docParagraph
            : node.type
        const $p = tr.doc.resolve(pos)
        if (type !== node.type && !$p.parent.canReplaceWith($p.index(), $p.index() + 1, type))
          type = node.type
        const attrs: Record<string, unknown> = { ...node.attrs, styleId }
        if (type === schema.nodes.docHeading) {
          attrs.level = headingLevel ?? node.attrs.level
          attrs.outlineOnly = null
        }
        tr.setNodeMarkup(pos, type === node.type ? undefined : type, attrs)
        shedMajorityDirectFormatting(tr, pos)
      }
      return targets.length > 0
    })
    .run()
}

/**
 * Gallery / Styles pane click: a character style toggles on the selection (the
 * textbox sub-editor when one is active), a paragraph style goes on the
 * paragraphs. A built-in the document does not define is added first
 * (docs/spec/docs-built-in-styles.md); without a definition only the node type changes.
 */
export function applyGalleryStyle(
  editor: Editor,
  sub: Editor | null,
  info: StyleInfo,
  styles: StyleMap | undefined,
  activeCharStyleId: string | null,
  addDefinition?: AddStyleDefinition,
): void {
  if (editor.isDestroyed || !editor.isEditable || sub?.isDestroyed || (sub && !sub.isEditable))
    return
  if (info.type === 'character') {
    const ed = sub ?? editor
    if (activeCharStyleId === info.styleId) ed.chain().focus().unsetMark('docTextStyle').run()
    else if (ensureDefined(info, styles, addDefinition))
      ed.chain().focus().setMark('docTextStyle', { styleId: info.styleId }).run()
    return
  }
  if (sub) return
  const styleId = ensureDefined(info, styles, addDefinition) ? info.styleId : null
  applyParagraphStyleId(editor, styleId, info.headingLevel ?? null)
}

/** attrs of the paragraph-like node at the cursor */
export function activeParaAttrs(editor: Editor): Record<string, unknown> {
  if (editor.isActive('docHeading')) return editor.getAttributes('docHeading')
  if (editor.isActive('docListItem')) return editor.getAttributes('docListItem')
  return editor.getAttributes('docParagraph')
}
