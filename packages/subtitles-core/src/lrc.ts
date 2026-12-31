// SPDX-License-Identifier: Apache-2.0
// LRC lyrics (docs/spec/subtitles.md, 2): a line has a start only. A line ends where the next
// one starts, or at a stamp without text, which is how a gap is written.
import { around, joiner } from './join'
import type { Cue, CueSource, SubtitleDoc } from './model'
import { INLINE_STAMP, readTime, timeLike } from './time'

const STAMP = String.raw`\[\d+:\d{1,2}(?:[.:]\d{1,3})?\]`
const LINE = new RegExp(String.raw`^[ \t]*((?:${STAMP}[ \t]*)+)(.*)$`)
/** how long the last line shows, ms: its end is not in the file */
const LAST_MS = 5000

/** beside the cue's own line: its stamp's place in it, and the empty stamp that ends it */
interface LrcSource extends CueSource {
  /** the line's place among the file's stamped lines, and how many cues it makes */
  line: number
  of: number
  stamp: string
  ends?: { line: number; block: string }
}

const readStamp = (stamp: string) => {
  const [, m, s, frac = ''] = /^\[(\d+):(\d{1,2})(?:[.:](\d{1,3}))?\]$/.exec(stamp)!
  return Number(m) * 60_000 + Number(s) * 1000 + Number(frac.padEnd(3, '0'))
}

const writeStamp = (ms: number, decimals: number) => {
  const unit = 10 ** (3 - decimals)
  const t = Math.max(0, Math.round(ms / unit) * unit)
  const two = (n: number) => String(n).padStart(2, '0')
  const frac = String(t % 1000)
    .padStart(3, '0')
    .slice(0, decimals)
  return `[${two(Math.floor(t / 60_000))}:${two(Math.floor((t % 60_000) / 1000))}.${frac}]`
}

export function readLrc(text: string): Partial<SubtitleDoc> {
  const offset = Number(/^[ \t]*\[offset:\s*([+-]?\d+)\s*\]/im.exec(text)?.[1] ?? 0)
  const leads: string[] = []
  const stamps: {
    ms: number
    stamp: string
    text: string
    line: number
    of: number
    block: string
  }[] = []
  let done = 0
  let fine = false
  for (const m of text.matchAll(/([^\r\n]*)(\r\n|\n|\r|$)/g)) {
    const found = LINE.exec(m[1]!)
    if (!found) continue
    const all = found[1]!.match(new RegExp(STAMP, 'g'))!
    fine ||= all.some((stamp) => /\d{3}\]$/.test(stamp))
    // a positive offset shows the lyrics sooner
    for (const stamp of all)
      stamps.push({
        ms: readStamp(stamp) - offset,
        stamp,
        text: found[2]!,
        line: leads.length,
        of: all.length,
        block: m[1]!,
      })
    leads.push(text.slice(done, m.index))
    done = m.index + m[1]!.length
  }
  stamps.sort((a, b) => a.ms - b.ms)
  const cues: Cue[] = []
  stamps.forEach((s, i) => {
    if (!s.text.trim()) return
    let k = i + 1
    while (stamps[k]?.ms === s.ms) k++
    const next = stamps[k]
    const end = next?.ms ?? s.ms + LAST_MS
    // an offset larger than the stamp: the line is there from the start, or over before it
    const [from, to] = [Math.max(0, s.ms), Math.max(0, end)]
    const src: LrcSource = {
      at: cues.length,
      block: s.block,
      start: from,
      end: to,
      text: s.text,
      line: s.line,
      of: s.of,
      stamp: s.stamp,
      ...(next && !next.text.trim() && next.of === 1 && stamps[k + 1]?.ms !== next.ms
        ? { ends: { line: next.line, block: next.block } }
        : {}),
    }
    cues.push({ id: cues.length + 1, start: from, end: to, text: s.text, src })
  })
  // an empty stamp that ends no line is the file's own text between two lines
  const written = new Set(cues.map((cue) => (cue.src as LrcSource).ends?.line))
  for (const { text, line, block } of stamps)
    if (!text.trim() && !written.has(line)) {
      written.add(line)
      leads[line] = leads[line]! + block
    }
  return {
    cues,
    offset,
    grid: fine ? 1 : 10,
    badTimes: [],
    ...around(text, leads, done),
  }
}

export const newLrc = (): Partial<SubtitleDoc> => ({ grid: 10 })

/**
 * The document with room for a cue at `start`: a negative offset leaves none before itself, as
 * a stamp cannot be below 0, so it is then taken off and counted in every stamp of the file.
 */
export function roomFor(doc: SubtitleDoc, start: number): SubtitleDoc {
  const offset = doc.offset ?? 0
  if (start + offset >= 0) return doc
  const grid = offset % 10 ? 1 : doc.grid
  const stamp = (old: string) => writeStamp(readStamp(old) - offset, grid === 1 ? 3 : 2)
  const words = (text: string) =>
    text.replace(INLINE_STAMP, (_, old: string) => `<${timeLike(old, readTime(old) - offset)}>`)
  const line = (text: string) => {
    const found = LINE.exec(text)
    return found
      ? found[1]!.replace(new RegExp(STAMP, 'g'), stamp) + words(found[2]!)
      : text.replace(/^([ \t]*\[offset:)[^\]]*/i, '$10')
  }
  const lines = (text: string) => text.replace(/[^\r\n]+/g, line)
  return {
    ...doc,
    offset: 0,
    grid,
    head: lines(doc.head),
    leads: doc.leads.map(lines),
    tail: lines(doc.tail),
    cues: doc.cues.map((cue) => {
      const text = words(cue.text)
      if (!cue.src) return { ...cue, text }
      const src = cue.src as LrcSource
      const moved: LrcSource = {
        ...src,
        block: line(src.block),
        text: words(src.text),
        stamp: stamp(src.stamp),
        ...(src.ends ? { ends: { ...src.ends, block: line(src.ends.block) } } : {}),
      }
      return { ...cue, text, src: moved }
    }),
  }
}

/** `text` without the empty stamps that would now end a line of `cues` early */
function withoutStale(text: string, cues: readonly Cue[], offset: number): string {
  const stale = (stamp: string) => {
    const at = readStamp(stamp) - offset
    return cues.some((cue) => cue.start < at && at < cue.end)
  }
  return text.replace(/(\r\n|\n|\r|^)([^\r\n]+)/g, (all, eol: string, line: string) => {
    const found = LINE.exec(line)
    if (!found || found[2]!.trim()) return all
    const stamps = found[1]!.match(new RegExp(STAMP, 'g'))!
    const kept = stamps.filter((stamp) => !stale(stamp))
    return kept.length === stamps.length ? all : kept.length ? eol + kept.join('') : ''
  })
}

export function writeLrc(edited: SubtitleDoc): string {
  const offset = edited.offset ?? 0
  const current = (text: string) => withoutStale(text, edited.cues, offset)
  const doc = { ...edited, head: current(edited.head), leads: edited.leads.map(current) }
  const decimals = doc.grid === 1 ? 3 : 2
  const same = (cue: Cue) => cue.src?.start === cue.start && cue.src.text === cue.text
  // a line with several stamps stays one line while all its cues are as they were
  const whole = new Map<number, number>()
  for (const cue of doc.cues) {
    const src = cue.src as LrcSource | undefined
    if (src && src.at >= 0 && same(cue)) whole.set(src.line, (whole.get(src.line) ?? 0) + 1)
  }
  const written = new Set<number>()
  const out = joiner(doc, 1)
  doc.cues.forEach((cue, i) => {
    const src = cue.src as LrcSource | undefined
    const intact = src && src.at >= 0 && same(cue) && whole.get(src.line) === src.of
    if (!intact)
      out.put(
        (src?.start === cue.start ? src.stamp : writeStamp(cue.start + offset, decimals)) +
          cue.text.replace(/\s*\n\s*/g, ' '),
        src && src.at >= 0 ? src.line : undefined,
      )
    else if (!written.has(src.line)) {
      written.add(src.line)
      out.put(src.block, src.line)
    }
    const next = doc.cues[i + 1]
    const gap = src?.end === cue.end ? src.ends : undefined
    // both before the start, the gap and the next line have one time and still their own stamps
    const before = (stamp: string) =>
      !!gap && readStamp(new RegExp(STAMP).exec(gap.block)![0]) < readStamp(stamp)
    const own = next?.src?.start === next?.start ? (next?.src as LrcSource | undefined) : undefined
    if (next && next.start <= cue.end && !(next.start === cue.end && own && before(own.stamp)))
      return
    // the last line's own end is a guess, which the reader makes again
    const as = src && cue.start === src.start && cue.end === src.end
    if (!next && src && !src.ends && (as || cue.end - cue.start === LAST_MS)) return
    if (gap) out.put(gap.block, gap.line)
    else out.put(writeStamp(cue.end + offset, decimals))
  })
  return out.finish()
}
