// SPDX-License-Identifier: Apache-2.0
// One line ending per file in the editor (docs/spec/conversions.md, Line-ending picker).
// CodeMirror's default splitter breaks lines at a lone CR too and joins them with LF, so
// an edit anywhere would rewrite every lone CR; an explicit separator splits only on the
// file's ending, and inserted text takes that ending.
import { invertedEffects } from '@codemirror/commands'
import { EditorState, StateEffect, type Compartment, type Extension } from '@codemirror/state'

export type LineEnding = 'LF' | 'CRLF'

/** CRLF when CRLF breaks are at least as many as bare LF ones. */
export function endingOf(text: string): LineEnding {
  const crlf = text.match(/\r\n/g)?.length ?? 0
  const lf = (text.match(/\n/g)?.length ?? 0) - crlf
  return crlf > 0 && crlf >= lf ? 'CRLF' : 'LF'
}

const separatorOf = (ending: LineEnding) => (ending === 'CRLF' ? '\r\n' : '\n')

/** Every line break in the ending; a lone CR is no break and stays. */
export const withEnding = (text: string, ending: LineEnding): string =>
  text.replace(/\r?\n/g, separatorOf(ending))

/**
 * Text pasted, dropped or typed is split only on the file's ending, so a break in the
 * other one would stay inside a line; this rewrites it as a real break in the same
 * transaction (one undo step).
 */
const sameEnding = EditorState.transactionFilter.of((tr) => {
  if (!tr.docChanged) return tr
  const crlf = tr.startState.lineBreak === '\r\n'
  const fixes: { from: number; to: number; insert: string }[] = []
  tr.changes.iterChangedRanges((_fromA, _toA, fromB, toB) => {
    for (let at = fromB; at <= toB;) {
      const line = tr.newDoc.lineAt(at)
      const end = Math.min(line.to, toB)
      const text = tr.newDoc.sliceString(at, end)
      if (crlf)
        for (let i = text.indexOf('\n'); i >= 0; i = text.indexOf('\n', i + 1)) {
          const from = at + i - (text[i - 1] === '\r' ? 1 : 0)
          fixes.push({ from, to: at + i + 1, insert: '\r\n' })
        }
      // a CR the break after it came with: half of a pasted CRLF
      else if (line.to < toB && text.endsWith('\r'))
        fixes.push({ from: line.to - 1, to: line.to, insert: '' })
      at = line.to + 1
    }
  })
  return fixes.length ? [tr, { changes: fixes, sequential: true }] : tr
})

export const lineEndingExtension = (ending: LineEnding): Extension => [
  EditorState.lineSeparator.of(separatorOf(ending)),
  sameEnding,
]

export const endingIn = (state: EditorState): LineEnding =>
  state.lineBreak === '\r\n' ? 'CRLF' : 'LF'

/** the person's choice of another ending: one undo step (`endingHistory`) */
export const setEnding = StateEffect.define<LineEnding>()

/** the ending is a setting, not text, so CodeMirror's history needs to be told of it */
export const endingHistory = (separator: Compartment): Extension => [
  EditorState.transactionExtender.of((tr) => {
    const chosen = tr.effects.find((effect) => effect.is(setEnding))
    return chosen ? { effects: separator.reconfigure(lineEndingExtension(chosen.value)) } : null
  }),
  invertedEffects.of((tr) =>
    tr.effects.some((effect) => effect.is(setEnding))
      ? [setEnding.of(endingIn(tr.startState))]
      : [],
  ),
]
