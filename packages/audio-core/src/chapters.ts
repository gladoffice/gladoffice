// SPDX-License-Identifier: Apache-2.0
// Chapters in a sound file's tags, which are the document's labels as a WAV's cue points are
// (docs/spec/audio.md, More effects › Labels): ID3v2 CHAP frames in an MP3, CHAPTER001 and
// CHAPTER001NAME comments (Ogg's chapter extension) in a FLAC or an Ogg.
import type { AudioDoc, Label } from './model'
import { firstChars, LIMITS } from './project-fields'
import { commentItem, concat, syncsafe, utf8 } from './tags'

/** a chapter as its tags say it, in seconds; `end` as `at` where they say none */
export interface Chapter {
  at: number
  end: number
  text: string
  /** an MP3 chapter's other frames (its picture, its link), written back into an MP3 */
  more?: Uint8Array[]
}

/** in time order, each with a text */
const inOrder = (chapters: readonly Chapter[]): Chapter[] =>
  [...chapters]
    .sort((a, b) => a.at - b.at || a.end - b.end)
    .map((c, i) => ({ ...c, text: firstChars(c.text, LIMITS.text) || `Chapter ${i + 1}` }))

/** the labels of a sound of `length` frames at `rate` from its file's chapters */
export function chapterLabels(chapters: readonly Chapter[], rate: number, length: number): Label[] {
  const frame = (seconds: number) => Math.min(length, Math.round(seconds * rate))
  return inOrder(chapters).map(({ at, end, text }, i) => ({
    id: `l${i + 1}`,
    at: frame(at),
    end: Math.max(frame(at), frame(end)),
    text,
  }))
}

/** whether two lists of labels say the same (a file keeps no ids) */
export const sameLabels = (a: readonly Label[], b: readonly Label[]): boolean =>
  a === b ||
  (a.length === b.length &&
    a.every((l, i) => l.at === b[i]!.at && l.end === b[i]!.end && l.text === b[i]!.text))

/** what a file's chapters are written from */
export type Marked = Pick<AudioDoc, 'labels' | 'sampleRate' | 'length'>

const milliseconds = (frames: number, rate: number) => Math.round((frames / rate) * 1000)

/** a frame of an ID3v2.4 tag, without flags */
export function id3Frame(id: string, body: Uint8Array): Uint8Array {
  return concat([utf8(id), syncsafe(body.length), Uint8Array.of(0, 0), body])
}

/**
 * The ID3v2.4 frames: a chapter that is a point lasts to the next one, the last to the end. A
 * label with the text of a chapter of `source` takes that one's picture and link; `left`: the
 * frames no label took.
 */
export function chapterFrames(
  { labels, sampleRate, length }: Marked,
  source: readonly Chapter[],
): { frames: Uint8Array[]; left: Uint8Array[] } {
  const be32 = (n: number) => Uint8Array.of(n >>> 24, n >> 16, n >> 8, n)
  const known = inOrder(source)
  const ids = labels.map((_, i) => utf8(`ch${i}\0`))
  const frames = labels.map((label, i) => {
    const next = labels.find((l) => l.at > label.at)?.at ?? length
    const was = known.findIndex((c) => c.text === label.text)
    const more = was < 0 ? [] : (known.splice(was, 1)[0]!.more ?? [])
    const body = [
      ids[i]!,
      be32(milliseconds(label.at, sampleRate)),
      be32(milliseconds(label.end > label.at ? label.end : next, sampleRate)),
      // no byte offsets: the times count
      new Uint8Array(8).fill(0xff),
      id3Frame('TIT2', concat([Uint8Array.of(3), utf8(label.text)])),
      ...more,
    ]
    return id3Frame('CHAP', concat(body))
  })
  // the table of contents: at the top, in order; it counts in one byte
  if (ids.length && ids.length < 256)
    frames.unshift(id3Frame('CTOC', concat([utf8('toc\0'), Uint8Array.of(3, ids.length), ...ids])))
  return { frames, left: known.flatMap((c) => c.more ?? []) }
}

/** a chapter's Vorbis comments: its time, its NAME, of our own a range's END, and others (URL) */
export const CHAPTER_COMMENT = /^(CHAPTER\d+)(.*)$/

/** the Vorbis comments; the extension has no ends, and other readers pass ours over */
export const chapterComments = ({ labels, sampleRate }: Marked): Uint8Array[] =>
  labels.flatMap((label, i) => {
    const time = (frames: number) => {
      const ms = milliseconds(frames, sampleRate)
      const two = (n: number) => String(Math.floor(n)).padStart(2, '0')
      return `${two(ms / 3_600_000)}:${two((ms / 60_000) % 60)}:${two((ms / 1000) % 60)}.${String(ms % 1000).padStart(3, '0')}`
    }
    const id = `CHAPTER${String(i + 1).padStart(3, '0')}`
    return [
      commentItem(id, time(label.at)),
      commentItem(`${id}NAME`, label.text),
      ...(label.end > label.at ? [commentItem(`${id}END`, time(label.end))] : []),
    ]
  })

/**
 * The chapters among a file's chapter comments, each with all its values in order (a number given
 * twice is two chapters); `lost`: the comments that do not read, or belong to no chapter
 */
export function commentChapters(comments: ReadonlyMap<string, readonly string[]>): {
  chapters: Chapter[]
  lost: string[]
} {
  const seconds = (text = '') => {
    const time = /^(\d+):(\d\d):(\d\d(?:\.\d+)?)$/.exec(text)
    return time ? Number(time[1]) * 3600 + Number(time[2]) * 60 + Number(time[3]) : undefined
  }
  const chapters: Chapter[] = []
  const lost: string[] = []
  for (const [id, values] of comments) {
    const [, number, part] = CHAPTER_COMMENT.exec(id)!
    const known = part === '' || part === 'NAME' || part === 'END'
    if (
      !known ||
      values.length > (comments.get(number!)?.length ?? 0) ||
      (part !== 'NAME' && values.some((text) => seconds(text) === undefined))
    )
      lost.push(id)
    if (part) continue
    for (const [i, text] of values.entries()) {
      const at = seconds(text)
      const end = seconds(comments.get(`${id}END`)?.[i])
      const name = comments.get(`${id}NAME`)?.[i] ?? ''
      if (at !== undefined) chapters.push({ at, end: end ?? at, text: name })
    }
  }
  return { chapters, lost }
}
