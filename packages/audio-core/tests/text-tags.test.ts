// SPDX-License-Identifier: Apache-2.0
// The text tags a project keeps beside `meta` (docs/format/gladaudio.md, The project's other tags).
import { describe, expect, it } from 'vitest'
import { chapterComments, id3Frame } from '../src/chapters'
import { encodeFlacFile } from '../src/flac'
import { decodeProject, projectBytes, readProject, writeProject } from '../src/project'
import { parseProjectJson } from '../src/project-json'
import { writeSoundInfo } from '../src/sound-write'
import { commentItem, concat, infoItem, utf8, withTags } from '../src/tags'
import { projectTags } from '../src/text-tags'
import { writeWav } from '../src/wav'
import { twoTracks } from './project-helpers'

const PCM = [Float32Array.of(0.1, 0.2, -0.3, 0)]
const mp3 = concat([Uint8Array.of(0xff, 0xfb, 0x90, 0x64), new Uint8Array(413)])
const flac = encodeFlacFile(PCM, 8000, 16)
const wav = writeWav(PCM, 8000)
const frame = (id: string, text: string) => id3Frame(id, concat([Uint8Array.of(3), utf8(text)]))

const TAGS = {
  TRACKNUMBER: '3/12',
  GENRE: 'Podcast; Talk',
  ALBUMARTIST: 'Zoë',
  TOFN: 'old.mp3',
  MOOD: 'calm; clear',
}
const NAMED = ['APIC', 'PRIV']
const source = withTags(
  mp3,
  { title: 'Clip' },
  {
    items: [
      frame('TRCK', '3/12'),
      frame('TCON', 'Podcast\0Talk'),
      frame('TPE2', 'Zoë'),
      frame('TOFN', 'old.mp3'),
      frame('TXXX', 'MOOD\0calm; clear'),
      id3Frame('APIC', utf8('\0image/png\0\0\0x')),
      id3Frame('PRIV', utf8('a\0b')),
    ],
  },
)

describe("a project's other tags", () => {
  it('a project keeps every text tag of the sound it is made from, and what is no text is named', async () => {
    expect(projectTags(source)).toEqual({ tags: TAGS, left: NAMED })
    const bytes = await projectBytes(twoTracks(), { bits: 16, tags: TAGS })
    const { info } = await decodeProject(await readProject(bytes))
    expect(info).toEqual({ bits: 16, tags: TAGS })
    const json = (await writeProject(twoTracks(), info)).get('project.json')
    expect(JSON.parse(new TextDecoder().decode(json))).toMatchObject({ minor: 1, tags: TAGS })
  })

  it('a FLAC, an MP3 and a WAV made from the project have them again, or name them', () => {
    const made = (bytes: Uint8Array) => {
      const { dropped, ...out } = writeSoundInfo(bytes, {}, { toSource: false, tags: TAGS })
      return [dropped, projectTags(out.bytes).tags]
    }
    expect(made(flac)).toEqual([[], TAGS])
    expect(made(mp3)).toEqual([[], TAGS])
    const { TRACKNUMBER, GENRE } = TAGS
    expect(made(wav)).toEqual([['ALBUMARTIST', 'TOFN', 'MOOD'], { TRACKNUMBER, GENRE }])
    // a sound file's own tags are carried as they are, and a project's do not come beside them
    const own = writeSoundInfo(mp3, {}, { toSource: false, source, tags: { GENRE: 'Rock' } })
    expect(projectTags(own.bytes).tags).toEqual(TAGS)
  })

  it('the tags of a FLAC and a WAV read by the same names; a chapter is a label and no tag', () => {
    const labels = [{ id: 'l1', at: 0, end: 0, text: 'One' }]
    const items = [
      commentItem('GENRE', 'Jazz'),
      commentItem('genre', 'Blues'),
      commentItem('METADATA_BLOCK_PICTURE', 'AAAA'),
      ...chapterComments({ labels, sampleRate: 8000, length: 4 }),
    ]
    const tagged = withTags(flac, {}, { items, blocks: [{ type: 6, body: new Uint8Array(32) }] })
    expect(projectTags(tagged)).toEqual({
      tags: { GENRE: 'Jazz; Blues' },
      left: ['METADATA_BLOCK_PICTURE', 'PICTURE'],
    })
    const acid = concat([utf8('acid'), Uint8Array.of(2, 0, 0, 0, 1, 2)])
    const riff = withTags(
      wav,
      {},
      { items: [infoItem('IGNR', 'Jazz'), infoItem('IENG', 'Bo')], chunks: [acid] },
    )
    expect(projectTags(riff)).toEqual({ tags: { GENRE: 'Jazz', IENG: 'Bo' }, left: ['acid'] })
  })

  it('a malformed tag is refused with its name, and left out of a newer minor', () => {
    const parse = (tags: unknown, minor = 1) =>
      parseProjectJson(
        JSON.stringify({
          ...{ format: 'gladaudio', schema: 1, minor, sampleRate: 8000, channels: 1 },
          ...{ tags, sources: [], tracks: [] },
        }),
      ).project.tags
    expect(parse({ GENRE: 'Jazz' })).toEqual({ GENRE: 'Jazz' })
    expect(parse({})).toBeUndefined()
    expect(() => parse(['GENRE'])).toThrow('tags: not an object')
    expect(() => parse({ GENRE: 3 })).toThrow('tags.GENRE')
    expect(() => parse({ 'A=B': 'x' })).toThrow('tags.A=B')
    expect(parse({ GENRE: 'Jazz', BPM: 3 }, 2)).toEqual({ GENRE: 'Jazz' })
  })
})
