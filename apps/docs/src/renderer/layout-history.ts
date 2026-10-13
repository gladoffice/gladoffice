// SPDX-License-Identifier: Apache-2.0
/**
 * Page layout (section settings: size, orientation, margins, columns; mirror margins;
 * page color) lives in the controller, not in the editor's document, so the editor's
 * history never saw it. Each layout change now also sets the document node's `layout`
 * attribute to a new revision: one ordinary undoable step, ordered with typing. When
 * Undo or Redo moves that revision, the layout as it was at that revision comes back.
 */
import type { Editor } from '@tiptap/core'
import type { Node as PmNode } from '@tiptap/pm/model'
import { closeHistory } from '@tiptap/pm/history'
import { TRACK_IGNORE } from '@gladoffice/docs-core/editor/revisions'
import type { SectionSettings } from '@gladoffice/docx-engine'

export interface LayoutSnapshot {
  /** each section's settings, in order */
  settings: SectionSettings[]
  /** the final section's settings (what the save writes as the body's sectPr) */
  section: SectionSettings | null
  mirrorMargins: boolean
  pageColor: string | null
}

const revisionOf = (doc: PmNode): number => (doc.attrs.layout as number | null) ?? 0

export function createLayoutHistory() {
  let generation = -1
  const revisions = new Map<number, LayoutSnapshot>()
  let applied = 0
  let next = 1
  /** another document has been opened: its history starts empty */
  const sync = (doc: PmNode, current: number) => {
    if (current === generation) return
    generation = current
    revisions.clear()
    applied = revisionOf(doc)
  }
  return {
    /** a layout change was made: record it as one undoable step */
    record(editor: Editor, current: number, before: LayoutSnapshot, after: LayoutSnapshot) {
      if (JSON.stringify(before) === JSON.stringify(after)) return
      sync(editor.state.doc, current)
      const from = revisionOf(editor.state.doc)
      if (!revisions.has(from)) revisions.set(from, before)
      const revision = next++
      revisions.set(revision, after)
      applied = revision
      editor.view.dispatch(
        closeHistory(
          editor.state.tr.setDocAttribute('layout', revision).setMeta(TRACK_IGNORE, true),
        ),
      )
    },
    /** after a document change: the layout to restore when Undo or Redo moved it */
    follow(doc: PmNode, current: number): LayoutSnapshot | null {
      sync(doc, current)
      const revision = revisionOf(doc)
      if (revision === applied) return null
      applied = revision
      return revisions.get(revision) ?? null
    },
  }
}
