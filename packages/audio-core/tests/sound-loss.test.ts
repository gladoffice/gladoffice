// SPDX-License-Identifier: Apache-2.0
// What a save of another program's sound file keeps and what it names (docs/format/gladaudio.md,
// One save rule): the chunks of a WAV, its channel layout, an M4A's tags.
import { describe, expect, it } from 'vitest'
import { chapterFrames, chapterLabels, id3Frame } from '../src/chapters'
import { encodeFlacFile } from '../src/flac'
import { readFlac } from '../src/flac-decode'
import { mix } from '../src/mix'
import { AudioDoc, type Clip } from '../src/model'
import { applyAudioOps } from '../src/ops'
import { muxM4a } from '../src/encoders/mp4-mux'
import { decodeProject, projectBytes, readProject, renderSourceBytes } from '../src/project'
import { remap, resample } from '../src/resample'
import { planSave, soundEncoding, writeSoundInfo } from '../src/sound-write'
import { keepVersion, pastedSource } from '../src/source-media'
import { speakersOf } from '../src/speakers'
import { commentItem, withTags } from '../src/tags'
import { readSoundTags, soundInfo, tagLoss } from '../src/tags-file'
import { readWav, writeWav } from '../src/wav'
import { readWavLabels, withWavLabels } from '../src/wav-labels'

const enc = (s: string) => Uint8Array.from(s, (c) => c.charCodeAt(0))
const cat = (...parts: (Uint8Array | number[])[]) => Uint8Array.from(parts.flatMap((p) => [...p]))
const le = (n: number) => [n & 0xff, (n >> 8) & 0xff, (n >> 16) & 0xff, n >>> 24]
const be = (n: number) => le(n).reverse()
const chunk = (id: string, body: Uint8Array) =>
  cat(enc(id), le(body.length), body, new Array<number>(body.length % 2).fill(0))
const box = (type: string, ...parts: (Uint8Array | number[])[]) => {
  const body = cat(...parts)
  return cat(be(body.length + 8), enc(type), body)
}
const text = (b: Uint8Array) => new TextDecoder('latin1').decode(b)
const grown = (wav: Uint8Array, ...more: Uint8Array[]) => {
  const out = cat(wav, ...more)
  new DataView(out.buffer).setUint32(4, out.length - 8, true)
  return out
}
const channels = (n: number) =>
  Array.from({ length: n }, (_, c) => Float32Array.of(0.1 * c, 0.2, -0.3, 0))
const wav = writeWav(channels(1), 48000)
const info = (id: string, value: string) =>
  chunk('LIST', cat(enc('INFO'), chunk(id, enc(`${value}\0`))))
const PCM = '\x01\0\0\0\0\0\x10\0\x80\0\0\xaa\0\x38\x9b\x71'
/** a 16-bit WAVE_FORMAT_EXTENSIBLE file with this channel mask */
const masked = (count: number, mask: number) => {
  const plain = writeWav(channels(count), 48000)
  const fmt = cat([0xfe, 0xff], plain.subarray(22, 36), [22, 0, 16, 0], le(mask), enc(PCM))
  return grown(cat(plain.subarray(0, 12), chunk('fmt ', fmt), plain.subarray(36)))
}
const mp3 = cat([0xff, 0xfb, 0x90, 0x64], new Uint8Array(413))
const m4a = (packets = [Uint8Array.of(1, 2, 3)]) =>
  muxM4a({
    packets,
    packetFrames: 1024,
    sampleRate: 44100,
    channels: 1,
    config: Uint8Array.of(0x12, 0x08),
    priming: 0,
    frames: 1024,
    bitrate: 128000,
  })
const item = (type: string, value: Uint8Array, kind = 1) =>
  box(type, box('data', be(kind), be(0), value))
const smooth = box(
  '----',
  box('mean', be(0), enc('com.apple.iTunes')),
  box('name', be(0), enc('iTunSMPB')),
  box('data', be(1), be(0), enc(' 00000000 00000840')),
)
const udta = box(
  'udta',
  box(
    'meta',
    be(0),
    box('hdlr', be(0), be(0), enc('mdirappl'), new Uint8Array(9)),
    box(
      'ilst',
      item('\xa9nam', enc('Song')),
      item('\xa9ART', enc('Ann')),
      item('\xa9alb', enc('Alb')),
      item('\xa9too', enc('Lavf')),
      item('covr', enc('PICTURE'), 14),
      item('trkn', Uint8Array.of(0, 0, 0, 3, 0, 9, 0, 0), 0),
      smooth,
    ),
  ),
  box('chpl', be(0x01000000), [0, 0, 0, 0, 1], be(0), be(0), [5], enc('Intro')),
)
/** the M4A another program wrote: its tags in moov, after the sound */
const tagged = () => {
  const plain = m4a()
  const at = 28 // ftyp
  const size = new DataView(plain.buffer).getUint32(at)
  const moov = plain.subarray(at + 8, at + size)
  return cat(plain.subarray(0, at), plain.subarray(at + size), box('moov', moov, udta))
}
const chunksOf = (b: Uint8Array) => {
  const out: Record<string, Uint8Array> = {}
  const view = new DataView(b.buffer, b.byteOffset)
  for (let at = 12; at + 8 <= b.length;) {
    const size = view.getUint32(at + 4, true)
    out[text(b.subarray(at, at + 4))] = b.subarray(at + 8, at + 8 + size)
    at += 8 + size + (size % 2)
  }
  return out
}

describe('a WAV of another program', () => {
  it('its loops, broadcast data and other chunks go into a WAV encoded from it, byte for byte', () => {
    const own = { bext: enc('Take 1'), smpl: enc('loops'), acid: enc('tempo') }
    const source = grown(
      wav,
      info('INAM', 'Song'),
      ...Object.entries(own).map(([id, body]) => chunk(id, body)),
      chunk('PEAK', enc('old peak')),
    )
    expect(soundInfo(source).meta).toEqual({ title: 'Song' })
    expect(tagLoss(source)).toBeUndefined()
    const out = writeSoundInfo(wav, { title: 'Song' }, { toSource: true, source })
    expect(out.dropped).toEqual([])
    expect(chunksOf(out.bytes)).toMatchObject(own)
    // a peak measured on the old sound is made again by whoever needs it
    expect(chunksOf(out.bytes).PEAK).toBeUndefined()
    expect(new DataView(out.bytes.buffer).getUint32(4, true)).toBe(out.bytes.length - 8)
    expect(readWav(out.bytes).channels[0]).toHaveLength(4)
    // with no Info too, and another format names them
    const bare = grown(wav, chunk('smpl', own.smpl))
    expect(chunksOf(writeSoundInfo(wav, {}, { toSource: true, source: bare }).bytes)).toMatchObject(
      {
        smpl: own.smpl,
      },
    )
    expect(writeSoundInfo(mp3, {}, { toSource: false, source }).dropped).toEqual([
      'bext',
      'smpl',
      'acid',
    ])
  })

  it('a chunk that may hold a name locks the Info, as an edit would leave the name there', () => {
    for (const id of ['bext', 'iXML', '_PMX', 'cart'])
      expect(soundInfo(grown(wav, chunk(id, enc('Ann')))).locked).toContain(`its ${id} chunk`)
    // loops and beats name nobody
    const plain = grown(
      wav,
      chunk('smpl', enc('l')),
      chunk('inst', enc('i')),
      chunk('acid', enc('a')),
    )
    expect(soundInfo(plain)).toEqual({ meta: {} })
  })

  it('an edit that moves the sound leaves out its loops, names them, and names the beats that stayed where they were', () => {
    const source = grown(
      wav,
      chunk('smpl', enc('l')),
      chunk('acid', enc('a')),
      chunk('inst', enc('i')),
    )
    const from = { channelCount: 1, sampleRate: 48000, moved: false }
    const cut = writeWav([Float32Array.of(0.1, 0.2)], 48000)
    // into the file itself too: the save is not refused
    const out = writeSoundInfo(cut, {}, { toSource: true, source, from })
    expect(out.dropped).toEqual(['smpl', 'new places for its acid chunks'])
    expect(chunksOf(out.bytes).smpl).toBeUndefined()
    expect(chunksOf(out.bytes).acid).toEqual(enc('a'))
    // at another depth the length is the same
    const deep = writeWav(channels(1), 48000, 24)
    expect(writeSoundInfo(deep, {}, { toSource: false, source, from }).dropped).toEqual([])
  })

  it('an edit that moves the sound and leaves it as long leaves out its loops too, until it is undone or saved', async () => {
    const RATE = 8000
    const source = grown(wav, chunk('smpl', enc('l')))
    const tone = Float32Array.from({ length: 2 * RATE }, (_, i) => Math.sin(i / 9) / 2)
    const dropped = (doc: AudioDoc) => {
      const from = { channelCount: 1, sampleRate: 48000, moved: doc.moved }
      return writeSoundInfo(wav, {}, { toSource: true, source, from }).dropped
    }
    const edited = async (...ops: object[]) => {
      const doc = AudioDoc.fromChannels([tone], RATE, 'Voice')
      expect(await applyAudioOps(doc, ops)).not.toHaveProperty('failure')
      expect(doc.length).toBe(tone.length)
      return doc
    }
    const cut = { op: 'cut', from: 0, to: 0.5 }
    const whole = { op: 'setLength', seconds: 2 }
    for (const ops of [
      [{ op: 'reverse' }],
      [{ op: 'speed', speed: 200 }, whole],
      [cut, { op: 'normalize' }, whole],
      [cut, { op: 'paste', at: 1 }],
    ]) {
      const doc = await edited(...ops)
      expect(dropped(doc), JSON.stringify(ops)).toEqual(['smpl'])
      doc.undo()
      expect(dropped(doc)).toEqual([])
      doc.redo()
      doc.markSaved()
      expect(dropped(doc)).toEqual([])
    }
    expect(dropped(await edited({ op: 'gain', db: -3 }, { op: 'fadeIn' }))).toEqual([])
  })

  describe('chapters are the labels of the document', () => {
    const marked = {
      sampleRate: 1000,
      length: 9000,
      labels: [
        { id: 'l1', at: 0, end: 2500, text: 'Intro' },
        { id: 'l2', at: 4000, end: 4000, text: 'Größe' },
        { id: 'l3', at: 7000, end: 7000, text: 'Out' },
      ],
    }
    const flac = encodeFlacFile(channels(1), 48000, 16)
    const chaptersOf = (b: Uint8Array) => soundInfo(b).chapters ?? []

    it('an MP3 and a FLAC keep the labels as chapters, a point up to the next one in an MP3', () => {
      const inMp3 = writeSoundInfo(mp3, {}, { toSource: false, marked })
      expect(inMp3.dropped).toEqual([])
      expect(chaptersOf(inMp3.bytes)).toEqual([
        { at: 0, end: 2.5, text: 'Intro' },
        { at: 4, end: 7, text: 'Größe' },
        { at: 7, end: 9, text: 'Out' },
      ])
      // players list the chapters by the table of contents: at the top, in order
      expect(text(inMp3.bytes)).toContain('toc\0\x03\x03ch0\0ch1\0ch2\0')
      const inFlac = writeSoundInfo(flac, { title: 'T' }, { toSource: false, marked }).bytes
      expect(text(inFlac)).toContain('CHAPTER002=00:00:04.000')
      expect(chapterLabels(chaptersOf(inFlac), 1000, 9000)).toEqual(marked.labels)
      expect(soundInfo(inFlac).meta).toEqual({ title: 'T' })
      // none left, none in the file
      const none = { ...marked, labels: [] }
      const emptied = writeSoundInfo(mp3, {}, { toSource: true, source: inMp3.bytes, marked: none })
      expect(chaptersOf(emptied.bytes)).toEqual([])
      expect(emptied.dropped).toEqual([])
    })

    it('an M4A names the labels it cannot hold', () => {
      expect(writeSoundInfo(m4a(), {}, { toSource: false, marked }).dropped).toEqual(['labels'])
    })

    it("a chapter's picture stays with the label of its text, and is named where none took it", () => {
      const cover = id3Frame('APIC', enc('\0image/png\0\x03\0pic'))
      const plain = chapterFrames({ ...marked, labels: marked.labels.slice(0, 1) }, []).frames[1]!
      const chap = id3Frame('CHAP', cat(plain.subarray(10), cover))
      const size = [0, 0, chap.length >> 7, chap.length & 0x7f]
      const source = cat(enc('ID3'), [4, 0, 0], size, chap, mp3)
      expect(tagLoss(source)).toBeUndefined()
      const kept = writeSoundInfo(mp3, {}, { toSource: true, source, marked })
      expect(kept.dropped).toEqual([])
      expect(readSoundTags(kept.bytes).chapters!.map((c) => c.more)).toEqual([
        [cover],
        undefined,
        undefined,
      ])
      const renamed = { ...marked, labels: marked.labels.slice(1) }
      expect(writeSoundInfo(mp3, {}, { toSource: true, source, marked: renamed }).dropped).toEqual([
        'CHAP APIC',
      ])
      expect(writeSoundInfo(flac, {}, { toSource: false, source, marked }).dropped).toEqual([
        'CHAP APIC',
      ])
    })

    it("only the labels are written as a FLAC's chapters: a comment that does not read is named, one number given twice is two chapters", () => {
      const written = (...comments: [id: string, text: string][]) => {
        const items = [...comments, ['GENRE', 'Jazz'] as const].map(([id, s]) => commentItem(id, s))
        const source = withTags(flac, {}, { items })
        const labels = chapterLabels(chaptersOf(source), 1000, 9000)
        labels.push({ id: 'l9', at: 8000, end: 8000, text: 'Mine' })
        const how = { source, marked: { ...marked, labels } }
        const out = writeSoundInfo(flac, {}, { ...how, toSource: false })
        // into the file itself too, unless a comment would be lost
        const own = () => writeSoundInfo(flac, {}, { ...how, toSource: true })
        if (out.dropped.length) expect(own).toThrow(out.dropped[0])
        else expect(own().bytes).toEqual(out.bytes)
        expect(readSoundTags(out.bytes).kept!.ids).toEqual(['GENRE'])
        return [out.dropped, chaptersOf(out.bytes).map((c) => `${c.at} ${c.text}`)]
      }
      const first = ['CHAPTER001', '0:5:00.000'] as [string, string]
      const second: [string, string][] = [
        ['CHAPTER002', '00:00:02.000'],
        ['CHAPTER002NAME', 'Two'],
      ]
      expect(written(first, ['CHAPTER001NAME', 'One'], ...second)).toEqual([
        ['CHAPTER001'],
        ['2 Two', '8 Mine'],
      ])
      expect(written(['CHAPTER003NAME', 'Alone'])).toEqual([['CHAPTER003NAME'], ['8 Mine']])
      expect(written(...second, ['CHAPTER002', '00:00:03'], ['CHAPTER002NAME', 'Too'])).toEqual([
        [],
        ['2 Two', '3 Too', '8 Mine'],
      ])
      expect(written(...second, ['CHAPTER002URL', 'https://example.com'])).toEqual([
        ['CHAPTER002URL'],
        ['2 Two', '8 Mine'],
      ])
    })
  })

  it('an ID3 tag in it is carried, and locks the Info, as an edit would leave the old title there', () => {
    const source = grown(wav, info('INAM', 'Song'), chunk('id3 ', enc('ID3 old')))
    expect(soundInfo(source).meta).toEqual({ title: 'Song' })
    expect(soundInfo(source).locked).toMatch(/id3/)
    const out = writeSoundInfo(wav, { title: 'Song' }, { toSource: true, source })
    expect(chunksOf(out.bytes)['id3 ']).toEqual(enc('ID3 old'))
  })

  it('tags that do not read are named in every file written from it', () => {
    const source = grown(wav, info('INAM', 'A'), info('INAM', 'B'))
    for (const bytes of [wav, mp3])
      expect(writeSoundInfo(bytes, {}, { toSource: false, source }).dropped).toEqual([
        'any tags of the original (it has two LIST INFO chunks)',
      ])
  })

  it("a cue point's note beside its label is named, never dropped without a word", () => {
    const labelled = withWavLabels(wav, [{ id: 'l1', at: 1, end: 1, text: 'Hit' }])
    expect(tagLoss(labelled)).toBeUndefined()
    const note = chunk('note', cat(le(1), enc('second take\0')))
    const alone = grown(labelled, chunk('LIST', cat(enc('adtl'), note)))
    expect(readWavLabels(alone)[0]!.text).toBe('Hit')
    expect(tagLoss(alone)).toMatch(/cue notes/)
  })
})

describe('the channel layout', () => {
  it('a WAV with a channel mask keeps it in a WAV and in a FLAC, and a FLAC gives it back', () => {
    // front left, front right, front centre, low frequency: not what four channels mean unsaid
    const source = masked(4, 0x0f)
    const out = writeSoundInfo(writeWav(channels(4), 48000), {}, { toSource: true, source }).bytes
    const fmt = chunksOf(out)['fmt ']!
    expect([...fmt.subarray(0, 2), ...fmt.subarray(16)]).toEqual([
      ...[0xfe, 0xff, 22, 0, 16, 0, 0x0f, 0, 0, 0],
      ...enc(PCM),
    ])
    expect(soundEncoding(out)).toBe('wav-pcm16')
    expect(readWav(out).channels).toHaveLength(4)
    const encoded = encodeFlacFile(channels(4), 48000, 16)
    const flac = writeSoundInfo(encoded, {}, { toSource: false, source })
    expect(text(flac.bytes)).toContain('WAVEFORMATEXTENSIBLE_CHANNEL_MASK=0x000F')
    const again = writeSoundInfo(
      writeWav(channels(4), 48000),
      {},
      {
        toSource: false,
        source: flac.bytes,
      },
    )
    expect(again.dropped).toEqual([])
    expect(chunksOf(again.bytes)['fmt ']![20]).toBe(0x0f)
    // another count of channels has no use for that layout
    const mono = encodeFlacFile(channels(1), 48000, 16)
    expect(text(writeSoundInfo(mono, {}, { toSource: false, source }).bytes)).not.toContain('MASK')
    // the comment is carried once, not written twice
    const twice = writeSoundInfo(encoded, {}, { toSource: true, source: flac.bytes }).bytes
    expect(text(twice).split('CHANNEL_MASK=')).toHaveLength(2)
  })

  it('surround is mixed down by the speakers its file names, joined, played and saved', async () => {
    const g = Math.SQRT1_2
    // each channel its own power of two, so a side of the mix says which went into it
    const frame = Array.from({ length: 4 }, (_, c) => Float32Array.of(2 ** -(c + 1)))
    const file = (mask: number) => {
      const plain = writeWav(frame, 48000)
      const fmt = cat([0xfe, 0xff], plain.subarray(22, 36), [22, 0, 16, 0], le(mask), enc(PCM))
      return grown(cat(plain.subarray(0, 12), chunk('fmt ', fmt), plain.subarray(36)))
    }
    const stereo = (sound: Float32Array[]) => remap(sound, 2).map((c) => c[0]!.toFixed(4))
    const sides = (left: number, right: number) => [left.toFixed(4), right.toFixed(4)]
    const threeOne = sides(0.5 + g / 8, 0.25 + g / 8)
    const quad = sides(0.5 + g / 8, 0.25 + g / 16)
    const source = file(0x0f)
    const { channels } = readWav(source)
    expect(stereo(channels)).toEqual(threeOne)
    expect(stereo(readWav(file(0x33)).channels)).toEqual(quad)
    // no mask, one of another count, or a speaker above the listener: four corners
    expect(stereo(frame)).toEqual(quad)
    expect(stereo(readWav(file(0x3f)).channels)).toEqual(quad)
    expect(stereo(readWav(file(0x1007)).channels)).toEqual(quad)
    // the FLAC made from it has it in a comment
    const flac = writeSoundInfo(
      encodeFlacFile(channels, 48000, 16),
      { title: 'T' },
      { toSource: false, source },
    ).bytes
    expect(stereo(readFlac(flac).channels)).toEqual(threeOne)
    // a document's own mix, also when an effect has replaced its samples
    const doc = AudioDoc.fromChannels(channels, 48000, 'a')
    expect(stereo(mix(doc))).toEqual(threeOne)
    await applyAudioOps(doc, [{ op: 'gain', db: 0 }, { op: 'reverse' }])
    expect(stereo(mix(doc))).toEqual(threeOne)
  })

  it('a sound resampled, or pasted beside a newer version of itself, keeps its speakers', () => {
    const old = readWav(masked(4, 0x0f)).channels
    expect(speakersOf(resample(old, 48000, 44100))).toBe(0x0f)
    const next = readWav(masked(4, 0x0f)).channels
    keepVersion(old, next)
    const pasted = pastedSource(old, [next])
    expect(pasted).not.toBe(old)
    expect(speakersOf(pasted)).toBe(0x0f)
  })

  it('a project keeps the speakers of its sounds, and tracks that disagree have none', async () => {
    const threeOne = readWav(masked(4, 0x0f)).channels
    const doc = AudioDoc.fromChannels(threeOne, 48000, 'a')
    await applyAudioOps(doc, [{ op: 'reverse' }])
    const saved = await projectBytes(doc, { bits: 16 })
    const back = (await decodeProject(await readProject(saved))).doc
    expect(back.speakers).toBe(0x0f)
    // a sample over 1 is kept in a float WAV
    const loud = readWav(masked(4, 0x0f)).channels
    loud[0]![0] = 1.5
    expect(speakersOf(readWav(await renderSourceBytes(loud, 48000)).channels)).toBe(0x0f)
    // rendered with no file behind it
    const render = writeSoundInfo(writeWav(mix(back), 48000), {}, { toSource: false, from: back })
    expect(speakersOf(readWav(render.bytes).channels)).toBe(0x0f)
    // FFmpeg reads the comment in any base
    const flac = withTags(encodeFlacFile(channels(4), 48000, 16), undefined, {
      items: [commentItem('WAVEFORMATEXTENSIBLE_CHANNEL_MASK', '15')],
    })
    expect(speakersOf(readFlac(flac).channels)).toBe(0x0f)

    const clip = (source: Clip['source']): Clip => ({ source, offset: 0, length: 4, at: 0 })
    const speakers = (...sources: Clip['source'][]) =>
      new AudioDoc(
        48000,
        4,
        sources.map((s, i) => AudioDoc.newTrack('t', [clip(s)], `t${i + 1}`)),
      ).speakers
    const stereo = remap(channels(2), 4)
    expect(speakers(threeOne, stereo)).toBe(0x0f)
    expect(speakers(threeOne, channels(4))).toBeUndefined()
    expect(speakers(threeOne, readWav(masked(4, 0x33)).channels)).toBeUndefined()
  })

  it('a FLAC of six channels is 5.1 by its format, and so is the WAV from it', () => {
    const source = encodeFlacFile(channels(6), 48000, 16)
    const out = writeSoundInfo(writeWav(channels(6), 48000), {}, { toSource: false, source }).bytes
    expect(chunksOf(out)['fmt ']![20]).toBe(0x3f)
    // a WAV that names no layout gets none made up
    const plain = writeWav(channels(6), 48000)
    expect(writeSoundInfo(plain, {}, { toSource: true, source: plain }).bytes).toEqual(plain)
  })

  it('channels mixed down and a rate cut by a lossy format are named', () => {
    const from = { channelCount: 6, sampleRate: 96000, moved: false }
    expect(writeSoundInfo(mp3, {}, { toSource: false, from }).dropped).toEqual([
      '6 channels',
      '96000 Hz',
    ])
    expect(writeSoundInfo(wav, {}, { toSource: false, from }).dropped).toEqual([])
    // saved into itself, the file is mixed down already
    expect(writeSoundInfo(mp3, {}, { toSource: true, source: mp3, from }).dropped).toEqual([])
    const stereo = { channelCount: 2, sampleRate: 44100, moved: false }
    expect(writeSoundInfo(mp3, {}, { toSource: false, from: stereo }).dropped).toEqual([])
  })

  it('an Ogg Opus of more than two channels is never encoded over itself as stereo', () => {
    const head = (count: number) =>
      cat(enc('OggS'), new Uint8Array(23), [19], enc('OpusHead'), [1, count], new Uint8Array(9))
    const plan = (count: number) =>
      planSave({
        source: head(count),
        soundEdited: true,
        infoChanged: false,
        inPlace: true,
        explicit: false,
        destination: undefined,
      })
    expect(soundEncoding(head(2))).toBe('opus')
    expect(plan(6)).toMatchObject({ route: 'refuse', why: expect.stringContaining('two channels') })
  })
})

describe('an M4A of another program', () => {
  it('its title, artist and album are read, and what another format cannot take is named', () => {
    const source = tagged()
    const read = soundInfo(source)
    expect(read.meta).toEqual({
      title: 'Song',
      authors: [{ name: 'Ann', role: 'artist' }],
      album: 'Alb',
    })
    expect(read.locked).toBeTruthy()
    const out = writeSoundInfo(mp3, read.meta, { toSource: false, source })
    expect(readSoundTags(out.bytes).meta).toEqual(read.meta)
    expect(out.dropped).toEqual(['cover', 'trkn', 'chapters'])
  })

  it('an M4A written from it holds none of them, and names every one', () => {
    const source = tagged()
    const out = writeSoundInfo(m4a(), soundInfo(source).meta, { toSource: false, source })
    expect(out.dropped).toEqual([
      'title',
      'authors: Ann (artist)',
      'album',
      'cover',
      'trkn',
      'chapters',
    ])
    expect(out.bytes).toEqual(m4a())
  })

  it('chapters in a track of their own are named', () => {
    const plain = m4a()
    const size = new DataView(plain.buffer).getUint32(28)
    const trak = box('trak', box('tref', box('chap', be(2))))
    const source = cat(
      plain.subarray(0, 28),
      box('moov', plain.subarray(36, 28 + size), trak),
      plain.subarray(28 + size),
    )
    expect(writeSoundInfo(m4a(), {}, { toSource: false, source }).dropped).toEqual(['chapters'])
  })
})
