// SPDX-License-Identifier: Apache-2.0
// Saves that must not be lost (area review, 2026-12-17; docs/spec/audio.md, Long actions,
// Recovery and Record): a long save keeps the shell's capture alive, recovery copies are quick
// WAVs that never pile up, a take is never lost, and a change the file does not hold keeps
// the file's own bytes.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { unzipSync } from 'fflate'
import { flushSync } from 'svelte'
import type { OfficeFile } from '@gladoffice/platform'
import { AudioDoc, readWav } from '@gladoffice/audio-core'
import { writeSoundInfo } from '@gladoffice/audio-core/sound-write'
import { soundInfo } from '@gladoffice/audio-core/tags-file'
import {
  RATE,
  applyEffect,
  click,
  controls,
  open,
  ramp,
  setup,
  soundFile,
  stubDecoder,
  stubMicrophone,
  ui,
} from './harness'

// a stand-in for the encoders where a test holds the encode open; the real one otherwise
const held = vi.hoisted(() => ({
  encode: undefined as
    | undefined
    | ((options: {
        signal?: AbortSignal
        progress?: (share: number) => void
      }) => Promise<Uint8Array>),
}))
vi.mock('../src/encode/save', async (original) => {
  const real = await original<typeof import('../src/encode/save')>()
  return {
    ...real,
    encode: (...args: Parameters<typeof real.encode>) =>
      held.encode ? held.encode(args[3] ?? {}) : real.encode(...args),
  }
})
const encodeMp3 = vi.hoisted(() => vi.fn(async () => Uint8Array.of(0xff, 0xfb, 0x90, 0x64)))
vi.mock('@gladoffice/audio-core/encoders/mp3', () => ({ encodeMp3 }))

setup()
afterEach(() => {
  held.encode = undefined
  vi.useRealTimers()
})

/** an MP3 as the decoder stand-in gives it: an MPEG-1 Layer III frame, then nothing */
function mp3File(): OfficeFile {
  const bytes = new Uint8Array(417)
  bytes.set([0xff, 0xfb, 0x90, 0x64])
  stubDecoder([ramp(1), ramp(1)])
  return { id: 'talk', name: 'talk.mp3', bytes, mimeType: 'audio/mpeg', lastModified: 1 }
}

/** an encode that reports half done, then waits for `finish` or its signal */
function holdEncode() {
  let finish!: () => void
  const signals: AbortSignal[] = []
  held.encode = ({ signal, progress }) => {
    if (signal) signals.push(signal)
    progress?.(0.5)
    return new Promise((resolve, reject) => {
      finish = () => resolve(Uint8Array.of(0xff, 0xfb, 0x90, 0x64))
      signal?.addEventListener('abort', () =>
        reject(new DOMException('The encode was stopped', 'AbortError')),
      )
    })
  }
  return { finish: () => finish(), signals }
}

describe('saves that must not be lost', () => {
  it('a long save reports progress to the shell, and a beat every 20 seconds', async () => {
    await open(soundFile([ramp(1), ramp(1)]))
    click('toolbar.addTrack')
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] })
    const encode = holdEncode()
    const onProgress = vi.fn()
    const saving = ui.handle!.save({ format: 'mp3', agent: true, onProgress })
    await vi.waitFor(() => expect(onProgress).toHaveBeenCalledTimes(1))
    // the MP3 encoder is one call that counts nothing: the beat keeps the shell waiting
    vi.advanceTimersByTime(20_000)
    expect(onProgress).toHaveBeenCalledTimes(2)
    vi.advanceTimersByTime(20_000)
    expect(onProgress).toHaveBeenCalledTimes(3)
    encode.finish()
    await expect(saving).resolves.toMatchObject({ name: 'voice.mp3' })
    vi.advanceTimersByTime(60_000)
    expect(onProgress).toHaveBeenCalledTimes(3)
  })

  it('a recovery copy of an MP3 tab is a WAV of the sound, named .wav', async () => {
    await open(mp3File())
    await applyEffect('effect.gain', [-1])
    const copy = await ui.handle!.save({ background: true })
    expect(copy).toMatchObject({ id: 'talk', name: 'talk.wav', mimeType: 'audio/wav' })
    expect(readWav(copy.bytes).channels[0]).toHaveLength(RATE)
    expect(encodeMp3).not.toHaveBeenCalled()
  })

  it('a recovery copy of a sound tab with tracks or a mixer setting is a project', async () => {
    // muted, the one track with sound left a silent WAV
    await open(soundFile([ramp(1), ramp(1)]))
    await applyEffect('effect.gain', [-1])
    click('toolbar.addTrack')
    click('track.mute')
    const tracks = () => controls('track.mute').map((b) => b.getAttribute('aria-pressed'))
    const before = tracks()
    expect(before).toEqual(['true', 'false'])
    const copy = await ui.handle!.save({ background: true })
    expect(copy).toMatchObject({ id: 'voice.wav', name: 'voice.gladaudio', asNew: true })
    // where storage has no room for it, the mix, which never goes over the file unasked
    const small = await ui.handle!.save({ background: true, small: true })
    expect(small).toMatchObject({ name: 'voice.wav', saveAsFirst: true })
    expect(small.asNew).toBeUndefined()
    // a save waiting for the copy stops it
    const stopped = ui.handle!.save({ background: true })
    ui.handle!.stopRecoveryCopy!()
    await expect(stopped).rejects.toMatchObject({ name: 'AbortError' })
    // its sounds are the files a save writes
    const sounds = (file: OfficeFile) =>
      Object.keys(unzipSync(file.bytes)).map((entry) => entry.replace(/^media\/.*\./, ''))
    expect(sounds(copy)).toEqual(['mimetype', 'flac', 'project.json'])
    const project = await ui.handle!.save({ format: 'gladaudio' })
    expect(sounds(project)).toEqual(['mimetype', 'flac', 'project.json'])
    ui.handle!.dispose()
    await open(copy)
    expect(tracks()).toEqual(before)
    click('track.mute')
    const sound = readWav((await ui.handle!.save({ format: 'wav24' })).bytes).channels[0]!
    expect(Math.max(...sound)).toBeGreaterThan(0.5)
  })

  it('a project that cannot be made leaves the mix as the recovery copy', async () => {
    // a project holds at most eight channels
    await open(
      soundFile(
        Array.from({ length: 9 }, () => ramp(1)),
        'amb.wav',
      ),
    )
    click('toolbar.addTrack')
    const copy = await ui.handle!.save({ background: true })
    expect(copy).toMatchObject({ name: 'amb.wav', mimeType: 'audio/wav', saveAsFirst: true })
    expect(copy.asNew).toBeUndefined()
    expect(readWav(copy.bytes).channels).toHaveLength(9)
  })

  it('a new recovery capture cancels the encode of the last one', async () => {
    await open(mp3File())
    await applyEffect('effect.gain', [-1])
    const encode = holdEncode()
    const first = ui.handle!.save({ background: true })
    await vi.waitFor(() => expect(encode.signals).toHaveLength(1))
    const second = ui.handle!.save({ background: true })
    await expect(first).rejects.toMatchObject({ name: 'AbortError' })
    await vi.waitFor(() => expect(encode.signals).toHaveLength(2))
    // a save waiting for the recovery copy stops it too
    ui.handle!.stopRecoveryCopy!()
    await expect(second).rejects.toMatchObject({ name: 'AbortError' })
  })

  it('a label or a track name alone keeps an MP3 as it is', async () => {
    const file = mp3File()
    await open(file)
    click('toolbar.addLabel')
    const saved = await ui.handle!.save()
    expect(saved.bytes).toBe(file.bytes)
    expect(saved.notices).toContain(
      'The labels as they are now are not in this file. To keep them, save it as WAV, FLAC or a .gladaudio project.',
    )
    expect(encodeMp3).not.toHaveBeenCalled()
  })

  it("an MP3's chapters are its labels, and a sound edit saves them where they are now", async () => {
    const file = mp3File()
    const labels = [
      { id: 'l1', at: 0, end: 4000, text: 'One' },
      { id: 'l2', at: 4000, end: 8000, text: 'Two' },
    ]
    const marked = { labels, sampleRate: 8000, length: 8000 }
    const { bytes } = writeSoundInfo(file.bytes, {}, { toSource: false, marked })
    await open({ ...file, bytes })
    // as they were: the file as it is, and nothing to say
    expect(await ui.handle!.save()).not.toHaveProperty('notices')
    // the encoder's file: a whole frame, as four bytes alone are no MP3 to tag
    encodeMp3.mockResolvedValueOnce(file.bytes.slice())
    click('toolbar.addTrack')
    const saved = await ui.handle!.save()
    expect(soundInfo(saved.bytes).chapters).toEqual([
      { at: 0, end: 0.5, text: 'One' },
      { at: 0.5, end: 1, text: 'Two' },
    ])
  })

  it('a sound edit saved into an MP3 keeps its bitrate', async () => {
    // mp3File's frame header says 128 kbit/s; Save As MP3 would start at 192
    await open(mp3File())
    click('toolbar.addTrack')
    await expect(ui.handle!.save()).resolves.toMatchObject({ name: 'talk.mp3' })
    expect(encodeMp3.mock.calls.at(-1)).toContain(128)
  })

  it('a sound edit saved into a mono 22.05 kHz MP3 stays mono at 22.05 kHz', async () => {
    // docs/spec/audio.md, Bitrate: a voice memo, MPEG 2 at 64 kbit/s, mono
    const bytes = new Uint8Array(209)
    bytes.set([0xff, 0xf3, 0x80, 0xc0])
    stubDecoder([ramp(1)], 22050)
    await open({ id: 'memo', name: 'memo.mp3', bytes, mimeType: 'audio/mpeg', lastModified: 1 })
    click('toolbar.addTrack')
    await expect(ui.handle!.save()).resolves.toMatchObject({ name: 'memo.mp3' })
    const [buffer, , kbps] = encodeMp3.mock.calls.at(-1) as unknown as [
      { left: Float32Array; right?: Float32Array; sampleRate: number },
      unknown,
      number,
    ]
    expect(buffer.sampleRate).toBe(22050)
    expect(buffer.right).toBeUndefined()
    expect(buffer.left).toHaveLength(RATE)
    expect(kbps).toBe(64)
    // Save As MP3 is still stereo at an MPEG-1 rate
    await ui.handle!.save({ format: 'mp3', agent: true })
    const [copy] = encodeMp3.mock.calls.at(-1) as unknown as [
      { right?: Float32Array; sampleRate: number },
    ]
    expect(copy.sampleRate).toBe(48000)
    expect(copy.right).toBeDefined()
  })

  it('the tab is busy while recording', async () => {
    stubMicrophone()
    const onBusy = vi.fn()
    await open(soundFile([ramp(1), ramp(1)]), { onBusy })
    click('toolbar.record')
    await vi.waitFor(() => expect(onBusy).toHaveBeenCalledWith('Recording…'))
    click('toolbar.record')
    await vi.waitFor(() => expect(ui.host.querySelectorAll('.au-track')).toHaveLength(2))
    expect(onBusy).toHaveBeenLastCalledWith(null)
    expect(ui.ctx.exportFile).not.toHaveBeenCalled()
  })

  it('a microphone that disappears ends the recording and keeps the take', async () => {
    stubMicrophone()
    const onBusy = vi.fn()
    await open(soundFile([ramp(1), ramp(1)]), { onBusy })
    click('toolbar.record')
    await vi.waitFor(() => expect(onBusy).toHaveBeenCalledWith('Recording…'))
    // the headset disconnects: the browser stops the recorder itself
    ui.recorder!.stop()
    await vi.waitFor(() => expect(ui.host.querySelectorAll('.au-track')).toHaveLength(2))
    expect(ui.host.querySelector('meter')).toBeNull()
    expect(onBusy).toHaveBeenLastCalledWith(null)
    // Record starts a new take
    click('toolbar.record')
    await vi.waitFor(() => expect(onBusy).toHaveBeenLastCalledWith('Recording…'))
    click('toolbar.record')
    await vi.waitFor(() => expect(ui.host.querySelectorAll('.au-track')).toHaveLength(3))
  })

  it.each(['MediaRecorder', 'AudioContext'])(
    'a recording that cannot start releases the microphone (%s)',
    async (broken) => {
      const released = stubMicrophone()
      const onBusy = vi.fn()
      await open(soundFile([ramp(1), ramp(1)]), { onBusy })
      vi.stubGlobal(broken, function () {
        throw new DOMException('refused', 'NotSupportedError')
      })
      click('toolbar.record')
      await vi.waitFor(() => expect(released).toHaveBeenCalledOnce())
      flushSync()
      expect(ui.host.querySelector('[role="alert"]')).not.toBeNull()
      expect(onBusy).not.toHaveBeenCalled()
    },
  )

  it('a take that does not decode is offered as a download', async () => {
    const take = Uint8Array.of(1, 2, 3, 4, 5)
    stubMicrophone(take)
    const onBusy = vi.fn()
    await open(soundFile([ramp(1), ramp(1)]), { onBusy })
    let saved = (_: boolean) => {}
    vi.mocked(ui.ctx.exportFile).mockReturnValueOnce(new Promise((done) => (saved = done)))
    click('toolbar.record')
    await vi.waitFor(() => expect(onBusy).toHaveBeenCalledWith('Recording…'))
    click('toolbar.record')
    await vi.waitFor(() => expect(ui.ctx.exportFile).toHaveBeenCalled())
    flushSync()
    expect(ui.host.querySelector('[role="alert"]')?.textContent).toContain('damaged')
    // until the take is saved the tab is busy and Record waits
    const record = ui.host.querySelector('[data-command="toolbar.record"]')!
    expect(record.getAttribute('aria-disabled')).toBe('true')
    click('toolbar.record')
    expect(navigator.mediaDevices.getUserMedia).toHaveBeenCalledOnce()
    expect(onBusy).toHaveBeenLastCalledWith('Recording…')
    saved(true)
    await vi.waitFor(() => expect(record.getAttribute('aria-disabled')).toBeNull())
    const [kept] = vi.mocked(ui.ctx.exportFile).mock.calls[0]!
    expect(kept).toMatchObject({ name: 'Recording 1.wav', mimeType: 'audio/wav', bytes: take })
    expect(onBusy).toHaveBeenLastCalledWith(null)
    expect(ui.host.querySelectorAll('.au-track')).toHaveLength(1)
    expect(ui.host.textContent).not.toContain('not kept')
  })

  // the user's own No, or another save prompt, which takes the place of the offer
  it.each([
    ['is dismissed', async () => false, 'damaged'],
    ['fails', () => Promise.reject(new Error('The disk is full')), 'The disk is full'],
  ])('says that a take is not kept when its download %s', async (_, download, reason) => {
    stubMicrophone(Uint8Array.of(1, 2, 3, 4, 5))
    const onBusy = vi.fn()
    await open(soundFile([ramp(1), ramp(1)]), { onBusy })
    vi.mocked(ui.ctx.exportFile).mockImplementationOnce(download)
    click('toolbar.record')
    await vi.waitFor(() => expect(onBusy).toHaveBeenCalledWith('Recording…'))
    click('toolbar.record')
    await vi.waitFor(() => expect(onBusy).toHaveBeenLastCalledWith(null))
    flushSync()
    const said = ui.host.querySelector('[role="alert"]')?.textContent
    expect(said).toContain('The recording was not kept.')
    expect(said).toContain(reason)
  })

  it('a take that cannot be added is offered as a download, and Record works again', async () => {
    stubMicrophone()
    const onBusy = vi.fn()
    await open(soundFile([ramp(1), ramp(1)]), { onBusy })
    vi.spyOn(AudioDoc.prototype, 'commit').mockImplementationOnce(() => {
      throw new RangeError('Array buffer allocation failed')
    })
    click('toolbar.record')
    await vi.waitFor(() => expect(onBusy).toHaveBeenCalledWith('Recording…'))
    click('toolbar.record')
    const record = ui.host.querySelector('[data-command="toolbar.record"]')!
    await vi.waitFor(() => expect(record.getAttribute('aria-disabled')).toBeNull())
    expect(onBusy).toHaveBeenLastCalledWith(null)
    expect(ui.ctx.exportFile).toHaveBeenCalledOnce()
    expect(ui.host.querySelector('[role="alert"]')?.textContent).toContain('allocation failed')
    // the next take is a track
    click('toolbar.record')
    await vi.waitFor(() => expect(onBusy).toHaveBeenLastCalledWith('Recording…'))
    click('toolbar.record')
    await vi.waitFor(() => expect(ui.host.querySelectorAll('.au-track')).toHaveLength(2))
  })

  it('a file too long to decode in memory says so, never that it is damaged', async () => {
    const file = mp3File()
    vi.stubGlobal(
      'OfflineAudioContext',
      class {
        decodeAudioData = async () => {
          throw new RangeError('Array buffer allocation failed')
        }
      },
    )
    await expect(open(file)).rejects.toThrow('talk.mp3 is too long to open in memory.')
  })
})
