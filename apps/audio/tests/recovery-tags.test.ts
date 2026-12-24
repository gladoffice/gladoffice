// SPDX-License-Identifier: Apache-2.0
// A restored tab's Save never writes less over the file than it had (docs/spec/audio.md,
// Recovery): the recovery copy, a WAV, keeps what the file held beside its sound.
import { describe, expect, it, vi } from 'vitest'
import type { OfficeFile } from '@gladoffice/platform'
import { encodeFlacFile } from '@gladoffice/audio-core/flac'
import { withTags } from '@gladoffice/audio-core/tags'
import { readSoundTags } from '@gladoffice/audio-core/tags-file'
import {
  RATE,
  applyEffect,
  click,
  open,
  ramp,
  selectFrames,
  setup,
  soundFile,
  stubDecoder,
  ui,
} from './harness'

const mpeg = new Uint8Array(417)
mpeg.set([0xff, 0xfb, 0x90, 0x64])
const encodeMp3 = vi.hoisted(() => vi.fn())
vi.mock('@gladoffice/audio-core/encoders/mp3', () => ({ encodeMp3 }))
encodeMp3.mockImplementation(async () => mpeg.slice())

setup()

const enc = (s: string) => new TextEncoder().encode(s)
const meta = {
  title: 'Talk',
  authors: [
    { name: 'Cy', role: 'composer' as const },
    { name: 'Ana', role: 'artist' as const },
  ],
}
const track = Uint8Array.of(...enc('TRCK'), 0, 0, 0, 2, 0, 0, 0, 0x33)
const cover = { type: 6, body: Uint8Array.from({ length: 300 }, (_, i) => i) }

const mp3File = (bytes = withTags(mpeg, meta, { items: [track] })): OfficeFile => {
  stubDecoder([ramp(1), ramp(1)])
  return { id: 'talk', name: 'talk.mp3', bytes, mimeType: 'audio/mpeg', lastModified: 1 }
}
const flacFile = (): OfficeFile => {
  stubDecoder([ramp(1)])
  return {
    id: 'song',
    name: 'song.flac',
    bytes: withTags(encodeFlacFile([ramp(1)], RATE, 16), meta, {
      items: [Uint8Array.of(10, 0, 0, 0, ...enc('GENRE=Folk'))],
      blocks: [cover],
    }),
    mimeType: 'audio/flac',
    lastModified: 1,
  }
}

/** the tab closed and opened again on its recovery copy, as the shell restores it */
async function restore(copy: OfficeFile) {
  ui.handle!.dispose()
  await open(copy)
}
const recovery = () => ui.handle!.save({ background: true })

it('a plain Save after a recovery copy was taken is the same as before it', async () => {
  // the shell names the tab's own format once its copy, a WAV, is in another one
  const save = { format: 'mp3', ownFormat: true } as const
  await open(mp3File())
  await applyEffect('effect.gain', [-1])
  await recovery()
  // the file's own 128 kbit/s, and no bitrate dialog to answer
  await expect(ui.handle!.save(save)).resolves.toMatchObject({ name: 'talk.mp3' })
  expect(encodeMp3.mock.calls.at(-1)).toContain(128)
  ui.handle!.dispose()
  // an ID3v1 tag, which an encode would lose: Save is Save As
  const old = new Uint8Array(1000)
  old.set(mpeg)
  old.set(enc('TAG'), 1000 - 128)
  const ctx = await open(mp3File(old))
  await applyEffect('effect.gain', [-1])
  await recovery()
  await expect(ui.handle!.save(save)).rejects.toMatchObject({ name: 'AbortError' })
  await vi.waitFor(() => expect(ctx.request).toHaveBeenCalledWith('save-as'))
})

describe('a restored sound tab', () => {
  it('saves an MP3 with the tags, the cover and the track number it had', async () => {
    const file = mp3File()
    await open(file)
    await applyEffect('effect.gain', [-1])
    const copy = await recovery()
    expect(copy).toMatchObject({ name: 'talk.wav', keepsTags: true })
    await restore(copy)
    const saved = await ui.handle!.save({ format: 'mp3', agent: true })
    expect(saved).toMatchObject({ id: 'talk', name: 'talk.mp3' })
    expect(readSoundTags(saved.bytes)).toEqual(readSoundTags(file.bytes))
    // the file's own 128 kbit/s, not Save As's 192
    expect(encodeMp3.mock.calls.at(-1)).toContain(128)
    expect(saved.infoDropped).toBeUndefined()
  })

  it('saves a mono 22.05 kHz MP3 as one, at its own bitrate, and asks nothing', async () => {
    // MPEG 2, 64 kbit/s, mono: a rate the bitrate dialog does not offer
    const bytes = new Uint8Array(209)
    bytes.set([0xff, 0xf3, 0x80, 0xc0])
    const file = { ...mp3File(withTags(bytes, meta)), name: 'memo.mp3' }
    stubDecoder([ramp(1)], 22050)
    await open(file)
    await applyEffect('effect.gain', [-1])
    await restore(await recovery())
    const saved = await ui.handle!.save({ format: 'mp3', ownFormat: true })
    expect(saved.name).toBe('memo.mp3')
    expect(readSoundTags(saved.bytes)).toEqual(readSoundTags(file.bytes))
    const [buffer, , kbps] = encodeMp3.mock.calls.at(-1)!
    expect([buffer.sampleRate, buffer.right, kbps]).toEqual([22050, undefined, 64])
    // Save As MP3 is another file: stereo at an MPEG-1 rate
    await ui.handle!.save({ format: 'mp3', agent: true })
    const [copy] = encodeMp3.mock.calls.at(-1)!
    expect(copy.sampleRate).toBe(48000)
    expect(copy.right).toBeDefined()
  })

  it('saves a FLAC with its picture and comments, also from the copy of a copy', async () => {
    const file = flacFile()
    await open(file)
    await applyEffect('effect.gain', [-1])
    await restore(await recovery())
    // nothing edited since: the copy again, whole
    expect(await recovery()).toMatchObject({ keepsTags: true })
    await applyEffect('effect.gain', [-1])
    const again = await recovery()
    expect(again).toMatchObject({ name: 'song.wav', keepsTags: true })
    await restore(again)
    const saved = await ui.handle!.save({ format: 'flac' })
    expect(readSoundTags(saved.bytes)).toEqual(readSoundTags(file.bytes))
    expect(new TextDecoder('latin1').decode(saved.bytes)).toContain(
      new TextDecoder('latin1').decode(cover.body),
    )
    // once saved, the file itself is the source again
    ui.handle!.saved!(saved)
    expect((await ui.handle!.save()).bytes).toBe(saved.bytes)
  })

  it('keeps the tags and the cover through one cut, whose two clips adjoin', async () => {
    const file = flacFile()
    await open(file)
    selectFrames(100, 300)
    click('toolbar.delete')
    const copy = await recovery()
    expect(copy).toMatchObject({ name: 'song.wav', keepsTags: true })
    expect(copy.asNew ?? copy.saveAsFirst).toBeUndefined()
    await restore(copy)
    const saved = await ui.handle!.save({ format: 'flac', ownFormat: true })
    expect(readSoundTags(saved.bytes)).toEqual(readSoundTags(file.bytes))
    expect(Buffer.from(saved.bytes).includes(Buffer.from(cover.body))).toBe(true)
  })

  it('asks where first when a Save of the file itself would: tags or a coding not written here', async () => {
    // an ID3v1 tag at the end, which is not read
    const old = new Uint8Array(1000)
    old.set(mpeg)
    old.set(enc('TAG'), 1000 - 128)
    await open(mp3File(old))
    await applyEffect('effect.gain', [-1])
    const copy = await recovery()
    expect(copy.saveAsFirst).toBe(true)
    expect(copy.keepsTags).toBeUndefined()
    ui.handle!.dispose()
    // a WAV with a chunk a new WAV would lose
    const wav = soundFile([ramp(1)])
    const bytes = new Uint8Array([...wav.bytes, ...enc('bext'), 2, 0, 0, 0, 1, 2])
    new DataView(bytes.buffer).setUint32(4, bytes.length - 8, true)
    await open({ ...wav, bytes })
    await applyEffect('effect.gain', [-1])
    expect((await recovery()).saveAsFirst).toBe(true)
    ui.handle!.dispose()
    // a plain WAV is saved in place after a restore
    await open(wav)
    await applyEffect('effect.gain', [-1])
    expect((await recovery()).saveAsFirst).toBeUndefined()
  })
})
