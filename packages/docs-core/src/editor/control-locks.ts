// SPDX-License-Identifier: Apache-2.0
// The locks of content controls (w:lock), kept at one place for every edit
// (docs/spec/docs-word-fidelity.md, 16.1).
import { showToast } from '@gladoffice/ui/toast-bus'
import { t } from '../i18n/locale'
import { Extension, type Editor } from '@tiptap/core'
import { controlLock, type ControlLock } from '@gladoffice/docx-engine'
import type { Node as PmNode } from '@tiptap/pm/model'
import { EditorState, Plugin, type Transaction } from '@tiptap/pm/state'
import type { Transform } from '@tiptap/pm/transform'
import { TRACK_IGNORE } from './revision-fields'

/** set on the transaction that writes fields' new results */
export const FIELD_UPDATE = 'fieldUpdate'
/** set on an edit of the person's that Track Changes does not record, and the locks still hold */
export const KEEPS_LOCKS = 'keepsLocks'

declare module '@tiptap/core' {
  interface Storage {
    /** why the last refused edit was refused, for the assistant's answer */
    controlLocks: { refused: string | null }
  }
}

const assistant = new WeakSet<Editor>()

export function assistantEdit<T>(editor: Editor, edit: () => T): T {
  assistant.add(editor)
  try {
    return edit()
  } finally {
    assistant.delete(editor)
  }
}

type Held = ControlLock & { from: number; to: number; inline: boolean }

const keepsContent = ({ lock }: ControlLock) => /^(sdtC|c)ontentLocked$/.test(lock)
const keepsControl = ({ lock }: ControlLock) => /^sdt(Content)?Locked$/.test(lock)

/** the controls around a node, outermost first; around a block only when one of them is locked */
function controlsAround({ attrs, marks, isInline }: PmNode): ControlLock[] {
  if (!isInline) {
    const json: string = attrs.sdtShell ?? attrs.cellSdt ?? ''
    return json.includes('"locks":') ? (JSON.parse(json).locks ?? []) : []
  }
  const around: ControlLock[] = []
  for (const { type, attrs } of marks) {
    if (type.name === 'ctrlCheckbox') around.push(controlLock(attrs.sdtPr))
    if (type.name === 'inlineSdt')
      for (let sdt = attrs; sdt; sdt = sdt.parent)
        around.unshift({ ...controlLock(sdt.pr), key: `inline ${sdt.key}` })
  }
  return around
}

const known = new WeakMap<PmNode, Map<string, Held>>()

/** the locked controls around and in a node, their places counted from its start */
function lockedIn(node: PmNode): Map<string, Held> {
  const before = known.get(node)
  if (before) return before
  const found = new Map<string, Held>()
  const start = node.type === node.type.schema.topNodeType ? 0 : 1
  node.forEach((child, offset) => {
    const at = start + offset
    for (const held of lockedIn(child).values())
      found.set(held.key, {
        ...held,
        from: found.get(held.key)?.from ?? at + held.from,
        to: at + held.to,
      })
  })
  for (const control of controlsAround(node))
    if (keepsContent(control) || keepsControl(control))
      found.set(control.key, { ...control, from: 0, to: node.nodeSize, inline: node.isInline })
  known.set(node, found)
  return found
}

/** what a control holds, with its format or without; of a group, not what its own controls hold */
function contentOf(doc: PmNode, { key, group, from, to }: Held, format: boolean): string {
  let out = ''
  doc.nodesBetween(from, to, (node, pos) => {
    if (pos < from) return true
    const inner = group && controlsAround(node).at(-1)
    if (inner && inner.key !== key) {
      if (!out.endsWith(`[${inner.key}]`)) out += `[${inner.key}]`
      return false
    }
    out += node.text ?? (node.isTextblock ? '\n' : node.type.name)
    if (format || (node.isLeaf && !node.isText))
      out += JSON.stringify([node.type.name, node.attrs, node.marks])
    return true
  })
  return out
}

/** why the edit is refused: the control and its lock; null when no lock stands against it */
export function lockRefusal(edit: Pick<Transform, 'before' | 'doc' | 'steps' | 'mapping'>) {
  const { before, doc, mapping } = edit
  const steps = edit.steps as { from?: number; to?: number }[]
  for (const held of lockedIn(before).values()) {
    const { key, name, from, to, inline } = held
    const control = `the content control${name && ` "${name}"`} is locked`
    const left = lockedIn(doc).get(key)
    if (left) {
      if (!keepsContent(held)) continue
      if (before.slice(from, to).eq(doc.slice(left.from, left.to))) continue
      // what Word does with a format given to more than the control is not known: it is made
      const format = !steps.some((step) => step.from! < from || step.to! > to)
      if (contentOf(before, held, format) === contentOf(doc, left, format)) continue
    } else {
      if (keepsControl(held))
        return {
          reason: `${control} and cannot be deleted`,
          notice: 'appControlDeleteLocked' as const,
        }
      const [start, end] = [mapping.mapResult(from, 1), mapping.mapResult(to, -1)]
      // the text of a control in a line, and no more, is its content
      const whole = !inline || start.deletedBefore || end.deletedAfter
      if (whole && start.pos >= end.pos) continue
    }
    return {
      reason: `${control}: its content cannot be edited`,
      notice: 'appControlContentLocked' as const,
    }
  }
  return null
}

/** whether no lock stands against this edit of the document */
export function locksAllow(doc: PmNode, edit: (tr: Transaction) => unknown): boolean {
  if (!lockedIn(doc).size) return true
  const { tr } = EditorState.create({ doc })
  edit(tr)
  return !lockRefusal(tr)
}

/** loading, layout, Undo, field updates, review decisions and what a plugin adds to an edit */
const passesLocks = (tr: Transaction): boolean =>
  tr.getMeta('addToHistory') === false ||
  (!!tr.getMeta(TRACK_IGNORE) && !tr.getMeta(KEEPS_LOCKS)) ||
  ['preventUpdate', 'history$', 'appendedTransaction', FIELD_UPDATE].some(
    (meta) => tr.getMeta(meta) !== undefined,
  )

export const ControlLocks = Extension.create<object, { refused: string | null }>({
  name: 'controlLocks',
  addStorage: () => ({ refused: null }),
  addProseMirrorPlugins() {
    const { storage } = this
    const filterTransaction = (tr: Transaction) => {
      const refusal = !tr.docChanged || passesLocks(tr) ? null : lockRefusal(tr)
      if (refusal) {
        storage.refused = refusal.reason
        if (!assistant.has(this.editor)) showToast(t(refusal.notice), 'info')
      }
      return !refusal
    }
    return [new Plugin({ filterTransaction })]
  },
})
