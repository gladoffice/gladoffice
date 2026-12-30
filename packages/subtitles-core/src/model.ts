// SPDX-License-Identifier: Apache-2.0
// A subtitle file as it is edited (docs/spec/subtitles.md, 1): its cues, and every byte around
// them, so a save changes nothing but what was edited.

export const SUBTITLE_FORMATS = ['srt', 'vtt', 'ass', 'ssa', 'sbv', 'ttml', 'lrc'] as const
export type SubtitleFormat = (typeof SUBTITLE_FORMATS)[number]

/** where a cue comes from; it never changes when the cue does */
export interface CueSource {
  /** its place among the file's cues, or -1: a copy (the second half of a split) */
  at: number
  /** the cue as the file has it, from its number or `Dialogue:` to the end of its text */
  block: string
  start: number
  end: number
  text: string
}

export interface Cue {
  /** stays the same while the document is open */
  id: number
  /** ms */
  start: number
  end: number
  /** in the format's own markup, its line breaks (`\N`, `<br/>`, `[br]`) as \n */
  text: string
  /** absent for a new cue */
  src?: CueSource
}

/** immutable: an edit makes a new document with a new `cues` */
export interface SubtitleDoc {
  format: SubtitleFormat
  cues: readonly Cue[]
  eol: '\r\n' | '\n' | '\r'
  /** the text before the first cue and after the last one */
  head: string
  tail: string
  /** the text before each of the file's cues, by its place: line ends, notes, other events */
  leads: readonly string[]
  /** ms: times are whole multiples of it (10 where a format has centiseconds) */
  grid: number
  /** the first cue's number, when an SRT's numbers run in order: they go on doing so */
  firstNumber?: number
  /** the `Format:` fields of an ASS or SSA file's events */
  fields?: readonly string[]
  /** a TTML file's: the time its containers add at each cue's place, ms */
  offsets?: readonly number[]
  /** an LRC file's `[offset:]`, ms */
  offset?: number
  /** 1-based lines that look like a cue whose times cannot be read: kept, not shown */
  badTimes: readonly number[]
}

/** the file cannot be read as its format (a TTML file that is not XML) */
export class SubtitleReadError extends Error {
  /** the 1-based line it cannot be read from, when that is known */
  readonly line: number | undefined
  constructor(message: string, line?: number) {
    super(line === undefined ? message : `${message}, line ${line}`)
    this.line = line
  }
}

/**
 * What a format cannot hold of a document, by code: the interface has a sentence for each,
 * and a save that loses any of them asks first (docs/spec/subtitles.md, 4).
 */
export const LOSSES = [
  'styles',
  'positions',
  'speakers',
  'effects',
  'wordTimes',
  'notes',
  'names',
  'metadata',
  'markup',
  'characters',
  'emptyCues',
  'lineBreaks',
  'overlaps',
  'precision',
  'badTimes',
] as const
export type Loss = (typeof LOSSES)[number]

/** the cue is as the file has it */
export const untouched = ({ src, start, end, text }: Cue): boolean =>
  !!src && src.start === start && src.end === end && src.text === text
