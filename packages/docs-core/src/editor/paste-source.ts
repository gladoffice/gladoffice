// SPDX-License-Identifier: Apache-2.0
import { showToast } from '@gladoffice/ui/toast-bus'
import { getLang } from '../i18n/locale'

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
}

/** a picture named by an address no page can read (Word's `file:`) */
const UNREAD = /<img\b[^>]*?\ssrc\s*=\s*(?!["']?\s*(?:https?:|data:|\/\/)|["']\s*["']|>)/i

/** transformPastedHTML of the header and text-box editors, which take no pictures from the RTF:
 *  they say so. */
export function namePastedMissing(html: string): string {
  if (isForeignPasteHtml(html) && UNREAD.test(html))
    void import('../i18n/strings-paste').then(
      ({ pasteStrings }) => showToast(pasteStrings[getLang()].missing, 'info'),
      () => {},
    )
  return html
}
