// SPDX-License-Identifier: Apache-2.0
import { Compartment, EditorState, StateEffect } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import type { EditorOutputReservation, Reply } from '@gladoffice/platform'

/**
 * `EditorHandle.reserveAgentOutput` for Code & Text: while held, every document
 * change is filtered out of CodeMirror's transactions, the view is read-only and
 * not editable (input waits visibly), and `assertWritable` refuses saves.
 */
export function createCodeOutputReservation(options: {
  view(): EditorView | undefined
  /** Unsaved edits since open or the last save: an edited output is never reserved. */
  edited(): boolean
}) {
  const compartment = new Compartment()
  const lock = [
    EditorState.readOnly.of(true),
    EditorView.editable.of(false),
    EditorState.transactionFilter.of((tr) => (tr.docChanged ? [] : tr)),
  ]
  let installed: EditorView | undefined
  let held: EditorOutputReservation | undefined
  let disposed = false
  const configure = (view: EditorView, locked: boolean) => {
    if (installed !== view) {
      installed = view
      view.dispatch({ effects: StateEffect.appendConfig.of(compartment.of(locked ? lock : [])) })
    } else view.dispatch({ effects: compartment.reconfigure(locked ? lock : []) })
  }
  const conflict = (message: string): Reply<EditorOutputReservation> => ({
    ok: false,
    code: 'conflict',
    message,
  })
  return {
    get held() {
      return !!held
    },
    /** Every save path calls this first. */
    assertWritable() {
      if (held) throw new Error('This document is reserved while an AI run is undone')
    },
    reserve(): Reply<EditorOutputReservation> {
      if (disposed) return { ok: false, code: 'disposed', message: 'The editor is closed' }
      const view = options.view()
      if (!view) return conflict('The editor is still opening')
      if (held) return conflict('The document is already reserved')
      if (options.edited()) return conflict('The document has unsaved edits')
      configure(view, true)
      const reservation: EditorOutputReservation = {
        release() {
          if (held !== reservation) return
          held = undefined
          if (!disposed) configure(view, false)
        },
      }
      held = reservation
      return { ok: true, value: reservation }
    },
    dispose() {
      disposed = true
      held = undefined
    },
  }
}
