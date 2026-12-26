// SPDX-License-Identifier: Apache-2.0
import type { Editor, EditorEvents } from '@tiptap/core'
import { closeHistory } from '@tiptap/pm/history'
import type { EditorView } from '@tiptap/pm/view'
import { GapCursor } from '@tiptap/pm/gapcursor'
import { Selection, type SelectionBookmark, type Transaction } from '@tiptap/pm/state'
import { showToast } from '@gladoffice/ui/toast-bus'
import { trustedHtml } from '@gladoffice/platform/trusted-types'
import { getLang, t } from '../i18n/locale'

/** Our own copies (and any other ProseMirror editor's) carry a data-pm-slice
 *  wrapper; explicit run payloads carry data-doc-style. Everything else is a
 *  foreign fragment: browsers, Word, spreadsheets. */
export function isForeignPasteHtml(html: string): boolean {
  return !html.includes('data-pm-slice') && !html.includes('data-doc-style')
}

type Borders = Record<string, { style: string; szEighths?: number; color?: string }>

/** The reading of pasted HTML, out of Docs' first open (docs/spec/docs-native-clipboard.md,
 *  Loading): the app says how to load it, and it says how to read a cell's borders. */
export const pasteReader = {
  /** never rejects */
  ready: (): Promise<unknown> => Promise.resolve(),
  cellBorders: (_cell: HTMLElement): Borders | null => null,
  control: (_el: HTMLElement): Record<string, unknown> | false => false,
  /** a header's or text box's paste, which says what it leaves out: all pictures, until loaded */
  pictures: (html: string): string => {
    if (isForeignPasteHtml(html) && UNREAD.test(html)) noteMissingPictures()
    return html
  },
}

/** a picture named by an address no page can read (Word's `file:`) */
const UNREAD = /<img\b[^>]*?\ssrc\s*=\s*(?!["']?\s*(?:https?:|data:|\/\/)|["']\s*["']|>)/i

/** Says that pictures of a paste are missing. */
export function noteMissingPictures(): void {
  void import('../i18n/strings-paste').then(
    ({ pasteStrings }) => showToast(pasteStrings[getLang()].missing, 'info'),
    () => {},
  )
}

/** The text of a paste when the code that reads pastes cannot load; says what is left out. */
export function textOnlyPaste(html: string, text: string, files: boolean): string {
  // the pictures' notice takes the place of this one, if its text can load
  if (files || html) showToast(`${t('appPaste')}: ${t('appPasteTextOnly')}`, 'info')
  if (files || /<img\b/i.test(html)) noteMissingPictures()
  const page = new window.DOMParser().parseFromString(trustedHtml(html), 'text/html')
  return text || (page.body.textContent ?? '')
}

/** transformPastedHTML of the header and text-box editors */
export const namePastedMissing = (html: string) => pasteReader.pictures(html)

/** A place after a change; when its selection was typed over, before the new text. */
export function moved(at: SelectionBookmark, side: number, { before, mapping }: Transaction) {
  const { from } = at.resolve(before)
  const over = (pos: number) =>
    side < 0 && pos > from && mapping.mapResult(pos, -1).deletedBefore ? from : pos
  return at.map({
    map: (pos) => mapping.map(over(pos), side),
    mapResult: (pos) => mapping.mapResult(pos, side),
  } as typeof mapping)
}

/** A place in the document; text put there later goes after it (`side` -1) or before it (1). */
export interface Place {
  at: SelectionBookmark
  side: number
  /** at the limit of a save that waits; null once it holds no save */
  late?: (() => void) | null
}

/** While the paste lands, the bookmark follows the user's newer selection. */
export function insertAt(
  view: EditorView,
  places: Place[],
  place: Place,
  target: Selection,
  insert: () => void | boolean,
) {
  const { state } = view
  const next = places
    .slice(places.indexOf(place) + 1)
    .filter(({ at }) => at.resolve(state.doc).eq(target))
  const here = target.eq(state.selection)
  place.at = state.selection.getBookmark()
  place.side = 1
  // each paste is one Undo step
  view.dispatch(closeHistory(here ? state.tr : state.tr.setSelection(target)))
  const done = insert()
  for (const later of next) later.at = view.state.selection.getBookmark()
  const { tr } = view.state
  if (!here) tr.setSelection(place.at.resolve(tr.doc)).setStoredMarks(state.storedMarks)
  view.dispatch(closeHistory(tr))
  return done !== false
}

const pictures = new WeakMap<Editor, Place[]>()

/** The selection a clipboard or picture read started on, mapped as for a native paste. */
export function withPlace<T>(
  editor: Editor,
  kind: 'picture' | 'paste',
  read: (insert: (action: () => void | boolean) => boolean) => Promise<T>,
) {
  const { selection } = editor.state
  const place = { at: selection.getBookmark(), side: -1 }
  const ordered = kind === 'picture' && selection.empty
  const places = (ordered && pictures.get(editor)) || []
  if (ordered) pictures.set(editor, places)
  places.push(place)
  let replaced = false
  const follow = ({ transaction, appendedTransactions }: EditorEvents['transaction']) => {
    for (const tr of [transaction, ...appendedTransactions]) {
      if (tr.getMeta('preventUpdate') !== undefined) replaced = true
      if (!tr.docChanged) continue
      if (ordered && place.side < 0) {
        // A text bookmark would skip past the next picture when the paragraph disappears.
        const $pos = tr.doc.resolve(tr.mapping.map(place.at.resolve(tr.before).from, -1))
        const text = $pos.parent.inlineContent || $pos.nodeBefore?.isTextblock
        place.at = (text ? Selection.near($pos, -1) : new GapCursor($pos)).getBookmark()
      } else place.at = moved(place.at, place.side, tr)
    }
  }
  editor.on('transaction', follow)
  return read((insert) => {
    if (replaced || editor.isDestroyed || !editor.isEditable) return false
    const target = place.at.resolve(editor.state.doc)
    if (!target.content().eq(selection.content())) return false
    return insertAt(editor.view, places, place, target, insert)
  }).finally(() => {
    places.splice(places.indexOf(place), 1)
    editor.off('transaction', follow)
  })
}
