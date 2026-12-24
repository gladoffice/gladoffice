// SPDX-License-Identifier: Apache-2.0
// The ABC reader's lyric lines (abc-read.ts), w: fields under a voice's notes.
import { cutText } from '@gladoffice/platform/cut-text'
import type { NoteEvent } from '../model'
import { UNKNOWN_LYRIC_LANG } from '../lyric-versions'
import type { ReportFn, Voice } from './abc-read-types'

// ── lyrics (ABC 2.1 §5.1) ──
/** A `w:` line, or with `more` a `+:` line, which sets the verse again with its words added. */
export function lyrics(v: Voice, line: string, report: ReportFn, more = false) {
  if (!v.lyricBlock) {
    v.lyricBlock = { notes: v.lyricNotes, verse: 1, text: '' }
    v.lyricNotes = []
  } else if (!more) v.lyricBlock.verse++
  const text = more ? `${v.lyricBlock.text} ${line}` : line
  v.lyricBlock.text = text
  const { notes, verse } = v.lyricBlock
  if (verse > 8) {
    report('dropped', 'lyric verse above 8', v)
    return
  }
  type Token = { syl: string; hyphen: boolean } | '_' | '*' | '-' | '|'
  const tokens: Token[] = []
  let syl = ''
  let open = false
  const flush = () => {
    if (open) tokens.push({ syl, hyphen: false })
    syl = ''
    open = false
  }
  for (let i = 0; i < text.length; i++) {
    const c = text[i]!
    if (c === '\\' && text[i + 1] === '-') {
      syl += '-'
      open = true
      i++
    } else if (c === '-') {
      if (open) {
        tokens.push({ syl, hyphen: true })
        syl = ''
        open = false
      } else tokens.push('-')
    } else if (c === '_' || c === '*' || c === '|') {
      flush()
      tokens.push(c)
    } else if (/\s/.test(c)) flush()
    else {
      syl += c === '~' ? ' ' : c
      open = true
    }
  }
  flush()
  let cursor = 0
  let inWord = false
  let lastLyric: NonNullable<NoteEvent['lyric']>[number] | undefined
  let leftover = false
  for (const token of tokens) {
    if (token === '|') {
      const prev = notes[cursor - 1]
      while (cursor < notes.length && prev && notes[cursor]!.bar === prev.bar) cursor++
      continue
    }
    const target = notes[cursor]
    if (!target) {
      if (token !== '-' && token !== '*') leftover = true
      continue
    }
    cursor++
    if (token === '_') {
      if (lastLyric) lastLyric.extend = true
      continue
    }
    if (token === '*' || token === '-') continue
    let textOut = token.syl
    if (textOut.length > 40) {
      report('approximated', 'lyric syllable cut to 40 characters', v)
      textOut = cutText(textOut, 40)
    }
    if (!textOut.trim()) continue
    const syllabic = inWord ? (token.hyphen ? 'middle' : 'end') : token.hyphen ? 'begin' : undefined
    inWord = token.hyphen
    // ABC does not say the language: one version `und` (finishImportedLyrics)
    lastLyric = {
      text: textOut,
      version: UNKNOWN_LYRIC_LANG,
      ...(verse > 1 ? { verse } : {}),
      ...(syllabic ? { syllabic } : {}),
    }
    const event = target.item.event
    event.lyric = [...(event.lyric ?? []).filter((l) => (l.verse ?? 1) !== verse), lastLyric].sort(
      (a, b) => (a.verse ?? 1) - (b.verse ?? 1),
    )
  }
  if (leftover) report('dropped', 'lyric syllables with no note', v)
}
