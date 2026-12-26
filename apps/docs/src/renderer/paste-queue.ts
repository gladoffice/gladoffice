// SPDX-License-Identifier: Apache-2.0
/**
 * Pastes that wait: for the code that reads pastes (paste-html.ts, out of Docs' first open), or
 * for what that code awaits (Markdown, a picture). Each keeps its place in the document until
 * it lands, and the document counts as incomplete until then
 * (docs/spec/docs-native-clipboard.md, Loading).
 */
import { pasteReader, textOnlyPaste } from '@gladoffice/docs-core/editor/paste-source'
import { holdContent, isContentHeld } from '@gladoffice/docs-core/phased-content'
import { closeHistory } from '@tiptap/pm/history'
import type { SelectionBookmark, Transaction } from '@tiptap/pm/state'
import type { EditorView } from '@tiptap/pm/view'
import type { StoreUndo } from './document-controller.svelte'
import type { DocumentPanels } from './document-panels.svelte'

/** the code, once it is in; `load` never rejects */
export const pasteCode = {
  now: null as typeof import('./paste-html').createPasteHandling | null,
  load: (): Promise<unknown> =>
    import('./paste-html').then(
      ({ createPasteHandling }) => (pasteCode.now = createPasteHandling),
      () => null,
    ),
}
pasteReader.ready = () => pasteCode.load()

/** A place in the document; text put there later goes after it (`side` -1) or before it (1). */
interface Place {
  at: SelectionBookmark
  side: number
  /** at the limit of a save that waits; null once it holds no save */
  late?: (() => void) | null
}

/** Inserts `ready`'s value where the selection is now; without `late`, null at a save's limit. */
export type Hold = <T>(
  view: EditorView,
  ready: Promise<T | null>,
  late: (() => void) | null,
  insert: (value: T | null) => void,
) => void

/** A place after a change; when its selection was typed over, before the new text. */
function moved({ at, side }: Place, { before, mapping }: Transaction): SelectionBookmark {
  const { from } = at.resolve(before)
  const over = (pos: number) =>
    side < 0 && pos > from && mapping.mapResult(pos, -1).deletedBefore ? from : pos
  return at.map({
    map: (pos) => mapping.map(over(pos), side),
    mapResult: (pos) => mapping.mapResult(pos, side),
  } as typeof mapping)
}

/** What a paste reads of its event, which is empty once the event is over. */
function keep(source: DataTransfer) {
  const types = ['text/html', 'text/plain', 'text/rtf']
  const texts = new Map(types.map((type) => [type, source.getData(type)]))
  const items = Array.from(source.items ?? []).flatMap((item) => {
    const file = item.kind === 'file' && item.getAsFile()
    return file ? [{ type: item.type, getAsFile: () => file }] : []
  })
  return { getData: (type: string) => texts.get(type) ?? '', items }
}

/** `held`: a paste begins to wait, and with it the document is unsaved */
export function createPasteQueue(
  panels: DocumentPanels,
  withNextEdit: StoreUndo['withNextEdit'],
  held: () => void,
) {
  let handling: ReturnType<typeof import('./paste-html').createPasteHandling> | undefined
  const now = () => (handling ??= pasteCode.now?.(panels, hold, withNextEdit))
  /** the waiting pastes in document order where they share a place, and while one lands the
   *  user's own selection */
  let places: Place[] = []
  let landing: Place | null = null
  let release = () => {}

  function drop(...gone: Place[]): void {
    places = places.filter((place) => !gone.includes(place))
    if (places.every(({ late }) => late === null)) release()
    panels.forceRender()
  }

  function giveUp(): void {
    for (const place of places) {
      place.late?.()
      place.late = null
    }
    drop()
  }

  const hold: Hold = (view, ready, late, insert) => {
    const paste: Place = { at: view.state.selection.getBookmark(), side: -1 }
    paste.late = late ?? (() => land(view, paste, () => insert(null)))
    if (!isContentHeld(view)) release = holdContent(view, giveUp)
    held()
    // what a landing paste still awaits stays before the pastes made after it
    places.splice(landing ? places.indexOf(landing) + 1 : places.length, 0, paste)
    panels.forceRender()
    void ready.then((value) => land(view, paste, () => insert(value)))
  }

  function land(view: EditorView, paste: Place, insert: () => void): void {
    if (!places.includes(paste)) return
    if (view.isDestroyed) return drop(paste)
    // ProseMirror takes no paste while an input method composes
    if (view.composing) return void setTimeout(land, 50, view, paste, insert)
    const { state } = view
    const target = paste.at.resolve(state.doc)
    const user = { at: state.selection.getBookmark(), side: 1 }
    const here = target.eq(state.selection)
    const next = places
      .slice(places.indexOf(paste) + 1)
      .filter(({ at }) => at.resolve(state.doc).eq(target))
    // each paste is one Undo step
    view.dispatch(closeHistory(here ? state.tr : state.tr.setSelection(target)))
    landing = paste
    places.push(user)
    try {
      insert()
    } finally {
      landing = null
      for (const place of next) place.at = view.state.selection.getBookmark()
      const { tr } = view.state
      if (!here && places.includes(user))
        view.dispatch(tr.setSelection(user.at.resolve(tr.doc)).setStoredMarks(state.storedMarks))
      drop(paste, user)
    }
  }

  return {
    now,
    paste(view: EditorView, event: ClipboardEvent): boolean {
      const { clipboardData } = event
      if (!clipboardData || !view.editable) return false
      if (pasteCode.now) {
        view.dispatch(closeHistory(view.state.tr))
        now()!.arrives(event)
        return false
      }
      event.preventDefault()
      const data = keep(clipboardData)
      const again = Object.assign(new Event('paste') as ClipboardEvent, { clipboardData: data })
      // Shift makes a paste plain, except in Shift+Insert (ProseMirror's own rule and record)
      const { input } = view as unknown as { input: { shiftKey: boolean; lastKeyCode: number } }
      const plain = input.shiftKey && input.lastKeyCode !== 45
      // unlike the event sent again, these work in a document locked since the paste
      hold(view, pasteCode.load(), null, (code) => {
        const html = data.getData('text/html')
        const text = data.getData('text/plain')
        if (!code) return view.pasteText(textOnlyPaste(html, text, data.items.length > 0), again)
        now()!.arrives(again)
        if (html && !plain) view.pasteHTML(html, again)
        else view.pasteText(text, again)
      })
      return true
    },
    /** Keeps the waiting pastes in their places while the document changes. */
    follow(transactions: readonly Transaction[]): void {
      for (const tr of transactions) {
        // another document in this editor
        if (places.length && tr.getMeta('preventUpdate') !== undefined) drop(...places)
        for (const place of tr.docChanged ? places : []) place.at = moved(place, tr)
      }
    },
  }
}
