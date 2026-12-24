// SPDX-License-Identifier: Apache-2.0
// The text tags `meta` has no field for (track number, genre, ISRC…) as a project keeps them, by
// one name for every kind of file (docs/format/gladaudio.md, The project's other tags). With the
// tag reader and writer.
import { id3Frame } from './chapters'
import { LIMITS, TAG_NAME } from './project-fields'
import { ascii, commentItem, concat, infoItem, TAG_IDS, utf8 } from './tags'
import { flacCarried, id3Value, readSoundTags } from './tags-file'

export type TextTags = Record<string, string>

/** a Vorbis comment's name, and the ID3v2.4 frame and LIST INFO item that say the same */
const NAMES: [name: string, id3: string, wav?: string][] = [
  ['TRACKNUMBER', 'TRCK', 'ITRK'],
  ['DISCNUMBER', 'TPOS'],
  ['GENRE', 'TCON', 'IGNR'],
  ['ALBUMARTIST', 'TPE2'],
  ['CONDUCTOR', 'TPE3'],
  ['REMIXER', 'TPE4'],
  ['GROUPING', 'TIT1'],
  ['SUBTITLE', 'TIT3'],
  ['BPM', 'TBPM'],
  ['INITIALKEY', 'TKEY'],
  ['ISRC', 'TSRC'],
  ['PUBLISHER', 'TPUB'],
]
const TEXT_FRAME = /^T(?!XXX)[A-Z0-9]{3}$/
const INFO_ITEM = /^I[A-Z0-9]{3}$/
/** a field of `meta`, which is written from there */
const isMeta = (name: string) => name === 'LANGUAGE' || TAG_IDS.vorbis.includes(name)
/** comments that are no text, or that the sound itself says */
const NO_TEXT = /^(?:METADATA_BLOCK_PICTURE|COVERART|WAVEFORMATEXTENSIBLE_CHANNEL_MASK)$/
const BLOCKS: Record<number, string> = { 2: 'APPLICATION', 5: 'CUESHEET', 6: 'PICTURE' }

/** the name and text of a tag as the reader kept it; undefined for one that is no text */
function textOf(kind: string, id: string, item: Uint8Array): [string, string] | undefined {
  const named = (at: 1 | 2) => NAMES.find((n) => n[at] === id)?.[0] ?? id
  if (kind === 'vorbis')
    return NO_TEXT.test(id)
      ? undefined
      : [id, new TextDecoder().decode(item.subarray(5 + id.length))]
  if (kind === 'wav')
    return [named(2), new TextDecoder().decode(item.subarray(8)).replace(/\0[^]*$/, '')]
  if (!id.startsWith('T')) return undefined
  const text = id3Value(id, item.subarray(10)) ?? ''
  if (id !== 'TXXX') return [named(1), text]
  // its description, then its text
  const [name, ...rest] = text.split('; ')
  return [name!, rest.join('; ')]
}

/** a sound file's text tags for the project made of it, and what a project does not hold, named */
export function projectTags(source: Uint8Array): { tags?: TextTags; left: string[] } {
  const read = readSoundTags(source)
  if (!read.kept) return { left: [`any tags of the original (${read.unreadable})`] }
  const { kind, ids, items } = read.kept
  const tags = new Map<string, string>()
  const more = read.chapters.flatMap((c) => c.more ?? [])
  const left = [...read.lost, ...more.map((frame) => `CHAP ${ascii(frame, 0)}`)]
  // an M4A's tags and a WAV's own chunks have a name here and no item; the chunks come first
  const nameOnly = ids.length - items.length
  for (const [i, id] of ids.entries()) {
    const [name, text] = (i >= nameOnly && textOf(kind, id, items[i - nameOnly]!)) || []
    if (name === undefined || !TAG_NAME.test(name) || isMeta(name.toUpperCase())) {
      left.push(id)
      continue
    }
    // a tag given twice keeps both texts, as the tags of `meta` do
    const all = [tags.get(name), text].filter(Boolean).join('; ')
    if (all.length > LIMITS.tagText || tags.size >= LIMITS.tags) left.push(id)
    else if (all) tags.set(name, all)
  }
  left.push(...flacCarried(source).map((block) => BLOCKS[block.type]!))
  return { ...(tags.size ? { tags: Object.fromEntries(tags) } : {}), left: [...new Set(left)] }
}

/** a project's tags as the items of a sound file made from it, and the names it has no tag for */
export function writtenTags(tags: TextTags, kind: string): { items: Uint8Array[]; left: string[] } {
  const items: Uint8Array[] = []
  const left: string[] = []
  for (const [name, text] of Object.entries(tags)) {
    const known = NAMES.find((n) => n[0] === name.toUpperCase())
    if (isMeta(name.toUpperCase())) left.push(name)
    else if (kind === 'flac' || kind === 'ogg') items.push(commentItem(name, text))
    else if (kind === 'mp3') {
      const id = known?.[1] ?? (TEXT_FRAME.test(name) ? name : 'TXXX')
      const body = id === 'TXXX' ? `${name}\0${text}` : text
      items.push(id3Frame(id, concat([Uint8Array.of(3), utf8(body)])))
    } else {
      const id = known ? known[2] : INFO_ITEM.test(name) ? name : undefined
      if (kind === 'wav' && id) items.push(infoItem(id, text))
      else left.push(name)
    }
  }
  return { items, left }
}
