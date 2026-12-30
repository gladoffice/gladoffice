// SPDX-License-Identifier: Apache-2.0
// The text tags `meta` has no field for (track number, genre, ISRC…) as a project keeps them, by
// one name for every kind of file (docs/format/gladaudio.md, The project's other tags). With the
// tag reader and writer.
import { id3Frame } from './chapters'
import { LIMITS, OWN_TAG, TAG_NAME } from './project-fields'
import { ascii, commentItem, concat, infoItem, utf8 } from './tags'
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
/**
 * the tags of a project that go into a file made from it, beside `meta`: they say what the piece is.
 * Any other may say who made it, where or with what, and nothing in the app shows it.
 */
const EXPORTED =
  /^(?:ALBUMARTIST|TRACKNUMBER|TRACKTOTAL|DISCNUMBER|DISCTOTAL|GENRE|YEAR|COPYRIGHT|TLAN)$/i
const BLOCKS: Record<number, string> = { 2: 'APPLICATION', 5: 'CUESHEET', 6: 'PICTURE' }
/** a FLAC's blocks that no other kind of file takes, by name */
export const blockNames = (source: Uint8Array) =>
  flacCarried(source).map((block) => BLOCKS[block.type]!)

/** the genres of ID3's numbers from 0 (ID3v2.3, Appendix A.3), which only an MP3 has */
const GENRES =
  'Blues|Classic Rock|Country|Dance|Disco|Funk|Grunge|Hip-Hop|Jazz|Metal|New Age|Oldies|Other|Pop|R&B|Rap|Reggae|Rock|Techno|Industrial|Alternative|Ska|Death Metal|Pranks|Soundtrack|Euro-Techno|Ambient|Trip-Hop|Vocal|Jazz+Funk|Fusion|Trance|Classical|Instrumental|Acid|House|Game|Sound Clip|Gospel|Noise|Alternative Rock|Bass|Soul|Punk|Space|Meditative|Instrumental Pop|Instrumental Rock|Ethnic|Gothic|Darkwave|Techno-Industrial|Electronic|Pop-Folk|Eurodance|Dream|Southern Rock|Comedy|Cult|Gangsta|Top 40|Christian Rap|Pop/Funk|Jungle|Native American|Cabaret|New Wave|Psychedelic|Rave|Showtunes|Trailer|Lo-Fi|Tribal|Acid Punk|Acid Jazz|Polka|Retro|Musical|Rock & Roll|Hard Rock'.split(
    '|',
  )
/** an MP3's genres with ID3's numbers, `(17)` or `17`, by name; '' when none has one */
function genresOf(text: string): string {
  const names = text.split('; ').flatMap((genre) => {
    const [, numbers, words] = /^(\d+$|(?:\(\d+\))*)([^]*)$/.exec(genre)!
    return [...(numbers!.match(/\d+/g) ?? []).map((n) => GENRES[Number(n)]), words]
  })
  return [...new Set(names.filter(Boolean))].join('; ')
}

/** the name and text of a tag as the reader kept it; undefined for one that is no text */
function textOf(kind: string, id: string, item: Uint8Array): [string, string] | undefined {
  const named = (at: 1 | 2) => NAMES.find((n) => n[at] === id)?.[0] ?? id
  if (kind === 'vorbis') return [id, new TextDecoder().decode(item.subarray(5 + id.length))]
  if (kind === 'wav')
    return [named(2), new TextDecoder().decode(item.subarray(8)).replace(/\0[^]*$/, '')]
  if (!id.startsWith('T')) return undefined
  const text = id3Value(id, item.subarray(10)) ?? ''
  if (id === 'TCON' && text) {
    const genres = genresOf(text)
    return genres ? ['GENRE', genres] : undefined
  }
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
    if (name === undefined || !TAG_NAME.test(name) || OWN_TAG.test(name)) {
      left.push(id)
      continue
    }
    // a tag given twice keeps both texts, as the tags of `meta` do
    const all = [tags.get(name), text].filter(Boolean).join('; ')
    if (all.length > LIMITS.tagText || tags.size >= LIMITS.tags) left.push(id)
    else if (all) tags.set(name, all)
  }
  left.push(...blockNames(source))
  return { ...(tags.size ? { tags: Object.fromEntries(tags) } : {}), left: [...new Set(left)] }
}

/** the tags of a project that go into a sound file made from it, and the names of the others */
export function writtenTags(tags: TextTags, kind: string): { items: Uint8Array[]; left: string[] } {
  const items: Uint8Array[] = []
  const left: string[] = []
  for (const [name, text] of Object.entries(tags)) {
    const known = NAMES.find((n) => n[0] === name.toUpperCase())
    // an MP3's language code, which no other kind has a tag for
    const id3 = known?.[1] ?? (name === 'TLAN' ? name : undefined)
    if (!EXPORTED.test(name)) left.push(name)
    else if (kind === 'mp3') {
      const body = id3 ? text : `${name}\0${text}`
      items.push(id3Frame(id3 ?? 'TXXX', concat([Uint8Array.of(3), utf8(body)])))
    } else if ((kind === 'flac' || kind === 'ogg') && name !== 'TLAN')
      items.push(commentItem(name, text))
    else if (kind === 'wav' && known?.[2]) items.push(infoItem(known[2], text))
    else left.push(name)
  }
  return { items, left }
}
