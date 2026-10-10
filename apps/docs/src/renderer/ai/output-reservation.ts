// SPDX-License-Identifier: Apache-2.0
import type { Editor } from '@tiptap/core'
import { Plugin, PluginKey } from '@tiptap/pm/state'
import type { EditorOutputReservation, Reply } from '@gladoffice/platform'

const installed = new WeakSet<Editor>()
const gates = new WeakMap<Editor, { held: boolean }>()

/**
 * `EditorHandle.reserveAgentOutput` for Docs. While held, every editor transaction
 * that carries a step (body text, document attributes and the controller-store
 * history steps) is filtered out, the mount refuses save and recovery capture
 * through `assertWritable`, and the editor root is `inert` so input waits visibly.
 * Acquisition needs a loaded, idle and unedited document.
 */
export function createDocsOutputReservation(options: {
  editor(): Editor | undefined
  /** Loaded, serializer registered, no queued save/capture/adoption. */
  idle(): boolean
  /** The editor's own unsaved-change state, ahead of any dirty message in flight. */
  dirty(): boolean
  container: HTMLElement
}) {
  const initialInert = options.container.inert === true
  let held: { editor: Editor; reservation: EditorOutputReservation } | undefined
  let disposed = false
  const conflict = (message: string): Reply<EditorOutputReservation> => ({
    ok: false,
    code: 'conflict',
    message,
  })
  const install = (editor: Editor) => {
    if (installed.has(editor)) return
    const gate = { held: false }
    gates.set(editor, gate)
    editor.registerPlugin(
      new Plugin({
        key: new PluginKey('gladofficeOutputReservation'),
        filterTransaction: (tr) => !gate.held || tr.steps.length === 0,
      }),
    )
    installed.add(editor)
  }
  const end = () => {
    if (!held) return
    const gate = gates.get(held.editor)
    if (gate) gate.held = false
    held = undefined
    options.container.inert = initialInert
  }
  return {
    get held() {
      return !!held
    },
    /** Every save and recovery path calls this first. */
    assertWritable() {
      if (held) throw new Error('This document is reserved while an AI run is undone')
    },
    reserve(): Reply<EditorOutputReservation> {
      if (disposed) return { ok: false, code: 'disposed', message: 'This document is closed' }
      const editor = options.editor()
      if (!editor || editor.isDestroyed || !options.idle())
        return conflict('The document is still opening or saving')
      if (held) return conflict('The document is already reserved')
      if (options.dirty()) return conflict('The document has unsaved edits')
      install(editor)
      gates.get(editor)!.held = true
      const reservation: EditorOutputReservation = {
        release() {
          if (held?.reservation === reservation) end()
        },
      }
      held = { editor, reservation }
      options.container.inert = true
      return { ok: true, value: reservation }
    },
    dispose() {
      end()
      disposed = true
    },
  }
}
