// SPDX-License-Identifier: Apache-2.0
/**
 * A paste before the code that reads pastes is in (paste-html.ts, out of Docs' first open):
 * what the clipboard event holds is kept, as it ends with the event, and pasted where the
 * selection was once the code is in (docs/spec/docs-native-clipboard.md, Loading).
 */
import { pasteReader } from '@gladoffice/docs-core/editor/paste-source'
import { closeHistory } from '@tiptap/pm/history'
import { TextSelection, type SelectionBookmark, type Transaction } from '@tiptap/pm/state'
import type { EditorView } from '@tiptap/pm/view'
import type { DocumentPanels } from './document-panels.svelte'

/** the code, once it is in; `load` never rejects */
export const pasteCode = {
  now: null as typeof import('./paste-html') | null,
  load: (): Promise<unknown> =>
    import('./paste-html').then(
      (module) => (pasteCode.now = module),
      () => null,
    ),
}
pasteReader.ready = () => pasteCode.load()

interface Place {
  at: SelectionBookmark
}
interface Waiting extends Place {
  view: EditorView
  shift: boolean
  data: Pick<DataTransfer, 'getData'>
}

/** Everything a paste reads of its event; `textOnly` when the code cannot load. */
function keep(source: DataTransfer) {
  const texts = new Map(
    ['text/html', 'text/plain', 'text/rtf'].map((type) => [type, source.getData(type)]),
  )
  const items = Array.from(source.items ?? [])
    .filter((item) => item.kind === 'file')
    .map((item) => ({ type: item.type, file: item.getAsFile() }))
  return {
    getData: (type: string) =>
      pasteCode.now || type === 'text/plain' ? (texts.get(type) ?? '') : '',
    files: items.map(({ file }) => file),
    items: items.map(({ type, file }) => ({ type, kind: 'file', getAsFile: () => file })),
  }
}

/** ProseMirror's own record of the Shift key, which makes a paste plain */
const keys = (view: EditorView) => (view as unknown as { input: { shiftKey: boolean } }).input

/** A place after a change: new text there goes after it (`side` -1) or before it (1). */
function moved(at: SelectionBookmark, tr: Transaction, side: number): SelectionBookmark {
  const { from, to, empty } = at.resolve(tr.before)
  // what was selected is typed over: the paste goes before the new text
  if (!empty && side < 0 && tr.mapping.mapResult(to, -1).deletedBefore)
    return TextSelection.near(tr.doc.resolve(tr.mapping.map(from, -1))).getBookmark()
  return at.map({
    map: (pos) => tr.mapping.map(pos, side),
    mapResult: (pos) => tr.mapping.mapResult(pos, side),
  } as Transaction['mapping'])
}

export function createPasteQueue(panels: DocumentPanels) {
  let handling: import('./paste-html').PasteHandling | undefined
  /** the paste handling, once it is in */
  const now = () => (handling ??= pasteCode.now?.createPasteHandling(panels))
  const waiting: Waiting[] = []
  /** the places to keep up with the document, and the side of a place new text goes to */
  let places: Place[] = waiting
  let side = -1
  let replaying = false
  /** whether the document changed after the last waiting paste */
  let changed = false

  function pasteWaiting(): void {
    const view = waiting[0]?.view
    if (!view) return
    if (view.isDestroyed || !view.editable) {
      waiting.length = 0
      return
    }
    // ProseMirror takes no paste while an input method composes
    if (view.composing) return void setTimeout(pasteWaiting, 50)
    const { at, data, shift } = waiting.shift()!
    const { state } = view
    const target = at.resolve(state.doc)
    const user: Place = { at: state.selection.getBookmark() }
    const here = target.eq(state.selection)
    const next = waiting.filter((paste) => paste.at.resolve(state.doc).eq(target))
    // each paste is one Undo step
    view.dispatch(closeHistory(here ? state.tr : state.tr.setSelection(target)))
    places = [...waiting, user]
    side = 1
    replaying = true
    const input = keys(view)
    const held = input.shiftKey
    input.shiftKey = shift
    const event = new Event('paste', { cancelable: true })
    Object.defineProperty(event, 'clipboardData', { value: data })
    try {
      view.dom.dispatchEvent(event)
    } finally {
      input.shiftKey = held
      replaying = false
      side = -1
      places = waiting
    }
    const after = view.state.selection.getBookmark()
    for (const paste of next) paste.at = after
    if (!here) view.dispatch(view.state.tr.setSelection(user.at.resolve(view.state.doc)))
    pasteWaiting()
  }

  function wait(view: EditorView, event: Event, source: DataTransfer): true {
    event.preventDefault()
    const at = view.state.selection.getBookmark()
    waiting.push({
      view,
      at,
      shift: event.type === 'paste' && keys(view).shiftKey,
      data: keep(source),
    })
    changed = false
    if (waiting.length === 1) void pasteCode.load().then(pasteWaiting)
    return true
  }

  return {
    now,
    paste(view: EditorView, event: ClipboardEvent): boolean {
      const data = event.clipboardData
      if (!replaying && data && view.editable && (!pasteCode.now || waiting.length))
        return wait(view, event, data)
      now()?.arrives(event)
      return false
    },
    /** HTML dropped from another window is pasted at the drop point; files are handleDrop's */
    drop(view: EditorView, event: DragEvent): boolean {
      const data = event.dataTransfer
      if (pasteCode.now || !data || view.dragging || !view.editable) return false
      if (data.files.length || !data.getData('text/html')) return false
      const point = view.posAtCoords({ left: event.clientX, top: event.clientY })
      if (!point) return false
      const near = TextSelection.near(view.state.doc.resolve(point.pos))
      view.dispatch(view.state.tr.setSelection(near))
      return wait(view, event, data)
    },
    /** Undo right after a paste that still waits takes that paste back */
    keydown(_view: EditorView, event: KeyboardEvent): boolean {
      const undo = (event.ctrlKey || event.metaKey) && !event.shiftKey && !event.altKey
      if (!undo || event.key.toLowerCase() !== 'z' || !waiting.length || changed) return false
      event.preventDefault()
      waiting.pop()
      return true
    },
    /** Keeps the waiting pastes in their places while the document changes. */
    follow(transactions: readonly Transaction[]): void {
      for (const tr of places.length ? transactions : []) {
        // another document in this editor
        if (tr.getMeta('preventUpdate') !== undefined) waiting.length = 0
        if (!tr.docChanged) continue
        if (!replaying) changed = !tr.getMeta('history$')
        for (const place of places) place.at = moved(place.at, tr, side)
      }
    },
  }
}
