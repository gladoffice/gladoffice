// SPDX-License-Identifier: Apache-2.0
import type { Editor, EditorEvents } from '@tiptap/core'
import { closeHistory } from '@tiptap/pm/history'
import type { EditorView } from '@tiptap/pm/view'
import type { SelectionBookmark, Transaction } from '@tiptap/pm/state'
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

/** While the paste lands, the bookmark follows the user's newer selection. */
export function insertAt(
  view: EditorView,
  place: { at: SelectionBookmark; side: number },
  insert: () => void | boolean,
) {
  const { state } = view
  const target = place.at.resolve(state.doc)
  const here = target.eq(state.selection)
  place.at = state.selection.getBookmark()
  place.side = 1
  // each paste is one Undo step
  view.dispatch(closeHistory(here ? state.tr : state.tr.setSelection(target)))
  const done = insert()
  const { tr } = view.state
  if (!here) tr.setSelection(place.at.resolve(tr.doc)).setStoredMarks(state.storedMarks)
  view.dispatch(closeHistory(tr))
  return done !== false
}

/** The selection a clipboard or picture read started on, mapped as for a native paste. */
export function withPlace<T>(
  editor: Editor,
  read: (insert: (action: () => void | boolean) => boolean) => Promise<T>,
) {
  const { selection } = editor.state
  const place = { at: selection.getBookmark(), side: -1 }
  let replaced = false
  const follow = ({ transaction, appendedTransactions }: EditorEvents['transaction']) => {
    for (const tr of [transaction, ...appendedTransactions]) {
      if (tr.getMeta('preventUpdate') !== undefined) replaced = true
      if (tr.docChanged) place.at = moved(place.at, place.side, tr)
    }
  }
  editor.on('transaction', follow)
  return read((insert) => {
    if (replaced || editor.isDestroyed || !editor.isEditable) return false
    if (!place.at.resolve(editor.state.doc).content().eq(selection.content())) return false
    return insertAt(editor.view, place, insert)
  }).finally(() => editor.off('transaction', follow))
}
