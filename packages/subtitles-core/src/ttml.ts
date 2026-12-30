// SPDX-License-Identifier: Apache-2.0
// TTML and its older name DFXP (docs/spec/subtitles.md, 2): a cue is a `<p>` with a time;
// layout, styles, metadata and the elements around it stay as the file has them.
import { XmlUnreadable, startTagText, xmlTags, type XmlTag } from '@gladoffice/platform/xml-tag'
import { around, joiner } from './join'
import { hideReferences, showReferences } from './markup'
import { readTime, writeTime } from './time'
import { SubtitleReadError, untouched, type Cue, type SubtitleDoc } from './model'

const attribute = (tag: XmlTag, local: string) =>
  tag.attributes.find((a) => a.name === local || a.name.endsWith(`:${local}`))

interface Clock {
  frames: number
  ticks: number
}

/** a TTML time expression in ms, or NaN */
function readTtmlTime(value: string | undefined, { frames, ticks }: Clock): number {
  const s = value?.trim() ?? ''
  const offset = /^(\d+(?:\.\d+)?)(h|m|s|ms|f|t)$/.exec(s)
  if (offset) {
    const unit = {
      h: 3_600_000,
      m: 60_000,
      s: 1000,
      ms: 1,
      f: 1000 / frames,
      t: 1000 / ticks,
    }[offset[2] as 'h' | 'm' | 's' | 'ms' | 'f' | 't']
    return Math.round(Number(offset[1]) * unit)
  }
  const framed = /^(\d+:\d\d:\d\d):(\d+)(?:\.\d+)?$/.exec(s)
  if (framed) return readTime(framed[1]!) + Math.round((Number(framed[2]) * 1000) / frames)
  // more decimals than ms are cut
  return readTime(s.replace(/(\.\d{3})\d+$/, '$1'))
}

/** the text of a `<p>`: `<br/>` as \n, white space as one space unless it is kept */
function showText(inner: string, keep: boolean): string {
  const line = keep ? inner.replace(/\r\n?/g, '\n') : inner.replace(/\s+/g, ' ')
  const broken = line.replace(/<(?:[\w.-]+:)?br\b[^<>]*?(?:\/>|>\s*<\/(?:[\w.-]+:)?br\s*>)/g, '\n')
  return showReferences(keep ? broken : broken.replace(/ *\n */g, '\n').trim())
}

/** the innermost elements a `<p>`'s tags are read in */
const inXml = (text: string) => {
  try {
    for (const _ of xmlTags(`<p>${text}</p>`));
    return true
  } catch (error) {
    if (error instanceof XmlUnreadable) return false
    throw error
  }
}

function writeText(text: string, prefix: string): string {
  const hidden = hideReferences(text)
  // tags that do not match are text: the file has to stay XML
  const safe = inXml(hidden) ? hidden : hidden.replace(/</g, '&lt;')
  return safe.replace(/\n/g, `<${prefix}br/>`)
}

export function readTtml(text: string): Partial<SubtitleDoc> {
  const cues: Cue[] = []
  const leads: string[] = []
  const offsets: number[] = []
  const badTimes: number[] = []
  const clock: Clock = { frames: 30, ticks: 0 }
  /** the open elements: the time each adds, and whether white space is kept in it */
  const open: { base: number; keep: boolean }[] = [{ base: 0, keep: false }]
  let p: { tag: XmlTag; depth: number } | undefined
  let done = 0
  const lineAt = (at: number) => text.slice(0, at).split(/\r\n|\n|\r/).length

  const add = (tag: XmlTag, innerEnd: number, to: number) => {
    const { base, keep } = open.at(-1)!
    const own = attribute(tag, 'space')?.value
    const time = (name: string) => readTtmlTime(attribute(tag, name)?.value, clock)
    const begin = attribute(tag, 'begin') ? time('begin') : 0
    const end = attribute(tag, 'end') ? time('end') : begin + time('dur')
    if (Number.isNaN(begin) || Number.isNaN(end)) {
      // a paragraph without its own times (or with some we cannot read) is no cue
      if (attribute(tag, 'begin') || attribute(tag, 'end') || text.slice(tag.end, innerEnd).trim())
        badTimes.push(lineAt(tag.start))
      return
    }
    const shown = showText(text.slice(tag.end, innerEnd), own ? own === 'preserve' : keep)
    const src = {
      at: cues.length,
      block: text.slice(tag.start, to),
      start: base + begin,
      end: base + end,
      text: shown,
    }
    leads.push(text.slice(done, tag.start))
    offsets.push(base)
    done = to
    cues.push({ id: cues.length + 1, start: src.start, end: src.end, text: shown, src })
  }

  try {
    for (const tag of xmlTags(text)) {
      if (p) {
        if (tag.kind === 'end' && tag.depth === p.depth) {
          add(p.tag, tag.start, tag.end)
          p = undefined
        }
        continue
      }
      if (tag.kind === 'end') {
        open.pop()
        continue
      }
      if (tag.local === 'tt') {
        const [up, down] = (attribute(tag, 'frameRateMultiplier')?.value ?? '1 1')
          .split(/[\s:]+/)
          .map(Number)
        const rate = Number(attribute(tag, 'frameRate')?.value ?? 30)
        clock.frames = (rate * (up || 1)) / (down || 1) || 30
        clock.ticks = Number(attribute(tag, 'tickRate')?.value) || 0
        clock.ticks ||= attribute(tag, 'frameRate') ? rate : 1
      }
      if (tag.local === 'p') {
        if (tag.selfClosing) add(tag, tag.end, tag.end)
        else p = { tag, depth: tag.depth }
        continue
      }
      if (tag.selfClosing) continue
      const around = open.at(-1)!
      const begin = readTtmlTime(attribute(tag, 'begin')?.value, clock)
      const space = attribute(tag, 'space')?.value
      open.push({
        base: around.base + (Number.isNaN(begin) ? 0 : begin),
        keep: space ? space === 'preserve' : around.keep,
      })
    }
  } catch (error) {
    if (error instanceof XmlUnreadable)
      throw new SubtitleReadError('not readable as XML', lineAt(error.at))
    throw error
  }
  // without a cue, new ones go into the first <div> or the body, when it has one
  const inside = /<\/(?:[\w.-]+:)?(?:div|body)\s*>/.exec(text)?.index ?? text.length
  return {
    cues,
    offsets,
    badTimes,
    ...(cues.length
      ? around(text, leads, done)
      : {
          head: text.slice(0, inside).trimEnd(),
          leads: [],
          tail: text.slice(text.slice(0, inside).trimEnd().length),
        }),
  }
}

export const newTtml = (): Partial<SubtitleDoc> => ({
  head: '<?xml version="1.0" encoding="UTF-8"?>\n<tt xmlns="http://www.w3.org/ns/ttml" xmlns:tts="http://www.w3.org/ns/ttml#styling" xml:lang="">\n  <body>\n    <div>',
  tail: '\n    </div>\n  </body>\n</tt>\n',
  offsets: [],
})

/** the document with every cue's time its own: no container adds to it, or ends it */
function flatTimes(doc: SubtitleDoc): SubtitleDoc {
  const flat = (text: string) =>
    text.replace(/<(?:[\w.-]+:)?(?:body|div)\b[^>]*>/g, (tag) =>
      tag.replace(/\s(?:begin|end|dur)\s*=\s*(?:"[^"]*"|'[^']*')/g, ''),
    )
  return {
    ...doc,
    head: flat(doc.head),
    leads: doc.leads.map(flat),
    offsets: doc.offsets!.map(() => 0),
    cues: doc.cues.map((cue) =>
      cue.src && doc.offsets![cue.src.at] !== 0
        ? { ...cue, src: { ...cue.src, start: Number.NaN, end: Number.NaN } }
        : cue,
    ),
  }
}

/** the cue's `<p>`, inside containers that add `base` ms; a new one is styled as `near` */
function block(cue: Cue, base: number, near: string | undefined): string {
  const { src } = cue
  const from = src?.block ?? near
  const time = (ms: number) => writeTime(ms - base, '.')
  if (!from)
    return `<p begin="${time(cue.start)}" end="${time(cue.end)}">${writeText(cue.text, '')}</p>`
  // a `<p>` alone may use a prefix its file declares: its own start tag is all that is read
  const tag = firstTag(from)
  const prefix = tag.prefix ? `${tag.prefix}:` : ''
  const name = (local: string) => attribute(tag, local)?.name
  const changes: Record<string, string | null> = {}
  if (!src || cue.start !== src.start) changes[name('begin') ?? 'begin'] = time(cue.start)
  if (!src || cue.end !== src.end || (cue.start !== src.start && name('dur'))) {
    changes[name('end') ?? 'end'] = time(cue.end)
    if (name('dur')) changes[name('dur')!] = null
  }
  // an identifier names one element
  if (!src || src.at < 0)
    for (const a of tag.attributes) if (/^(?:xml:)?id$/.test(a.name)) changes[a.name] = null
  const start = startTagText(from, tag, changes)
  if (src && cue.text === src.text) return start + from.slice(tag.end)
  const opened = tag.selfClosing ? start.replace(/\s*\/>$/, '>') : start
  return `${opened}${writeText(cue.text, prefix)}</${tag.name}>`
}

function firstTag(xml: string): XmlTag {
  for (const tag of xmlTags(xml)) return tag
  throw new SubtitleReadError('no element')
}

export function writeTtml(doc: SubtitleDoc): string {
  const out = joiner(doc, 1)
  const offsets = doc.offsets ?? []
  // the containers stay in the file's order, so a cue is in the furthest one reached
  let reached = 0
  let near = doc.cues.find((cue) => cue.src)?.src?.block
  for (const cue of doc.cues) {
    const at = cue.src && cue.src.at >= 0 ? cue.src.at : undefined
    reached = Math.max(reached, at ?? 0)
    const base = offsets[reached] ?? 0
    // a cue before its container starts has no time in it
    if (base && base > Math.min(cue.start, cue.end)) return writeTtml(flatTimes(doc))
    const stays = at !== undefined && offsets[at] === base
    // in a container that adds another time, both times are written anew
    const placed =
      stays || !cue.src ? cue : { ...cue, src: { ...cue.src, start: Number.NaN, end: Number.NaN } }
    near = stays && untouched(cue) ? cue.src!.block : block(placed, base, near)
    out.put(near, at)
  }
  return out.finish()
}
