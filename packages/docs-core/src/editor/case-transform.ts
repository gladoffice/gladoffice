// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import type { Editor, Storage } from '@tiptap/core'
import type { Node as PmNode } from '@tiptap/pm/model'
import { TextSelection, type Selection, type Transaction } from '@tiptap/pm/state'
import { replaceText } from './caret-marks'
import { defaultParagraphStyle } from './text-style-resolve'

export type CaseMode =
  'upper' | 'lower' | 'title' | 'sentence' | 'toggle' | 'halfWidth' | 'fullWidth'

// Half-width katakana (U+FF61-U+FF9F) and their full-width forms, generated
// from NFKC so voiced pairs like U+FF76 U+FF9E compose to one code point.
const HALF_KANA_START = 0xff61
const HALF_KANA_END = 0xff9f
const HALF_TO_FULL_KANA = new Map<string, string>()
const FULL_TO_HALF_KANA = new Map<string, string>()
for (let code = HALF_KANA_START; code <= HALF_KANA_END; code++) {
  const half = String.fromCharCode(code)
  const full = code === 0xff9e ? '\u309b' : code === 0xff9f ? '\u309c' : half.normalize('NFKC')
  HALF_TO_FULL_KANA.set(half, full)
  FULL_TO_HALF_KANA.set(full, half)
  for (const voiced of ['\uff9e', '\uff9f']) {
    const composed = (half + voiced).normalize('NFKC')
    if (composed.length === 1) {
      HALF_TO_FULL_KANA.set(half + voiced, composed)
      FULL_TO_HALF_KANA.set(composed, half + voiced)
    }
  }
}

function toFullWidth(s: string): string {
  let out = ''
  for (let i = 0; i < s.length; i++) {
    const ch = s[i]!
    const code = ch.charCodeAt(0)
    if (code === 0x20) out += '\u3000'
    else if (code >= 0x21 && code <= 0x7e) out += String.fromCharCode(code + 0xfee0)
    else if (code >= HALF_KANA_START && code <= HALF_KANA_END) {
      const pair = HALF_TO_FULL_KANA.get(ch + (s[i + 1] ?? ''))
      if (pair) {
        out += pair
        i++
      } else out += HALF_TO_FULL_KANA.get(ch) ?? ch
    } else out += ch
  }
  return out
}

function toHalfWidth(s: string): string {
  let out = ''
  for (const ch of s) {
    const code = ch.codePointAt(0)!
    if (code === 0x3000) out += ' '
    else if (code >= 0xff01 && code <= 0xff5e) out += String.fromCharCode(code - 0xfee0)
    else out += FULL_TO_HALF_KANA.get(ch) ?? ch
  }
  return out
}

/** `language` (a w:lang tag) decides the letters of Turkish and Azeri: i ↔ İ and ı ↔ I. */
export function transformCase(s: string, mode: CaseMode, language = ''): string {
  // every other language as the letters alone say, never as the computer's
  const locale = /^(?:tr|az)\b/i.exec(language)?.[0] ?? 'und'
  const upper = (text: string) => text.toLocaleUpperCase(locale)
  const lower = (text: string) => text.toLocaleLowerCase(locale)
  switch (mode) {
    case 'upper':
      return upper(s)
    case 'lower':
      return lower(s)
    case 'title':
      return lower(s).replace(/(^|\s)(\p{L})/gu, (m) => upper(m))
    case 'sentence':
      return lower(s).replace(/(^\s*\p{L})|([.!?。!?]\s*\p{L})/gu, (m) => upper(m))
    case 'toggle':
      return Array.from(s, (ch) => (ch === lower(ch) ? upper(ch) : lower(ch))).join('')
    case 'halfWidth':
      return toHalfWidth(s)
    case 'fullWidth':
      return toFullWidth(s)
  }
}

/**
 * Word's Shift+F3 cycle: lowercase → UPPERCASE → Capitalize Each Word. Which
 * step comes next is read off the selection, so repeated presses walk the ring
 * (mixed-case text enters it at lowercase, like Word).
 */
export function nextCaseMode(text: string): CaseMode {
  const letters = text.replace(/\P{L}/gu, '')
  if (!letters) return 'lower'
  if (letters === letters.toLowerCase()) return 'upper'
  if (letters === letters.toUpperCase()) return 'title'
  return 'lower'
}

/** the language Word goes by: the run's own (`w:lang`), its style's, its paragraph style's, the document's */
function languageOf(
  node: PmNode,
  parent: PmNode | null,
  storage: Partial<Storage>,
): string | undefined {
  const attrs = node.marks.find((mark) => mark.type.name === 'docTextStyle')?.attrs
  const own = /<w:lang\b[^>]*?\bw:val="([^"]+)"/.exec(attrs?.rawRPr ?? '')?.[1]
  const { styles, docDefaults } = storage.listNumbering ?? {}
  const ofParagraph = styles?.get(parent?.attrs.styleId) ?? defaultParagraphStyle(styles)
  return (
    own ??
    styles?.get(attrs?.styleId)?.display?.lang ??
    ofParagraph?.display?.lang ??
    docDefaults?.lang
  )
}

/**
 * Rewrite every text run of `doc` (the document `tr` currently holds) in [from, to),
 * keeping its marks; tracked deletions stay as they were deleted. Returns how many runs changed.
 */
export function rewriteCase(
  tr: Transaction,
  doc: PmNode,
  from: number,
  to: number,
  mode: CaseMode,
  storage: Partial<Storage>,
): number {
  const mapFrom = tr.mapping.maps.length
  const map = (pos: number) => tr.mapping.slice(mapFrom).map(pos)
  let changed = 0
  let line = ''
  let runs: { language?: string; start: number; at: number; end: number }[] = []
  const rewriteLine = () => {
    for (const { language, start, at, end } of runs) {
      // the line as a whole: a word, a sentence or a kana with its voiced mark can cross runs
      const convert = (text: string) => transformCase(text, mode, language)
      const next = convert(line).slice(
        convert(line.slice(0, at)).length,
        convert(line.slice(0, end)).length,
      )
      if (next === line.slice(at, end)) continue
      replaceText(tr, map(start), map(start + end - at), next)
      changed++
    }
    line = ''
    runs = []
  }
  doc.nodesBetween(from, to, (node, pos, parent) => {
    if (node.isTextblock || node.type.name === 'hardBreak') rewriteLine()
    else if (node.isText) {
      if (node.marks.some((mark) => mark.type.name === 'del')) return
      const start = Math.max(from, pos)
      const at = line.length
      line += node.text!.slice(start - pos, to - pos)
      runs.push({ language: languageOf(node, parent, storage), start, at, end: line.length })
      // a note's or an index entry's mark stands inside a word, a picture or a formula between two
    } else if (node.isLeaf && !['docNoteRef', 'docXeMark'].includes(node.type.name)) line += ' '
  })
  rewriteLine()
  return changed
}

const rangesOf = ({ ranges }: Selection) => [...ranges].sort((a, b) => a.$from.pos - b.$from.pos)

/**
 * Rewrite every text run in the selection, keeping its marks. `main` is the document's editor,
 * which alone knows the document's language, when `editor` is a text box's or a header's.
 */
export function applyCase(editor: Editor, mode: CaseMode, main = editor): boolean {
  if (editor.state.selection.empty) return false
  return editor
    .chain()
    .focus()
    .command(({ state, tr }) => {
      const { from, to } = state.selection
      // selected cells are a range each: last first, so that the ones before keep their place
      for (const range of rangesOf(state.selection).reverse())
        rewriteCase(tr, state.doc, range.$from.pos, range.$to.pos, mode, main.storage)
      // Restore the range: without this, replacing the leading run pushes the
      // anchor to its end and the next Shift+F3 only sees the tail of the
      // phrase. Every rewrite happened inside the selection, so the document's
      // growth is the selection's growth (ß → SS and friends lengthen it).
      if (tr.docChanged && state.selection instanceof TextSelection) {
        const grew = tr.doc.content.size - state.doc.content.size
        tr.setSelection(TextSelection.create(tr.doc, from, to + grew))
      }
      return true
    })
    .run()
}

/** the selection's text, used to decide where the Shift+F3 ring resumes */
export function selectionText(editor: Editor): string {
  return rangesOf(editor.state.selection)
    .map(({ $from, $to }) => editor.state.doc.textBetween($from.pos, $to.pos, '\n', '\n'))
    .join('\n')
}
