// SPDX-License-Identifier: Apache-2.0
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushSync } from 'svelte'
import type { EditorContext, EditorHandle, OfficeFile } from '@gladoffice/platform'
import { writeWav } from '@gladoffice/audio-core'
import { encodeFlacFile } from '@gladoffice/audio-core/flac'
import { decodeFlac } from '@gladoffice/audio-core/flac-decode'
import { mountEditor } from '../src/index'
import { createFront } from '@gladoffice/platform/front'
import { decodeAudio } from '../src/decode'
import { clipEdges, clock, fitZoom, rulerLabel, seconds, waveBars } from '../src/view'
import type { Track } from '@gladoffice/audio-core'
import { SFX } from '@gladoffice/music-core/sfx-ids'
import { muxOpus } from '@gladoffice/audio-core/encoders/ogg-mux'
import { editDuringSave } from '../../../tools/testing/edit-during-save.mjs'
import { stubMicrophone } from './harness'

// the WebCodecs Opus encoder is the browser's: a stand-in Ogg stream
const encodeOpus = vi.hoisted(() => vi.fn(async () => Uint8Array.of(0x4f, 0x67, 0x67, 0x53)))
vi.mock('@gladoffice/audio-core/encoders/opus', () => ({ encodeOpus }))
// the MP3 encoder is a WASM fetched on use: a stand-in that records its bitrate
const encodeMp3 = vi.hoisted(() => vi.fn(async () => Uint8Array.of(0xff, 0xfb, 0x90, 0)))
vi.mock('@gladoffice/audio-core/encoders/mp3', () => ({ encodeMp3 }))

const RATE = 8000

function wavFile(seconds = 2): OfficeFile {
  const left = Float32Array.from({ length: RATE * seconds }, (_, i) => 0.5 * Math.sin(i / 10))
  return {
    id: 'f1',
    name: 'voice.wav',
    bytes: writeWav([left, left], RATE),
    mimeType: 'audio/wav',
    lastModified: 1,
  }
}

function context(file?: OfficeFile): EditorContext {
  return {
    file,
    lang: 'en',
    platform: {} as EditorContext['platform'],
    onDirty: vi.fn(),
    onTitle: vi.fn(),
    onPlaying: vi.fn(),
    request: vi.fn(),
    exportFile: vi.fn(async () => true),
    onOpeningProgress: vi.fn(),
  }
}

/** a stand-in for Web Audio: buffers, sources and their start calls */
const sources: Record<string, unknown>[] = []
/** the channel count of each buffer played */
const buffers: number[] = []
class FakeAudioContext {
  currentTime = 0
  destination = {}
  resume = async () => {}
  close = async () => {}
  createBuffer(channels: number, length: number, sampleRate: number) {
    buffers.push(channels)
    return { numberOfChannels: channels, length, sampleRate, copyToChannel: () => {} }
  }
  createBufferSource() {
    const source: Record<string, unknown> = {
      loop: false,
      loopStart: 0,
      loopEnd: 0,
      connect: () => {},
      disconnect: () => {},
      stop: () => {},
      start: (when: number, offset: number, ...duration: number[]) =>
        (source.started = [when, offset, ...duration]),
    }
    sources.push(source)
    return source
  }
  createAnalyser() {
    return { fftSize: 1024, getFloatTimeDomainData: (a: Float32Array) => a.fill(0.25) }
  }
  createMediaStreamSource() {
    return { connect: () => {} }
  }
}

/** the browser's decoder: gives these channels for any file */
function stubDecoder(channels: Float32Array[], sampleRate = RATE) {
  vi.stubGlobal(
    'OfflineAudioContext',
    class {
      decodeAudioData = async () => ({
        numberOfChannels: channels.length,
        sampleRate,
        getChannelData: (c: number) => channels[c]!,
      })
    },
  )
}

/** a browser that encodes Opus and not AAC */
function stubOpusEncoder() {
  vi.stubGlobal('AudioData', class {})
  vi.stubGlobal('AudioEncoder', {
    isConfigSupported: async (config: AudioEncoderConfig) => ({
      supported: config.codec === 'opus',
    }),
  })
}

const ascii = (s: string) => Uint8Array.from(s, (c) => c.charCodeAt(0))

/** an Ogg file's first page: the codec's identification header */
function oggFile(name: string, header: string): OfficeFile {
  const packet = ascii(header)
  const bytes = new Uint8Array(28 + packet.length + 16)
  bytes.set(ascii('OggS'))
  bytes[5] = 2
  bytes[26] = 1
  bytes[27] = packet.length
  bytes.set(packet, 28)
  return { id: name, name, bytes, mimeType: 'audio/ogg', lastModified: 1 }
}

/** a whole Ogg Opus file, its comment packet too (its tags read: Save may encode over it) */
const opusFile = (name: string): OfficeFile => ({
  id: name,
  name,
  bytes: muxOpus([{ data: new Uint8Array(3), samples: 960 }], 312, 900, 1),
  mimeType: 'audio/ogg',
  lastModified: 1,
})

const VORBIS_HEAD = '\x01vorbis\0\0\0\0\x01\x80\xbb\0\0\0\0\0\0'

let handle: EditorHandle | undefined
let host: HTMLElement

async function open(file?: OfficeFile) {
  host = document.body.appendChild(document.createElement('div'))
  const ctx = context(file)
  handle = await mountEditor(host, ctx)
  flushSync()
  return ctx
}

/** an edit through the keys: copy everything and paste it at the start */
function doubleByPaste() {
  const editor = host.querySelector<HTMLElement>('.au-editor')!
  const key = (key: string, ctrlKey = true) =>
    editor.dispatchEvent(new KeyboardEvent('keydown', { key, ctrlKey, bubbles: true }))
  key('a')
  key('c')
  key('Home', false)
  key('v')
  flushSync()
}

const button = (name: string) =>
  [...host.querySelectorAll<HTMLButtonElement>('button')].find(
    (b) => b.getAttribute('aria-label') === name || b.textContent?.trim() === name,
  )!

/** a row of the Edit menu, the menu opened (docs/spec/audio.md, Editor) */
function editRow(name: string) {
  if (!host.querySelector('[data-au-edit][aria-expanded="true"]'))
    host.querySelector<HTMLButtonElement>('[data-au-edit]')!.click()
  flushSync()
  return [...host.querySelectorAll<HTMLButtonElement>('.gladoffice-menu [role="menuitem"]')].find(
    (row) => row.querySelector('.gladoffice-menu-label')?.textContent?.trim() === name,
  )!
}

beforeEach(() => {
  sources.length = 0
  buffers.length = 0
  vi.stubGlobal('AudioContext', FakeAudioContext)
  vi.stubGlobal('requestAnimationFrame', () => 0)
  vi.stubGlobal('cancelAnimationFrame', () => {})
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  )
  HTMLCanvasElement.prototype.getContext = (() =>
    null) as unknown as HTMLCanvasElement['getContext']
})

afterEach(() => {
  handle?.dispose()
  handle = undefined
  vi.unstubAllGlobals()
  document.body.replaceChildren()
})

describe('audio editor', () => {
  it('the File row holds the whole toolbar: Sound effects, Edit and Effects, then the icon groups', async () => {
    await open(wavFile())
    const row = host.querySelector<HTMLElement>('.gladoffice-file-row')!
    expect(host.querySelectorAll('.gladoffice-file-row')).toHaveLength(1)
    expect(host.querySelector('.au-toolbar')).toBeNull()
    expect(row.querySelector('.gladoffice-quick-access-separator')).not.toBeNull()
    // Sound effects right after Quick access
    const quick = row.querySelector('.gladoffice-quick-access')!
    expect(quick.nextElementSibling?.querySelector('[data-au-sounds]')).not.toBeNull()
    expect(
      [...row.querySelectorAll('.gladoffice-menubar-button')].map((b) => b.textContent?.trim()),
    ).toEqual(['Edit', 'Effects'])
    expect(
      [...row.querySelectorAll<HTMLElement>('[data-toolbar-group]')].map(
        (group) => group.dataset.toolbarGroup,
      ),
    ).toEqual(['menus', 'edit', 'record', 'tracks', 'zoom'])
    const tools = [...row.querySelectorAll<HTMLButtonElement>('.gladoffice-tool-button')].filter(
      (b) => !b.hidden,
    )
    expect(tools.map((b) => b.getAttribute('aria-label'))).toEqual([
      'Cut',
      'Copy',
      'Paste',
      'Delete',
      'Split',
      'Record',
      'Add track',
      'Import audio',
      'Keyboard shortcuts',
      'Zoom out',
      'Zoom in',
      'Zoom to fit',
    ])
    for (const tool of tools) expect(tool.title).toMatch(tool.getAttribute('aria-label')!)
    expect(button('Cut').title).toMatch(/^Cut \((Ctrl\+X|⌘X)\)$/)
    expect(button('Record').getAttribute('aria-pressed')).toBe('false')
    // the commands keep their enabled state: no selection, no range commands
    expect(button('Cut').disabled).toBe(true)
    expect(editRow('Trim').disabled).toBe(true)
    expect(editRow('Join').disabled).toBe(false)
  })

  it('the File row has File and Quick access', async () => {
    const ctx = await open()
    expect(host.querySelector('.gladoffice-file-row .gladoffice-file-menu-trigger')).not.toBeNull()
    const quick = host.querySelector('.gladoffice-file-row .gladoffice-quick-access')!
    expect([...quick.querySelectorAll('button')].map((b) => b.getAttribute('aria-label'))).toEqual([
      'Save',
      'Undo',
      'Redo',
      'Search commands',
    ])
    expect(ctx.onTitle).toHaveBeenCalledWith('Untitled.wav')
    button('Save').click()
    expect(ctx.request).not.toHaveBeenCalled()
    const file = await handle!.save()
    expect(file.name).toBe('Untitled.wav')
    expect(new TextDecoder().decode(file.bytes.subarray(8, 12))).toBe('WAVE')
  })

  it('Save As lists only the formats this browser encodes', async () => {
    await open()
    // M4A by the bundled AAC encoder where the browser has none (docs/spec/audio.md, Formats)
    expect(handle!.saveFormats!().map((f) => f.id)).toEqual([
      'wav',
      'wav24',
      'flac',
      'flac24',
      'mp3',
      'm4a',
      'gladaudio',
      'gladaudio_folder',
    ])
    handle!.dispose()
    document.body.replaceChildren()
    // a browser that encodes Opus and not AAC: M4A by the bundled encoder still
    vi.stubGlobal('AudioData', class {})
    vi.stubGlobal('AudioEncoder', {
      isConfigSupported: async (config: AudioEncoderConfig) => ({
        supported: config.codec === 'opus',
      }),
    })
    await open(wavFile())
    expect(handle!.saveFormats!().map((f) => f.id)).toEqual([
      'wav',
      'wav24',
      'flac',
      'flac24',
      'mp3',
      'm4a',
      'ogg',
      'gladaudio',
      'gladaudio_folder',
    ])
    // Save As FLAC renames the file and writes a FLAC stream
    const flac = await handle!.save({ format: 'flac' })
    expect(flac.name).toBe('voice.flac')
    expect(new TextDecoder().decode(flac.bytes.subarray(0, 4))).toBe('fLaC')
  })

  it('a selection plays as a loop', async () => {
    const ctx = await open(wavFile())
    const canvas = host.querySelector<HTMLCanvasElement>('canvas.au-wave')!
    // zoom: one frame a pixel from 0; select from frame 1000 to 3000
    const down = new MouseEvent('pointerdown', { bubbles: true, button: 0 }) as PointerEvent
    Object.defineProperty(down, 'offsetX', { value: 1000 })
    const move = new MouseEvent('pointermove', { bubbles: true }) as PointerEvent
    Object.defineProperty(move, 'offsetX', { value: 3000 })
    const editor = host.querySelector<HTMLElement>('.au-editor')!
    editor.dispatchEvent(new KeyboardEvent('keydown', { key: 'Home', bubbles: true }))
    // a 1:1 view, whatever the measured width
    const zoomIn = button('Zoom in')
    for (let i = 0; i < 20; i++) zoomIn.click()
    for (let i = 0; i < 4; i++) button('Zoom out').click()
    flushSync()
    canvas.dispatchEvent(down)
    canvas.dispatchEvent(move)
    canvas.dispatchEvent(new MouseEvent('pointerup', { bubbles: true }))
    flushSync()
    button('Loop the selection').click()
    button('Play').click()
    flushSync()
    const source = sources.at(-1)!
    expect(source.loop).toBe(true)
    const [start, end] = [source.loopStart as number, source.loopEnd as number]
    expect(end).toBeGreaterThan(start)
    expect((source.started as number[])[1]).toBeCloseTo(start, 6)
    expect(ctx.onPlaying).toHaveBeenCalledWith(true, expect.objectContaining({ paused: false }))
    expect(button('Pause')).toBeTruthy()
    button('Stop').click()
    expect(ctx.onPlaying).toHaveBeenLastCalledWith(false)
  })

  describe('recording', () => {
    it('record adds a track', async () => {
      const stopTrack = stubMicrophone()
      const ctx = await open(wavFile())
      expect(host.querySelectorAll('.au-track')).toHaveLength(1)
      expect(navigator.mediaDevices.getUserMedia).not.toHaveBeenCalled()
      button('Record').click()
      await vi.waitFor(() => expect(host.querySelector('meter')).not.toBeNull())
      // no voice processing: it takes a held note for noise and turns it down
      expect(navigator.mediaDevices.getUserMedia).toHaveBeenCalledWith({
        audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
      })
      button('Stop recording').click()
      await vi.waitFor(() => expect(host.querySelectorAll('.au-track')).toHaveLength(2))
      expect(stopTrack).toHaveBeenCalled()
      expect(host.querySelectorAll('.au-track')[1]!.textContent).toContain('Recording 1')
      expect(ctx.onDirty).toHaveBeenLastCalledWith(true)
      expect(await handle!.undo!()).toBe(true)
      flushSync()
      expect(host.querySelectorAll('.au-track')).toHaveLength(1)
    })

    it('a recording goes on behind another tab and is kept as a track on return', async () => {
      // docs/spec/shell.md, Background tabs rest: leaving a tab never drops a take
      const stopTrack = stubMicrophone()
      const front = createFront(true)
      host = document.body.appendChild(document.createElement('div'))
      handle = await mountEditor(host, { ...context(wavFile()), front: front.signal })
      flushSync()
      button('Record').click()
      await vi.waitFor(() => expect(host.querySelector('meter')).not.toBeNull())
      front.set(false)
      flushSync()
      expect(stopTrack).not.toHaveBeenCalled()
      front.set(true)
      flushSync()
      expect(host.querySelector('meter')).not.toBeNull()
      button('Stop recording').click()
      await vi.waitFor(() => expect(host.querySelectorAll('.au-track')).toHaveLength(2))
      expect(host.querySelectorAll('.au-track')[1]!.textContent).toContain('Recording 1')
    })

    it('the first recording takes the empty track as Recording 1; Stop ends it; the time runs', async () => {
      stubMicrophone()
      const now = vi.spyOn(performance, 'now').mockReturnValue(1000)
      await open()
      button('Record').click()
      await vi.waitFor(() => expect(host.querySelector('meter')).not.toBeNull())
      now.mockReturnValue(2500)
      await vi.waitFor(() => expect(host.querySelector('.au-time')!.textContent).toBe('0:01.500'))
      // the transport's Stop stops the recording
      button('Stop').click()
      await vi.waitFor(() => expect(host.querySelector('meter')).toBeNull())
      await vi.waitFor(() =>
        expect(host.querySelector('.au-track')!.textContent).toContain('Recording 1'),
      )
      expect(host.querySelectorAll('.au-track')).toHaveLength(1)
      // a second one goes to a new track, the next number
      button('Record').click()
      await vi.waitFor(() => expect(host.querySelector('meter')).not.toBeNull())
      button('Stop recording').click()
      await vi.waitFor(() => expect(host.querySelectorAll('.au-track')).toHaveLength(2))
      expect(host.querySelectorAll('.au-track')[1]!.textContent).toContain('Recording 2')
      // one undo step each: the empty track comes back
      expect(handle!.undo!()).toBe(true)
      expect(handle!.undo!()).toBe(true)
      flushSync()
      expect(host.querySelector('.au-track')!.textContent).toContain('Track 1')
      now.mockRestore()
    })

    it('a second Record while the microphone is asked for asks nothing more, and the close stops the one recorder', async () => {
      const stopTrack = stubMicrophone()
      let grant!: () => void
      const asked = new Promise<void>((resolve) => (grant = resolve))
      vi.mocked(navigator.mediaDevices.getUserMedia).mockImplementation(async () => {
        await asked
        return { getTracks: () => [{ stop: stopTrack }] } as unknown as MediaStream
      })
      await open(wavFile())
      button('Record').click()
      await vi.waitFor(() => expect(navigator.mediaDevices.getUserMedia).toHaveBeenCalledTimes(1))
      button('Record').click()
      await new Promise((resolve) => setTimeout(resolve, 0))
      grant()
      await vi.waitFor(() => expect(host.querySelector('meter')).not.toBeNull())
      expect(navigator.mediaDevices.getUserMedia).toHaveBeenCalledTimes(1)
      handle!.dispose()
      handle = undefined
      await vi.waitFor(() => expect(stopTrack).toHaveBeenCalledTimes(1))
    })

    it('a microphone granted after the tab closed is released at once and never records', async () => {
      const stopTrack = stubMicrophone()
      let grant!: () => void
      const asked = new Promise<void>((resolve) => (grant = resolve))
      vi.mocked(navigator.mediaDevices.getUserMedia).mockImplementationOnce(async () => {
        await asked
        return { getTracks: () => [{ stop: stopTrack }] } as unknown as MediaStream
      })
      const start = vi.spyOn(MediaRecorder.prototype, 'start')
      await open(wavFile())
      button('Record').click()
      await vi.waitFor(() => expect(navigator.mediaDevices.getUserMedia).toHaveBeenCalled())
      handle!.dispose()
      handle = undefined
      grant()
      await vi.waitFor(() => expect(stopTrack).toHaveBeenCalled())
      expect(start).not.toHaveBeenCalled()
    })
  })

  it('an MP3 the decoder gives with its encoder delay and padding is trimmed to its length', async () => {
    // the head of a 1 s MP3 at 8 kHz from ffmpeg's LAME: an MPEG 2.5 Layer III mono frame
    // whose Info tag counts 16 frames, and a LAME tag of 576 samples' delay and 640 padding;
    // the frame is 288 bytes and the next one follows
    const mp3 = new Uint8Array(2 * 288)
    for (const at of [0, 288]) mp3.set([0xff, 0xe3, 0x48, 0xc0], at)
    mp3.set(ascii('Info'), 13)
    mp3.set([0, 0, 0, 1, 0, 0, 0, 16], 17)
    mp3.set(ascii('Lavc62.11'), 25)
    mp3.set([0x24, 0x02, 0x80], 46)
    // WebKit's decoder gives all 16 frames of 576 samples; Chromium's trims them to 8000
    const untrimmed = Float32Array.from({ length: 9216 }, (_, i) => i)
    stubDecoder([untrimmed], 8000)
    const decoded = await decodeAudio(mp3)
    expect(decoded.channels[0]!.length).toBe(8000)
    expect(decoded.channels[0]![0]).toBe(576 + 529)
    stubDecoder([new Float32Array(8000)], 8000)
    expect((await decodeAudio(mp3)).channels[0]!.length).toBe(8000)
    // a decoder that trimmed only part of it (Firefox's 529) is not cut again
    stubDecoder([new Float32Array(9216 - 529)], 8000)
    expect((await decodeAudio(mp3)).channels[0]!.length).toBe(9216 - 529)
  })

  it('a 24-bit FLAC saves back at 24 bits', async () => {
    // values a 16-bit file cannot hold
    const left = Float32Array.from(
      { length: RATE },
      (_, i) => 0.3 * Math.sin(i / 7) + (i % 3) / 2 ** 22,
    )
    const source = encodeFlacFile([left], RATE, 24)
    const exact = decodeFlac(source).channels[0]!
    stubDecoder([Float32Array.from(exact, (v) => v / 2 ** 23)])
    const ctx = await open({
      id: 'f2',
      name: 'take.flac',
      bytes: source,
      mimeType: 'audio/flac',
      lastModified: 1,
    })
    expect(ctx.onTitle).toHaveBeenCalledWith('take.flac')
    // the source's depth comes first in each pair, so Save As preselects it
    expect(handle!.saveFormats!().map((f) => f.id)).toEqual([
      'wav24',
      'wav',
      'flac24',
      'flac',
      'mp3',
      'm4a',
      'gladaudio',
      'gladaudio_folder',
    ])
    doubleByPaste()
    const saved = await handle!.save()
    expect(saved).toMatchObject({ name: 'take.flac', mimeType: 'audio/flac' })
    const back = decodeFlac(saved.bytes)
    expect(back.info.bits).toBe(24)
    expect(back.channels[0]!.length).toBe(2 * exact.length)
    expect(back.channels[0]!.subarray(0, exact.length)).toEqual(exact)
    expect(decodeFlac((await handle!.save({ format: 'flac' })).bytes).info.bits).toBe(16)
    expect(decodeFlac((await handle!.save({ format: 'flac24' })).bytes).info.bits).toBe(24)
  })

  it('Save on an Ogg Vorbis file is Save As to Ogg Opus with a notice', async () => {
    stubOpusEncoder()
    stubDecoder([new Float32Array(RATE).fill(0.25)], 48000)
    const ctx = await open(oggFile('song.ogg', VORBIS_HEAD))
    expect(ctx.onTitle).toHaveBeenCalledWith('song.ogg')
    expect(ctx.onDirty).not.toHaveBeenCalledWith(true)
    // Save is refused as a cancel and asked again as Save As (the type list then)
    await expect(handle!.save()).rejects.toMatchObject({ name: 'AbortError' })
    await new Promise((resolve) => setTimeout(resolve))
    expect(ctx.request).toHaveBeenCalledWith('save-as')
    // a recovery copy is not a save
    await expect(handle!.save({ background: true })).resolves.toMatchObject({ name: 'song.ogg' })
    const saved = await saveAs('ogg')
    // the stand-in's one page has no valid checksum, so its tags do not read
    const unread =
      'The file was written without any tags of the original (an Ogg page checksum is wrong).'
    expect(saved).toMatchObject({
      name: 'song.ogg',
      mimeType: 'audio/ogg',
      notices: ['Ogg Vorbis cannot be written; the file is saved as Ogg Opus.', unread],
    })
    expect(encodeOpus).toHaveBeenCalled()
    // another type says nothing about Opus
    expect((await handle!.save({ format: 'wav' })).notices).toEqual([unread])
    // once written as Opus, Save saves in place
    handle!.saved!({ ...saved, name: 'song.ogg' })
    await expect(handle!.save()).resolves.toMatchObject({ name: 'song.ogg' })
  })

  it('an .opus file saves back as .opus', async () => {
    stubOpusEncoder()
    stubDecoder([new Float32Array(RATE).fill(0.25)], 48000)
    const ctx = await open(opusFile('talk.opus'))
    expect(ctx.onTitle).toHaveBeenCalledWith('talk.opus')
    expect(ctx.onDirty).not.toHaveBeenCalledWith(true)
    doubleByPaste()
    encodeOpus.mockClear()
    const saved = await handle!.save()
    expect(saved).toMatchObject({ name: 'talk.opus', mimeType: 'audio/ogg' })
    expect(saved.notices).toBeUndefined()
    expect(encodeOpus).toHaveBeenCalledOnce()
    expect((await saveAs('ogg')).name).toBe('talk.opus')
  })

  it('review r13: an M4A after a sound edit is Save As in any browser, never encoded in place', async () => {
    vi.stubGlobal('AudioData', class {})
    vi.stubGlobal('AudioEncoder', { isConfigSupported: async () => ({ supported: true }) })
    stubDecoder([new Float32Array(RATE).fill(0.25)], 48000)
    // an M4A whose sample entry names AAC (esds object type 0x40)
    const box = (type: string, ...body: Uint8Array[]) => {
      const size = 8 + body.reduce((n, b) => n + b.length, 0)
      const out = new Uint8Array(size)
      new DataView(out.buffer).setUint32(0, size)
      out.set(ascii(type), 4)
      let at = 8
      for (const b of body) out.set(b, (at += b.length) - b.length)
      return out
    }
    const esds = box(
      'esds',
      new Uint8Array(4),
      Uint8Array.of(3, 0x80, 0x80, 0x80, 0x14, 0, 1, 0, 4, 0x80, 0x80, 0x80, 0x0c, 0x40),
      new Uint8Array(20),
    )
    const bytes = new Uint8Array([
      ...box('ftyp', ascii('M4A '), new Uint8Array(4)),
      ...box('stsd', new Uint8Array(8), box('mp4a', new Uint8Array(28), esds)),
    ])
    const ctx = await open({
      id: 'a',
      name: 'talk.m4a',
      bytes,
      mimeType: 'audio/mp4',
      lastModified: 1,
    })
    expect(ctx.onTitle).toHaveBeenCalledWith('talk.m4a')
    doubleByPaste()
    await expect(handle!.save()).rejects.toMatchObject({ name: 'AbortError' })
    await new Promise((resolve) => setTimeout(resolve))
    expect(ctx.request).toHaveBeenCalledWith('save-as')
  })

  it("Save As in another format leaves the editor's name and format for the next Save", async () => {
    // a real WAV: bytes of no known encoding are never encoded again (review r10)
    await open({
      id: 'w1',
      name: 'master.wav',
      bytes: writeWav([new Float32Array(RATE).fill(0.25)], RATE),
      mimeType: 'audio/wav',
      lastModified: 1,
    })
    doubleByPaste()
    const copy = await handle!.save({ format: 'flac' })
    expect(copy).toMatchObject({ name: 'master.flac', mimeType: 'audio/flac' })
    // the shell wrote a copy and never called saved: Save writes the WAV again
    await expect(handle!.save()).resolves.toMatchObject({
      name: 'master.wav',
      mimeType: 'audio/wav',
    })
    // a file the shell adopts is the editor's format from then on
    const adopted = await handle!.save({ format: 'flac' })
    handle!.saved!(adopted)
    doubleByPaste()
    await expect(handle!.save()).resolves.toMatchObject({
      name: 'master.flac',
      mimeType: 'audio/flac',
    })
  })

  it('Save As MP3 and Opus asks the bitrate, 192 and 160 kbit/s at first', async () => {
    stubOpusEncoder()
    await open(wavFile())
    const dialog = () => host.querySelector<HTMLElement>('[role="dialog"]')
    const choose = async (format: string) => {
      const saving = handle!.save({ format })
      saving.catch(() => {})
      await vi.waitFor(() => expect(dialog()?.querySelector('[role="combobox"]')).toBeTruthy())
      // the shared Select: its trigger's value is the rate
      return { saving, select: dialog()!.querySelector<HTMLButtonElement>('[role="combobox"]')! }
    }
    /** the rate's rows, opened */
    const rows = (select: HTMLButtonElement) => {
      if (select.getAttribute('aria-expanded') !== 'true') select.click()
      flushSync()
      return [...dialog()!.querySelectorAll<HTMLElement>('[role="option"]')]
    }
    const pick = (select: HTMLButtonElement, value: string) => {
      rows(select)
        .find((row) => row.dataset.value === value)!
        .click()
      flushSync()
    }
    const press = (label: string) =>
      [...dialog()!.querySelectorAll('button')]
        .find((b) => b.textContent?.trim() === label)!
        .click()
    // MP3: the MPEG rates around today's 192 kbit/s
    let { saving, select } = await choose('mp3')
    expect(dialog()!.textContent).toContain('Save as MP3')
    expect(rows(select).map((o) => o.textContent?.trim())).toEqual(
      ['96', '128', '160', '192', '256', '320'].map((n) => `${n} kbit/s`),
    )
    expect(select.value).toBe('192')
    pick(select, '128')
    press('Save')
    await expect(saving).resolves.toMatchObject({ name: 'voice.mp3' })
    expect(encodeMp3.mock.calls.at(-1)).toContain(128)
    expect(dialog()).toBeNull()
    // the choice is kept for the next Save As in that format
    ;({ saving, select } = await choose('mp3'))
    expect(select.value).toBe('128')
    press('Save')
    await saving
    // Opus: 160 kbit/s at first; Cancel writes nothing
    const opusCalls = encodeOpus.mock.calls.length
    ;({ saving, select } = await choose('ogg'))
    expect(select.value).toBe('160')
    press('Cancel')
    await expect(saving).rejects.toMatchObject({ name: 'AbortError' })
    expect(encodeOpus.mock.calls.length).toBe(opusCalls)
    ;({ saving, select } = await choose('ogg'))
    pick(select, '96')
    press('Save')
    await saving
    expect(encodeOpus.mock.calls.at(-1)).toContain(96000)
    // an AI's Save As asks nothing and takes the last choice (agent-rpc.md, #20)
    encodeMp3.mockClear()
    await handle!.save({ format: 'mp3', agent: true })
    expect(dialog()).toBeNull()
    expect(encodeMp3.mock.calls.at(-1)).toContain(128)
    // the agent's export asks nothing and takes the last choice
    encodeMp3.mockClear()
    await (handle as EditorHandle & { exportAs(id: string): Promise<OfficeFile> }).exportAs('mp3')
    expect(dialog()).toBeNull()
    expect(encodeMp3.mock.calls.at(-1)).toContain(128)
  })

  it('Save As MP3 takes the given bitrate', async () => {
    stubOpusEncoder()
    await open(wavFile())
    const dialog = () => host.querySelector<HTMLElement>('[role="dialog"]')
    encodeMp3.mockClear()
    await expect(
      handle!.save({ format: 'mp3', agent: true, settings: { bitrate: 256 } }),
    ).resolves.toMatchObject({ name: 'voice.mp3' })
    expect(dialog()).toBeNull()
    expect(encodeMp3.mock.calls.at(-1)).toContain(256)
    await handle!.save({ format: 'ogg', agent: true, settings: { bitrate: 96 } })
    expect(encodeOpus.mock.calls.at(-1)).toContain(96000)
    // a rate the format does not offer is not taken: the default
    encodeMp3.mockClear()
    await handle!.save({ format: 'mp3', agent: true, settings: { bitrate: 7 } })
    expect(encodeMp3.mock.calls.at(-1)).toContain(192)
    // the agent's export takes it too (document_export's options)
    await handle!.exportAs!('mp3', { settings: { bitrate: 256 } })
    expect(encodeMp3.mock.calls.at(-1)).toContain(256)
  })

  it('a save says how many muted tracks were left out of the file', async () => {
    await open(wavFile())
    // an empty track counts for nothing, muted or not
    button('Add track').click()
    flushSync()
    const mutes = () =>
      [...host.querySelectorAll<HTMLButtonElement>('button')].filter(
        (b) => b.getAttribute('aria-label') === 'Mute',
      )
    mutes()[1]!.click()
    flushSync()
    expect((await handle!.save()).notices).toBeUndefined()
    mutes()[0]!.click()
    flushSync()
    const saved = await handle!.save({ format: 'flac' })
    expect(saved.notices).toEqual(['1 muted track was left out of the saved file.'])
    // a recovery copy says nothing
    expect((await handle!.save({ background: true })).notices).toBeUndefined()
    // with a solo, the other tracks are left out as if muted
    mutes()[0]!.click()
    flushSync()
    const solos = [...host.querySelectorAll<HTMLButtonElement>('button')].filter(
      (b) => b.getAttribute('aria-label') === 'Solo',
    )
    solos[1]!.click()
    flushSync()
    expect((await handle!.save()).notices).toEqual([
      '1 muted track was left out of the saved file.',
    ])
  })

  it('a save shows Saving… with the share encoded before the file is written', async () => {
    stubOpusEncoder()
    stubDecoder([new Float32Array(RATE).fill(0.25)], 48000)
    await open(opusFile('talk.opus'))
    doubleByPaste()
    const seen: (string | null | undefined)[] = []
    encodeOpus.mockImplementationOnce(
      async (_buffer?: unknown, progress?: (share: number) => void) => {
        flushSync()
        seen.push(host.querySelector('.au-live .au-status')?.textContent)
        progress?.(0.4)
        flushSync()
        seen.push(host.querySelector('.au-live .au-status')?.textContent?.replace(/\s+/g, ' '))
        return Uint8Array.of(0x4f, 0x67, 0x67, 0x53)
      },
    )
    // the live region is there before its first message
    expect(host.querySelector('.au-live[role="status"]')).not.toBeNull()
    const saved = handle!.save()
    flushSync()
    expect(host.querySelector('.au-status')?.textContent).toBe('Saving…')
    await expect(saved).resolves.toMatchObject({ name: 'talk.opus' })
    expect(seen).toEqual(['Saving…', 'Saving… 40%'])
    flushSync()
    expect(host.querySelector('.au-status')).toBeNull()
  })

  it('Cancel during an audio save rejects as a cancellation and leaves the sound unsaved', async () => {
    stubOpusEncoder()
    const ctx = await open(wavFile())
    doubleByPaste()
    let encoding = false
    let stopped: unknown
    let resume!: () => void
    encodeOpus.mockImplementationOnce(
      async (_buffer?: unknown, progress?: (share: number) => void) => {
        progress?.(0.4)
        encoding = true
        await new Promise<void>((resolve) => (resume = resolve))
        // the page's encoder stops at its next chunk
        try {
          progress?.(0.5)
        } catch (error) {
          stopped = error
          throw error
        }
        return Uint8Array.of(0)
      },
    )
    // Save As Ogg Opus, which encodes on the page
    const save = saveAs('ogg')
    await vi.waitFor(() => expect(encoding).toBe(true), { timeout: 5000 })
    flushSync()
    const cancel = [...host.querySelectorAll<HTMLButtonElement>('button')].find(
      (b) => b.textContent?.trim() === 'Cancel',
    )
    expect(cancel).toBeDefined()
    cancel!.click()
    const error = await save.catch((e: unknown) => e)
    expect(error).toMatchObject({ name: 'AbortError' })
    resume()
    await vi.waitFor(() => expect(stopped).toMatchObject({ name: 'AbortError' }))
    flushSync()
    expect(host.querySelector('.au-status')).toBeNull()
    expect(ctx.onDirty).toHaveBeenLastCalledWith(true)
    expect(ctx.onDirty).not.toHaveBeenCalledWith(false)
    expect(ctx.onTitle).toHaveBeenLastCalledWith('voice.wav')
    // the next Save writes in the file's own format, under its own name
    await expect(handle!.save()).resolves.toMatchObject({
      name: 'voice.wav',
      mimeType: 'audio/wav',
    })
  })
})

/** Save As MP3 or Ogg Opus, its bitrate dialog answered with its preselected rate */
async function saveAs(format: string) {
  // the dialog's chunk loads on use; under load its transform alone outlasts waitFor's 1 s
  await import('../src/ask-bitrate')
  const saving = handle!.save({ format })
  const dialog = () => host.querySelector<HTMLElement>('[role="dialog"]')
  await vi.waitFor(() => expect(dialog()?.querySelector('[role="combobox"]')).toBeTruthy())
  dialog()!.querySelector<HTMLButtonElement>('button[type="submit"]')!.click()
  return saving
}

/** a key pressed on the editor (or on `target`) */
function press(key: string, init: KeyboardEventInit = {}, target?: HTMLElement) {
  const at = target ?? host.querySelector<HTMLElement>('.au-editor')!
  const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init })
  at.dispatchEvent(event)
  flushSync()
  return event
}

/** a 1:1 view (one frame a pixel from 0), then a drag from frame `a` to `b` */
function selectFrames(a: number, b: number) {
  press('Home')
  for (let i = 0; i < 20; i++) button('Zoom in').click()
  for (let i = 0; i < 4; i++) button('Zoom out').click()
  flushSync()
  const canvas = host.querySelector<HTMLCanvasElement>('canvas.au-wave')!
  const at = (type: string, x: number) => {
    const event = new MouseEvent(type, { bubbles: true, button: 0 }) as PointerEvent
    Object.defineProperty(event, 'offsetX', { value: x })
    canvas.dispatchEvent(event)
  }
  at('pointerdown', a)
  at('pointermove', b)
  at('pointerup', b)
  flushSync()
}

/** Effects › the effect: its dialog, once there (its code loads with the first effect opened) */
async function openEffect(name: string) {
  button('Effects').click()
  flushSync()
  button(name).click()
  await vi.waitFor(() => expect(host.querySelector('[role="dialog"]')).not.toBeNull())
  flushSync()
  return host.querySelector<HTMLElement>('[role="dialog"]')!
}

describe('audio editor usability', () => {
  it('Paste is enabled after Cut and after Copy', async () => {
    await open(wavFile())
    expect(button('Paste').disabled).toBe(true)
    press('a', { ctrlKey: true })
    button('Cut').click()
    flushSync()
    expect(button('Paste').disabled).toBe(false)
    handle!.dispose()
    document.body.replaceChildren()
    await open(wavFile())
    press('a', { ctrlKey: true })
    button('Copy').click()
    flushSync()
    expect(button('Paste').disabled).toBe(false)
  })

  it('Preview runs the effect on the selected part, wherever it starts', async () => {
    await open(wavFile())
    selectFrames(RATE, RATE + RATE / 2)
    await openEffect('Gain')
    const before = sources.length
    button('Preview').click()
    // the effect's runner loads on first use
    await vi.waitFor(() => expect(sources.length).toBe(before + 1), { timeout: 10_000 })
    expect(host.querySelector('[role="alert"]')).toBeNull()
    // the excerpt from its start
    expect((sources.at(-1)!.started as number[])[1]).toBe(0)
  })

  it("the tab's seek keeps the loop and the buffer, and resume goes on from the pause", async () => {
    // one animation loop at a time, and none once the tab closes
    const frames = new Set<number>()
    let next = 0
    vi.stubGlobal('requestAnimationFrame', () => (frames.add(++next), next))
    vi.stubGlobal('cancelAnimationFrame', (id: number) => frames.delete(id))
    const ctx = await open(wavFile())
    selectFrames(1000, 3000)
    button('Loop the selection').click()
    button('Play').click()
    flushSync()
    const made = buffers.length
    for (const frame of [1500, 1800, 2000, 2200, 2500]) {
      handle!.playback!({ action: 'seek', position: frame / RATE })
      expect(frames.size).toBe(1)
    }
    // no new copy of the sound per seek, and the loop stays
    expect(buffers.length).toBe(made)
    let source = sources.at(-1)!
    expect(source.loop).toBe(true)
    expect(source.loopStart).toBeCloseTo(1000 / RATE, 6)
    expect((source.started as number[])[1]).toBeCloseTo(2500 / RATE, 6)
    // the loop is still the selection: a seek outside it lands at its start
    handle!.playback!({ action: 'seek', position: 3500 / RATE })
    expect((sources.at(-1)!.started as number[])[1]).toBeCloseTo(1000 / RATE, 6)
    handle!.playback!({ action: 'seek', position: 2500 / RATE })

    handle!.playback!({ action: 'pause' })
    flushSync()
    expect(ctx.onPlaying).toHaveBeenLastCalledWith(false, expect.objectContaining({ paused: true }))
    handle!.playback!({ action: 'play' })
    await vi.waitFor(() => expect(button('Pause')).toBeTruthy())
    source = sources.at(-1)!
    expect(source.loop).toBe(true)
    expect((source.started as number[])[1]).toBeCloseTo(2500 / RATE, 6)
    expect(buffers.length).toBe(made)
    handle!.dispose()
    handle = undefined
    expect(frames.size).toBe(0)
  })

  it("the tab's seek stays inside a selection played once, and stops at its end", async () => {
    const ctx = await open(wavFile())
    selectFrames(1000, 3000)
    button('Play').click()
    flushSync()
    // before the selection: from its start, still ending at its end
    handle!.playback!({ action: 'seek', position: 500 / RATE })
    let started = sources.at(-1)!.started as number[]
    expect(started[1]).toBeCloseTo(1000 / RATE, 6)
    expect(started[2]).toBeCloseTo(2000 / RATE, 6)
    handle!.playback!({ action: 'seek', position: 2000 / RATE })
    started = sources.at(-1)!.started as number[]
    expect(started[1]).toBeCloseTo(2000 / RATE, 6)
    expect(started[2]).toBeCloseTo(1000 / RATE, 6)
    // past its end: it stops there, never plays on to the file's end
    const count = sources.length
    handle!.playback!({ action: 'seek', position: 3500 / RATE })
    flushSync()
    expect(sources.length).toBe(count)
    expect(button('Play')).toBeTruthy()
    expect(ctx.onPlaying).toHaveBeenLastCalledWith(false)
  })

  it('the played range is the one that started, whatever is selected since; a paused seek past it ends playback', async () => {
    const ctx = await open(wavFile())
    selectFrames(1000, 3000)
    button('Play').click()
    flushSync()
    // everything selected while it plays: the seek still stays inside 1000–3000
    press('a', { ctrlKey: true })
    handle!.playback!({ action: 'seek', position: 500 / RATE })
    const started = sources.at(-1)!.started as number[]
    expect(started[1]).toBeCloseTo(1000 / RATE, 6)
    expect(started[2]).toBeCloseTo(2000 / RATE, 6)
    // paused, a seek inside moves where Play goes on; past the end it is over, not paused
    handle!.playback!({ action: 'pause' })
    flushSync()
    handle!.playback!({ action: 'seek', position: 2500 / RATE })
    flushSync()
    expect(ctx.onPlaying).toHaveBeenLastCalledWith(false, expect.objectContaining({ paused: true }))
    const count = sources.length
    handle!.playback!({ action: 'seek', position: 3500 / RATE })
    flushSync()
    expect(sources.length).toBe(count)
    expect(ctx.onPlaying).toHaveBeenLastCalledWith(false)
  })

  it("an effect's preview is a plain sound for the tab, which cannot resume it", async () => {
    const ctx = await open(wavFile())
    selectFrames(RATE, RATE + RATE / 2)
    await openEffect('Gain')
    button('Preview').click()
    await vi.waitFor(() => expect(ctx.onPlaying).toHaveBeenCalled())
    expect(ctx.onPlaying).toHaveBeenLastCalledWith(true)
  })

  it('focus returns to the editor when a command disables the focused button', async () => {
    await open(wavFile())
    press('a', { ctrlKey: true })
    const cut = button('Cut')
    cut.focus()
    cut.click()
    await new Promise((resolve) => setTimeout(resolve))
    expect(cut.disabled).toBe(true)
    expect(document.activeElement).toBe(host.querySelector('.au-editor'))
    // the keys work again: Ctrl+Z brings the sound back
    press('z', { ctrlKey: true })
    expect(button('Cut').disabled).toBe(true)
    press('a', { ctrlKey: true })
    expect(button('Cut').disabled).toBe(false)
  })

  it('a Russian layout selects all, cuts and undoes by the place of the key', async () => {
    await open(wavFile())
    press('ф', { ctrlKey: true, code: 'KeyA' })
    expect(button('Cut').disabled).toBe(false)
    expect(button('Undo').disabled).toBe(true)
    press('ч', { ctrlKey: true, code: 'KeyX' })
    expect(button('Undo').disabled).toBe(false)
    press('я', { ctrlKey: true, code: 'KeyZ' })
    expect(button('Undo').disabled).toBe(true)
  })

  it('Space presses a focused button and Play/Pause keeps the focus', async () => {
    const ctx = await open(wavFile())
    press('a', { ctrlKey: true })
    const cut = button('Cut')
    cut.focus()
    const event = press(' ', {}, cut)
    expect(event.defaultPrevented).toBe(false)
    expect(ctx.onPlaying).not.toHaveBeenCalled()
    const play = button('Play')
    play.focus()
    play.click()
    flushSync()
    expect(play.isConnected).toBe(true)
    expect(play.getAttribute('aria-label')).toBe('Pause')
    expect(document.activeElement).toBe(play)
    play.click()
    flushSync()
    expect(play.getAttribute('aria-label')).toBe('Play')
    // paused: the tab keeps a paused speaker (docs/spec/shell.md, Playback control on the tab)
    expect(ctx.onPlaying).toHaveBeenLastCalledWith(false, expect.objectContaining({ paused: true }))
  })

  it('an effect shows its step before its work starts', async () => {
    const ctx = await open(wavFile())
    await openEffect('Gain')
    button('Apply').click()
    // a task later the frame has not painted yet (no animation frames here: 100 ms)
    await new Promise((resolve) => setTimeout(resolve))
    flushSync()
    // its step painted first: nothing has changed yet
    expect(host.querySelector('.au-status')?.textContent).toBe('Applying Gain…')
    expect(ctx.onDirty).not.toHaveBeenCalled()
    await vi.waitFor(() => expect(ctx.onDirty).toHaveBeenLastCalledWith(true))
    expect(host.querySelector('.au-status')).toBeNull()
  })

  it('Play mixes several tracks after showing Working…, one plain track at once', async () => {
    const ctx = await open(wavFile())
    // one track at volume 1: its own samples play at once
    button('Play').click()
    flushSync()
    expect(sources).toHaveLength(1)
    button('Stop').click()
    button('Add track').click()
    flushSync()
    button('Play').click()
    flushSync()
    expect(sources).toHaveLength(1)
    expect(host.querySelector('.au-status')?.textContent).toBe('Working…')
    await vi.waitFor(() => expect(sources).toHaveLength(2))
    expect(ctx.onPlaying).toHaveBeenLastCalledWith(true, expect.anything())
    // a Stop while mixing wins
    button('Stop').click()
    button('Remove track').click()
    flushSync()
    button('Add track').click()
    button('Play').click()
    button('Stop').click()
    await new Promise((resolve) => setTimeout(resolve, 150))
    expect(sources).toHaveLength(2)
  })

  it('a surround file plays mixed down to stereo', async () => {
    const centre = Float32Array.from({ length: RATE }, (_, i) => 0.5 * Math.sin(i / 10))
    const silent = new Float32Array(RATE)
    const channels = [silent, silent, centre, silent, silent, silent]
    await open({ ...wavFile(), bytes: writeWav(channels, RATE) })
    button('Play').click()
    await vi.waitFor(() => expect(buffers).toEqual([2]))
  })

  it('the effect dialog takes the keyboard: focus, Tab, Enter and Escape', async () => {
    const ctx = await open(wavFile())
    let dialog = await openEffect('Gain')
    const field = dialog.querySelector('input')!
    expect(document.activeElement).toBe(field)
    // the editor's keys do not act behind it
    expect(press(' ', {}, field).defaultPrevented).toBe(false)
    expect(press('a', { ctrlKey: true }, field).defaultPrevented).toBe(false)
    expect(ctx.onPlaying).not.toHaveBeenCalled()
    // Tab stays inside: from the last button to the first control, the ×, and back
    const apply = button('Apply')
    const close = host.querySelector<HTMLButtonElement>('.gladoffice-dialog-close')!
    // the × is named Close and reachable from the keyboard (docs/spec/shell.md, One dialog frame)
    expect(close.getAttribute('aria-label')).toBe('Close')
    expect(close.hasAttribute('aria-hidden')).toBe(false)
    expect(close.hasAttribute('tabindex')).toBe(false)
    apply.focus()
    expect(press('Tab', {}, apply).defaultPrevented).toBe(true)
    expect(document.activeElement).toBe(close)
    expect(press('Tab', { shiftKey: true }, close).defaultPrevented).toBe(true)
    expect(document.activeElement).toBe(apply)
    // Escape cancels and gives the focus back to Effects
    press('Escape', {}, apply)
    expect(host.querySelector('[role="dialog"]')).toBeNull()
    await new Promise((resolve) => setTimeout(resolve))
    expect(document.activeElement).toBe(button('Effects'))
    expect(ctx.onDirty).not.toHaveBeenCalled()
    // Enter in a field applies
    dialog = await openEffect('Gain')
    press('Enter', {}, dialog.querySelector('input')!)
    await vi.waitFor(() => expect(host.querySelector('[role="dialog"]')).toBeNull())
    expect(ctx.onDirty).toHaveBeenLastCalledWith(true)
  })

  it('noise reduction is two numbered steps in a dialog that leaves the waveform free', async () => {
    const ctx = await open(wavFile())
    const dialog = await openEffect('Noise reduction')
    // modeless: no backdrop, the selection can change while it is open
    expect(dialog.getAttribute('aria-modal')).toBe('false')
    expect(host.querySelector('.au-backdrop')).toBeNull()
    const text = () => dialog.textContent!.replace(/\s+/g, ' ')
    expect(text()).toContain('1. Select a stretch of noise alone, then take its profile.')
    expect(text()).toContain(
      '2. Select the part to clean, or nothing for the whole track, then apply.',
    )
    const take = button('Take the noise profile from the selection')
    expect(take.disabled).toBe(true)
    expect(button('Apply').disabled).toBe(true)
    // step 1: the noise, picked on the waveform with the dialog open
    selectFrames(0, 2000)
    expect(take.disabled).toBe(false)
    take.click()
    flushSync()
    expect(text()).toContain('Noise profile taken.')
    // step 2: another part, still with the dialog open; the editor's keys work
    selectFrames(4000, 8000)
    expect(host.querySelector('[role="dialog"]')).toBe(dialog)
    press('Escape')
    expect(host.querySelector('[role="dialog"]')).toBe(dialog)
    selectFrames(4000, 8000)
    expect(button('Apply').disabled).toBe(false)
    button('Apply').click()
    await vi.waitFor(() => expect(host.querySelector('[role="dialog"]')).toBeNull())
    expect(ctx.onDirty).toHaveBeenLastCalledWith(true)
  })

  it('Crossfade blends the parts at the cursor in one undo step', async () => {
    await open(wavFile())
    const length = () => host.querySelector('[aria-label="Playback"]')!.textContent
    const dialog = await openEffect('Crossfade')
    expect(dialog.getAttribute('aria-modal')).toBe('false')
    expect(dialog.textContent).toContain('Place the cursor where two parts meet')
    // the cursor at the very start: nothing before it to blend
    expect(button('Apply').disabled).toBe(true)
    selectFrames(RATE, RATE)
    expect(button('Apply').disabled).toBe(false)
    button('Apply').click()
    await vi.waitFor(() => expect(host.querySelector('[role="dialog"]')).toBeNull())
    flushSync()
    expect(length()).toContain('Length 0:01.500')
    press('z', { ctrlKey: true })
    flushSync()
    expect(length()).toContain('Length 0:02.000')
    expect(button('Undo').disabled).toBe(true)
  })

  it('a single track fills the height; a click on the ruler seeks; Zoom to fit shows it all', async () => {
    const css = (await import('../src/Track.svelte?raw')).default
    await open(wavFile())
    expect(host.querySelector('.au-track')!.classList.contains('au-fill')).toBe(true)
    expect(css.slice(css.indexOf('.au-fill {'))).toMatch(/^\.au-fill \{\s*flex: 1/)
    button('Add track').click()
    flushSync()
    expect(host.querySelectorAll('.au-fill')).toHaveLength(0)
    // a click on the ruler places the cursor there
    selectFrames(100, 100)
    const ruler = host.querySelector<HTMLCanvasElement>('[aria-label="Time ruler"]')!
    const down = new MouseEvent('pointerdown', { bubbles: true, button: 0 }) as PointerEvent
    Object.defineProperty(down, 'offsetX', { value: RATE / 2 })
    ruler.dispatchEvent(down)
    flushSync()
    expect(host.querySelector('.au-time')!.textContent).toBe('0:00.500')
    // Zoom to fit: the whole sound in the width (here no width: one pixel)
    const spanWidth = () => host.querySelector<HTMLElement>('.au-hscroll div')!.style.width
    expect(spanWidth()).not.toBe('1px')
    button('Zoom to fit').click()
    flushSync()
    expect(spanWidth()).toBe('1px')
  })

  it('the Effects menu takes the keyboard: arrows, Home, End and Escape', async () => {
    await open(wavFile())
    const effects = button('Effects')
    effects.focus()
    effects.click()
    flushSync()
    const focused = () => document.activeElement?.textContent?.trim()
    expect(focused()).toBe('Gain')
    const menu = host.querySelector<HTMLElement>('[role="menu"]')!
    // the last effect, whichever it is (the list grows)
    const last = [...menu.querySelectorAll('[role="menuitem"]')].at(-1)!.textContent!.trim()
    expect(last).not.toBe('Gain')
    press('ArrowDown', {}, menu)
    expect(focused()).toBe('Normalize')
    press('ArrowUp', {}, menu)
    press('ArrowUp', {}, menu)
    expect(focused()).toBe(last)
    press('Home', {}, menu)
    expect(focused()).toBe('Gain')
    press('End', {}, menu)
    expect(focused()).toBe(last)
    press('Escape', {}, menu)
    expect(host.querySelector('[role="menu"]')).toBeNull()
    expect(document.activeElement).toBe(effects)
  })

  it('an item pressed with the focus moving to nothing or to the editor around it still runs', async () => {
    await open(wavFile())
    const effects = button('Effects')
    // focus moving to another control outside closes the menu
    effects.click()
    flushSync()
    button('Gain').dispatchEvent(
      new FocusEvent('focusout', { bubbles: true, relatedTarget: button('Play') }),
    )
    flushSync()
    expect(host.querySelector('[role="menu"]')).toBeNull()
    effects.click()
    flushSync()
    const gain = button('Gain')
    // Safari's press on a menu item: before the click the focus leaves for the nearest
    // ancestor that takes it (the editor), or for nothing
    for (const relatedTarget of [null, host.querySelector('.au-editor')]) {
      gain.dispatchEvent(new FocusEvent('focusout', { bubbles: true, relatedTarget }))
      flushSync()
      expect(gain.isConnected).toBe(true)
    }
    gain.click()
    await vi.waitFor(() => expect(host.querySelector('[role="dialog"]')).not.toBeNull())
  })

  it('effect values out of range are clamped and an empty one takes its default', async () => {
    const ctx = await open(wavFile())
    // a stale message goes when a dialog opens
    button('Record').click()
    await vi.waitFor(() => expect(host.querySelector('[role="alert"]')).not.toBeNull())
    const dialog = await openEffect('Gain')
    expect(host.querySelector('[role="alert"]')).toBeNull()
    // every dialog says what it applies to
    expect(dialog.textContent).toContain('Applies to the selection')
    const field = dialog.querySelector('input')!
    field.value = '999'
    field.dispatchEvent(new Event('input', { bubbles: true }))
    flushSync()
    button('Apply').click()
    await vi.waitFor(() => expect(host.querySelector('[role="dialog"]')).toBeNull())
    expect(ctx.onDirty).toHaveBeenLastCalledWith(true)
    expect(host.querySelector('[role="alert"]')).toBeNull()
    const again = await openEffect('Normalize')
    const peak = again.querySelector('input')!
    peak.value = ''
    peak.dispatchEvent(new Event('input', { bubbles: true }))
    flushSync()
    button('Apply').click()
    await vi.waitFor(() => expect(host.querySelector('[role="dialog"]')).toBeNull())
    expect(host.querySelector('[role="alert"]')).toBeNull()
    expect(handle!.undo!()).toBe(true)
  })

  it('pressed buttons keep their accent on hover', async () => {
    const css = (await import('../src/AudioEditor.svelte?raw')).default
    // the plain hover never paints a pressed button grey under its light text; a dialog's
    // primary is the shared frame's (dialog-frame.css), whose hover is the kind colour's
    expect(css).toMatch(
      /:global\(\.au-button:hover:not\(:disabled\):not\(\[aria-pressed='true'\]\)\)/,
    )
    expect(css).toMatch(
      /:global\(\.au-button\[aria-pressed='true'\]:hover:not\(:disabled\)\) \{\s*border-color: var\(--accent-dark\);\s*background: var\(--accent-dark\);/,
    )
  })

  it('a click on the waveform while playing plays from there', async () => {
    await open(wavFile())
    button('Play').click()
    flushSync()
    selectFrames(RATE / 2, RATE / 2)
    const source = sources.at(-1)!
    expect((source.started as number[])[1]).toBeCloseTo(0.5, 6)
    expect(button('Pause')).toBeTruthy()
    // a track's setting goes on from where it plays, not from the cursor
    const before = sources.length
    button('Mute').click()
    flushSync()
    await vi.waitFor(() => expect(sources.length).toBe(before + 1))
    expect(sources.length).toBe(before + 1)
  })

  it('an empty track says how sound comes in', async () => {
    const hint = 'Open a sound file, import one into a track, or record.'
    await open()
    expect(host.querySelector('.au-track')!.textContent).toContain(hint)
    handle!.dispose()
    document.body.replaceChildren()
    await open(wavFile())
    expect(host.textContent).not.toContain(hint)
  })

  it('an empty track draws no zero line under its hint', () => {
    const empty: Track = { id: 't', name: 'T', volume: 1, mute: false, solo: false, clips: [] }
    expect(waveBars(empty, 0, 100, 50, 96)).toHaveLength(0)
    // a clip of silence in the middle: its columns and the empty ones beside it keep the line
    const silent = new Float32Array(1000)
    const track: Track = {
      ...empty,
      clips: [{ source: [silent, silent], offset: 0, length: 1000, at: 2000 }],
    }
    const bars = waveBars(track, 0, 100, 50, 96)
    expect(bars).toHaveLength(100)
    for (const x of [0, 25, 49]) {
      expect(bars[2 * x]).toBe(48)
      expect(bars[2 * x + 1]).toBe(1)
    }
  })

  it("the transport row sits above the tracks with position / length and the selection's range", async () => {
    await open(wavFile())
    const transport = host.querySelector<HTMLElement>('[aria-label="Playback"]')!
    // its own row under the toolbar row and above the tracks, never in the More menu
    expect(transport.parentElement).toBe(host.querySelector('.au-editor'))
    expect(transport.previousElementSibling!.classList).toContain('au-file-row')
    expect(transport.nextElementSibling!.classList).toContain('au-main')
    expect(host.querySelector('.au-file-row [aria-label="Playback"]')).toBeNull()
    // the buttons take the shared toolbar look, as Music's transport does
    for (const name of ['Play', 'Stop', 'Loop the selection']) {
      expect(button(name).classList).toContain('gladoffice-tool-button')
    }
    // the time reads "position / length", left to right in every language (as Music's clock);
    // the full words are the tooltip and the name, in the dictionary's translated wording
    const visible = (el: Element) =>
      [...el.querySelectorAll('[aria-hidden="true"], .au-time')]
        .map((part) => part.textContent)
        .join(' ')
        .replace(/\s+/g, ' ')
    const clock = transport.querySelector('.au-clock')!
    expect(clock.getAttribute('dir')).toBe('ltr')
    expect(visible(clock)).toBe('0:00.000 / 0:02.000')
    const time = transport.querySelector('.au-time')!
    expect(time.getAttribute('aria-label')).toBe('Position')
    expect(time.getAttribute('title')).toBe('Position')
    const length = transport.querySelector('.au-length')!
    expect(length.getAttribute('title')).toBe('Length 0:02.000')
    expect(length.querySelector('.visually-hidden')!.textContent).toBe('Length 0:02.000')
    // nothing on the right without a selection
    expect(transport.querySelector('.au-selection')).toBeNull()
    selectFrames(1000, 3000)
    const selection = transport.querySelector('.au-selection')!
    // the visible, translated summary is also what a screen reader reads
    expect(selection.querySelector('[aria-hidden]')).toBeNull()
    expect(selection.textContent).toBe('Selection 0:00.125 – 0:00.375 (0.250 s)')
    expect(selection.getAttribute('title')).toBe(
      'Selection start 0:00.125, end 0:00.375, length 0.250 s',
    )
    press('Escape')
    expect(transport.querySelector('.au-selection')).toBeNull()
    // the length is the end less the start as they show, rounded to the millisecond:
    // 36 frames at 8 kHz end at 0:00.005 (4.5 ms), so the length reads 0.005 s
    selectFrames(0, 36)
    expect(transport.querySelector('.au-selection')!.textContent).toBe(
      'Selection 0:00.000 – 0:00.005 (0.005 s)',
    )
  })

  it('the selection length takes the UI language number format', () => {
    expect(seconds(0, 36 / RATE, 'en')).toBe('0.005')
    expect(seconds(0.125, 0.375, 'de')).toBe('0,250')
    expect(seconds(0, 1234.5, 'en')).toBe('1,234.500')
  })

  it('the transport row stays one line: the selection cuts short, the buttons and time never', async () => {
    const editor = (await import('../src/AudioEditor.svelte?raw')).default
    const rule = (selector: string) =>
      editor
        .slice(editor.indexOf(selector))
        .slice(0, editor.slice(editor.indexOf(selector)).indexOf('}'))
    expect(rule('.au-transport {')).toContain('flex-wrap: nowrap')
    expect(rule('.au-clock {')).toContain('flex: none')
    expect(rule('.au-selection {')).toMatch(/min-width: 0[\s\S]*text-overflow: ellipsis/)
    expect(rule('.au-selection {')).toContain('margin-inline-start: auto')
    // too narrow for both times: the length goes first, the position stays
    expect(rule('.au-transport {')).toContain('container-type: inline-size')
    const narrow = editor.slice(editor.indexOf('@container (max-width:'))
    expect(narrow.slice(0, narrow.indexOf('}'))).toMatch(/\.au-length \{\s*display: none/)
    // the buttons keep 44 px on touch
    const touch = editor.slice(editor.indexOf('@media (pointer: coarse)'))
    expect(touch).toMatch(/\.au-transport \.gladoffice-tool-button \{\s*width: 44px/)
  })

  it('with a selection Play stops at its end', async () => {
    await open(wavFile())
    selectFrames(1000, 3000)
    button('Play').click()
    flushSync()
    let source = sources.at(-1)!
    expect(source.loop).toBe(false)
    const [, offset, duration] = source.started as number[]
    expect(offset).toBeCloseTo(1000 / RATE, 6)
    expect(duration).toBeCloseTo(2000 / RATE, 6)
    button('Stop').click()
    flushSync()
    // with Loop it goes round the selection, with no end
    button('Loop the selection').click()
    button('Play').click()
    flushSync()
    source = sources.at(-1)!
    expect(source.loop).toBe(true)
    expect((source.started as number[])[2]).toBeUndefined()
    button('Stop').click()
    button('Loop the selection').click()
    flushSync()
    // with only the cursor it plays to the end
    selectFrames(1000, 1000)
    button('Play').click()
    flushSync()
    expect((sources.at(-1)!.started as number[])[2]).toBeUndefined()
  })

  it('Loop turned on or off while playing takes effect at once', async () => {
    await open(wavFile())
    selectFrames(RATE / 2, RATE)
    button('Play').click()
    flushSync()
    expect(sources.at(-1)!.loop).toBe(false)
    button('Loop the selection').click()
    flushSync()
    expect(sources.at(-1)!.loop).toBe(true)
    button('Loop the selection').click()
    flushSync()
    expect(sources.at(-1)!.loop).toBe(false)
    expect(button('Pause')).toBeTruthy()
  })

  it('Split is enabled only inside the sound and marks where the clips meet', async () => {
    await open(wavFile())
    expect(button('Split').disabled).toBe(true)
    selectFrames(RATE / 2, RATE / 2)
    expect(button('Split').disabled).toBe(false)
    press('End')
    expect(button('Split').disabled).toBe(true)
    const edges = (clips: { at: number }[]) =>
      clipEdges({ clips } as unknown as Track, 100, 2, 1000)
    // the first clip's start and those outside the view are not drawn
    expect(edges([{ at: 100 }, { at: 600 }, { at: 3000 }])).toEqual([250])
  })

  it('time and ruler labels pad the seconds and count hours', () => {
    expect(clock(0)).toBe('0:00.000')
    expect(clock(61.5)).toBe('1:01.500')
    expect(clock(59.9999)).toBe('1:00.000')
    expect(clock(3600)).toBe('1:00:00.000')
    expect(clock(5400.25)).toBe('1:30:00.250')
    expect(rulerLabel(0.5)).toBe('0:00.5')
    expect(rulerLabel(2)).toBe('0:02')
    expect(rulerLabel(90.05)).toBe('1:30.05')
    expect(rulerLabel(3600)).toBe('1:00:00')
    expect(rulerLabel(3661.5)).toBe('1:01:01.5')
  })

  it('zooming out stops where the whole sound fits', () => {
    // 10 s at 8 kHz in 800 px: 100 frames a pixel; an empty document shows ten seconds
    expect(fitZoom(80_000, 8000, 800)).toBe(100)
    expect(fitZoom(0, 8000, 800)).toBe(100)
    expect(fitZoom(100, 8000, 800)).toBe(1)
    expect(fitZoom(80_000, 8000, 0)).toBe(80_000)
  })

  it('arrows move the cursor and Shift with arrows, Home and End extends the selection', async () => {
    await open(wavFile())
    const time = () => host.querySelector('.au-time')!.textContent
    const cut = () => button('Cut')
    // one frame a pixel: an arrow moves ten frames
    selectFrames(800, 800)
    expect(time()).toBe('0:00.100')
    press('ArrowRight')
    expect(time()).toBe('0:00.101')
    press('ArrowLeft')
    expect(time()).toBe('0:00.100')
    expect(cut().disabled).toBe(true)
    press('ArrowLeft', { shiftKey: true })
    expect(time()).toBe('0:00.099')
    expect(cut().disabled).toBe(false)
    // the moving end comes back over the fixed one
    press('ArrowRight', { shiftKey: true })
    press('ArrowRight', { shiftKey: true })
    expect(time()).toBe('0:00.100')
    expect(cut().disabled).toBe(false)
    press('Home', { shiftKey: true })
    expect(time()).toBe('0:00.000')
    expect(cut().disabled).toBe(false)
    // Escape leaves the cursor at the start
    press('Escape')
    expect(cut().disabled).toBe(true)
    expect(time()).toBe('0:00.000')
    press('ArrowLeft')
    expect(time()).toBe('0:00.000')
    press('End', { shiftKey: true })
    expect(cut().disabled).toBe(false)
  })

  it('after undo the cursor stays within the sound', async () => {
    await open(wavFile())
    const time = () => host.querySelector('.au-time')!.textContent
    press('a', { ctrlKey: true })
    press('c', { ctrlKey: true })
    press('End')
    press('v', { ctrlKey: true })
    press('End')
    expect(time()).toBe('0:04.000')
    press('z', { ctrlKey: true })
    expect(time()).toBe('0:02.000')
  })

  it('controls are at least 28 px, 44 px on touch, and a phone gives the waveform the width', async () => {
    const editor = (await import('../src/AudioEditor.svelte?raw')).default
    const track = (await import('../src/Track.svelte?raw')).default
    const ducking = (await import('../src/DuckingFields.svelte?raw')).default
    const dialog = (await import('../src/EffectDialog.svelte?raw')).default
    const rule = (css: string, selector: string) =>
      css.slice(css.indexOf(selector)).slice(0, css.slice(css.indexOf(selector)).indexOf('}'))
    expect(rule(editor, ':global(.au-button) {')).toContain('min-height: 28px')
    expect(rule(editor, ':global(.au-icon) {')).toMatch(/flex: none/)
    // the dialogs' fields are the shared form controls, 28 px (shell.md, UI consistency)
    expect(dialog).toContain('gladoffice-form')
    expect(rule(dialog, '.au-field :global(input) {')).not.toContain('min-height')
    expect(rule(ducking, '.au-ducking :global(input) {')).toContain('min-height: 24px')
    const touch = editor.slice(editor.indexOf('@media (pointer: coarse)'))
    expect(touch).toMatch(/min-height: 44px/)
    expect(touch).toMatch(/min-width: 44px/)
    const narrow = track.slice(track.indexOf('@media (max-width: 600px)'))
    expect(narrow).toMatch(/flex-direction: column/)
    expect(editor.slice(editor.indexOf('@media (max-width: 600px)'))).toMatch(/\.au-corner/)
  })

  it('Save stays enabled after undoing every edit until the file is saved, as the tab says', async () => {
    await open(wavFile())
    const save = () => host.querySelector<HTMLButtonElement>('.gladoffice-quick-access button')!
    expect(save().disabled).toBe(true)
    doubleByPaste()
    expect(save().disabled).toBe(false)
    press('z', { ctrlKey: true })
    expect(save().disabled).toBe(false)
    const file = await handle!.save()
    handle!.saved!(file)
    flushSync()
    expect(save().disabled).toBe(true)
  })

  it('an edit made while a save writes is in the next save, after that save completes', async () => {
    // every change of the project is a revision the shell hears (docs/spec/shell.md, Save state)
    await open(wavFile())
    doubleByPaste()
    const writing = await handle!.save()
    doubleByPaste()
    handle!.saved!(writing, writing.rev)
    const next = await handle!.save()
    expect([writing.rev, next.rev]).toEqual([1, 2])
    expect(next.bytes.length).toBeGreaterThan(writing.bytes.length)
  })

  it('an edit made while a save writes keeps the tab unsaved', async () => {
    const ctx = await open(wavFile())
    const onEdit = vi.fn()
    ctx.onEdit = onEdit
    const { capture, next } = await editDuringSave({
      save: () => handle!.save(),
      edit: doubleByPaste,
      reported: () => onEdit.mock.lastCall?.[0] ?? 0,
      saved: (file) => handle!.saved!(file, file.rev),
    })
    // the keys wait while the encoder mixes, as the buttons do, so the edit made then is none
    expect([capture.rev, next.rev]).toEqual([1, 2])
    expect(next.bytes.length).toBeGreaterThan(capture.bytes.length)
  })

  it('a capture answers with the revision of the state it mixed: an undo before the mix is in it', async () => {
    const ctx = await open(wavFile())
    const single = (await handle!.save()).bytes.length
    doubleByPaste()
    const capturing = handle!.save()
    press('z', { ctrlKey: true })
    // the encoder starts after a paint, so the undo may land before it reads the state
    const capture = await capturing
    expect(capture.bytes.length > single * 1.5).toBe(capture.rev === 1)
    expect([1, 2]).toContain(capture.rev)
    expect(ctx.onDirty).toHaveBeenLastCalledWith(true)
  })

  it('the editor, the transport and the canvases have roles and names; the scrollbar is no tab stop', async () => {
    await open(wavFile())
    const root = host.querySelector('.au-editor')!
    expect(root.getAttribute('aria-label')).toBe('voice.wav')
    const transport = host.querySelector('.au-transport')!
    expect(transport.getAttribute('role')).toBe('toolbar')
    expect(transport.getAttribute('aria-label')).toBe('Playback')
    for (const canvas of host.querySelectorAll('canvas')) {
      expect(canvas.getAttribute('role')).toBe('img')
      expect(canvas.getAttribute('aria-label')).toBeTruthy()
    }
    expect(host.querySelector('.au-hscroll')!.getAttribute('tabindex')).toBe('-1')
  })

  it('a blocked microphone says how to allow it, and the message goes with the next command', async () => {
    const getUserMedia = vi.fn(async () => {
      throw new DOMException('denied', 'NotAllowedError')
    })
    vi.stubGlobal('navigator', { ...navigator, mediaDevices: { getUserMedia } })
    await open(wavFile())
    button('Record').click()
    await vi.waitFor(() =>
      expect(host.querySelector('[role="alert"]')?.textContent).toBe(
        'The browser blocked the microphone. Allow it for this site in the address bar, then press Record again.',
      ),
    )
    button('Zoom in').click()
    flushSync()
    expect(host.querySelector('[role="alert"]')).toBeNull()
    // no microphone at all
    getUserMedia.mockImplementation(async () => {
      throw new DOMException('none', 'NotFoundError')
    })
    button('Record').click()
    await vi.waitFor(() =>
      expect(host.querySelector('[role="alert"]')?.textContent).toBe(
        'The microphone is not available.',
      ),
    )
  })

  it('a file this browser cannot save opens with a note that it saves as WAV', async () => {
    stubDecoder([new Float32Array(RATE).fill(0.25)])
    // no AAC encoder and no WebAssembly for the bundled one: M4A cannot be saved
    vi.stubGlobal('WebAssembly', undefined)
    const ctx = await open({
      id: 'm1',
      name: 'speech.m4a',
      bytes: Uint8Array.of(0, 0, 0, 0),
      mimeType: 'audio/mp4',
      lastModified: 1,
    })
    expect(ctx.onTitle).toHaveBeenCalledWith('speech.wav')
    const note = host.querySelector('.au-status[role="status"]')
    expect(note?.textContent).toBe(
      'This browser cannot save M4A files; the sound will be saved as speech.wav.',
    )
    expect(host.querySelector('[role="alert"]')).toBeNull()
    button('Zoom in').click()
    flushSync()
    expect(host.querySelector('.au-status[role="status"]')).toBeNull()
  })

  it('an empty or damaged file says so, a codec the browser lacks says the browser cannot decode it', async () => {
    const file = (bytes: Uint8Array) => ({ ...wavFile(), bytes })
    const opening = (bytes: Uint8Array) =>
      mountEditor(document.body.appendChild(document.createElement('div')), context(file(bytes)))
    await expect(opening(new Uint8Array())).rejects.toThrow('voice.wav is empty or damaged.')
    await expect(opening(ascii('just some text, renamed'))).rejects.toThrow(
      'voice.wav is empty or damaged.',
    )
    // an ADPCM WAV: whole, in an encoding neither our reader nor this browser decodes
    const adpcm = writeWav([new Float32Array(8)], RATE)
    new DataView(adpcm.buffer).setUint16(20, 2, true)
    await expect(opening(adpcm)).rejects.toThrow('This browser cannot decode voice.wav.')
  })
})

/** a stand-in Worker: keeps what it is sent; the test answers for it, or never does */
class FakeWorker {
  static made: FakeWorker[] = []
  onmessage: ((event: MessageEvent) => void) | null = null
  onerror: ((event: ErrorEvent) => void) | null = null
  onmessageerror: (() => void) | null = null
  posted: unknown[] = []
  terminated = false
  constructor() {
    FakeWorker.made.push(this)
  }
  postMessage(message: unknown) {
    this.posted.push(message)
  }
  terminate() {
    this.terminated = true
  }
  answer(data: unknown) {
    this.onmessage?.({ data } as MessageEvent)
  }
}

/** the browser's decoder: answers only when the test resolves it */
function stubSlowDecoder(channels: Float32Array[], sampleRate = RATE) {
  let resolve!: () => void
  const answered = new Promise<void>((done) => (resolve = done))
  vi.stubGlobal(
    'OfflineAudioContext',
    class {
      decodeAudioData = async () => {
        await answered
        return {
          numberOfChannels: channels.length,
          sampleRate,
          getChannelData: (c: number) => channels[c]!,
        }
      }
    },
  )
  return resolve
}

/** the file the next file picker gives */
function pickNext(file: File) {
  vi.spyOn(HTMLInputElement.prototype, 'click').mockImplementationOnce(function (
    this: HTMLInputElement,
  ) {
    Object.defineProperty(this, 'files', { value: [file] })
    this.onchange?.(new Event('change'))
  })
}

const status = () => host.querySelector('.au-live .au-status')?.textContent?.replace(/\s+/g, ' ')
const mp3 = () => new File([ascii('ID3 not really an mp3')], 'take.mp3', { type: 'audio/mpeg' })

describe('audio long actions', () => {
  beforeEach(() => {
    FakeWorker.made.length = 0
  })

  it('an effect shows Applying with the share done and its result is one undo step', async () => {
    vi.stubGlobal('Worker', FakeWorker)
    const ctx = await open(wavFile())
    await openEffect('Tempo')
    button('Apply').click()
    await vi.waitFor(() => expect(FakeWorker.made[0]?.posted).toHaveLength(1))
    flushSync()
    expect(status()).toBe('Applying Tempo…')
    // the whole track, as a copy, with the effect's op
    const sent = FakeWorker.made[0]!.posted[0] as { part: Float32Array[]; op: { op: string } }
    expect(sent.op.op).toBe('tempo')
    expect(sent.part.map((c) => c.length)).toEqual([2 * RATE, 2 * RATE])
    FakeWorker.made[0]!.answer({ progress: 0.4 })
    flushSync()
    expect(status()).toBe('Applying Tempo… 40%')
    // the dialog in front says the same on its Apply button
    expect(
      host
        .querySelector('[role="dialog"] .gladoffice-dialog-primary')
        ?.textContent?.replace(/\s+/g, ' '),
    ).toBe('Applying Tempo… 40%')
    expect(ctx.onDirty).not.toHaveBeenCalled()
    const half = new Float32Array(RATE).fill(0.1)
    FakeWorker.made[0]!.answer({ channels: [half, half.slice()] })
    await vi.waitFor(() => expect(ctx.onDirty).toHaveBeenLastCalledWith(true))
    flushSync()
    expect(FakeWorker.made[0]!.terminated).toBe(true)
    expect(host.querySelector('.au-live .au-status')).toBeNull()
    expect(host.querySelector('[role="dialog"]')).toBeNull()
    // one undo step: undo once and nothing is left to undo
    expect(button('Undo').disabled).toBe(false)
    press('z', { ctrlKey: true })
    flushSync()
    expect(button('Undo').disabled).toBe(true)
    expect(button('Redo').disabled).toBe(false)
  })

  it('Cancel during an effect terminates its Worker and leaves the sound and the history unchanged', async () => {
    vi.stubGlobal('Worker', FakeWorker)
    const ctx = await open(wavFile())
    // a profile first: a stretch of the sound
    press('a', { ctrlKey: true })
    const dialog = await openEffect('Noise reduction')
    button('Take the noise profile from the selection').click()
    flushSync()
    button('Apply').click()
    await vi.waitFor(() => expect(FakeWorker.made).toHaveLength(1))
    flushSync()
    expect(status()).toBe('Applying Noise reduction…')
    const cancel = [...dialog.querySelectorAll<HTMLButtonElement>('button')].find(
      (b) => b.textContent?.trim() === 'Cancel',
    )!
    cancel.click()
    await vi.waitFor(() => expect(host.querySelector('.au-live .au-status')).toBeNull())
    expect(FakeWorker.made[0]!.terminated).toBe(true)
    // a late answer changes nothing
    FakeWorker.made[0]!.answer({ channels: [new Float32Array(4), new Float32Array(4)] })
    await new Promise((resolve) => setTimeout(resolve, 150))
    flushSync()
    expect(host.querySelector('[role="dialog"]')).toBeNull()
    expect(ctx.onDirty).not.toHaveBeenCalled()
    expect(button('Undo').disabled).toBe(true)
    expect(host.querySelector('[role="alert"]')).toBeNull()
  })

  it('Import shows Decoding… with Cancel, and Cancel adds no track', async () => {
    const resolve = stubSlowDecoder([new Float32Array(RATE).fill(0.25)])
    const ctx = await open(wavFile())
    pickNext(mp3())
    button('Import audio').click()
    await vi.waitFor(() => {
      flushSync()
      expect(status()).toBe('Decoding…')
    })
    const tracks = host.querySelectorAll('canvas.au-wave').length
    button('Cancel').click()
    flushSync()
    await vi.waitFor(() => expect(host.querySelector('.au-live .au-status')).toBeNull())
    expect(button('Cancel')).toBeUndefined()
    resolve()
    await new Promise((done) => setTimeout(done, 150))
    flushSync()
    expect(host.querySelectorAll('canvas.au-wave')).toHaveLength(tracks)
    expect(ctx.onDirty).not.toHaveBeenCalled()
    expect(host.querySelector('[role="alert"]')).toBeNull()
  })

  it('Join cancelled while decoding joins nothing and leaves the history unchanged', async () => {
    const resolve = stubSlowDecoder([new Float32Array(RATE).fill(0.25)])
    const ctx = await open(wavFile())
    pickNext(mp3())
    editRow('Join').click()
    await vi.waitFor(() => {
      flushSync()
      expect(status()).toBe('Decoding…')
    })
    // the edits wait while it decodes
    expect(editRow('Join').disabled).toBe(true)
    host.querySelector<HTMLButtonElement>('[data-au-edit]')!.click()
    flushSync()
    button('Cancel').click()
    resolve()
    await new Promise((done) => setTimeout(done, 150))
    flushSync()
    expect(host.querySelector('.au-live .au-status')).toBeNull()
    expect(ctx.onDirty).not.toHaveBeenCalled()
    expect(button('Undo').disabled).toBe(true)
    expect(editRow('Join').disabled).toBe(false)
  })

  it('opening a file the browser decodes shows Decoding… with Cancel in front of the loading screen', async () => {
    const resolve = stubSlowDecoder([new Float32Array(RATE).fill(0.25)])
    host = document.body.appendChild(document.createElement('div'))
    const ctx = context({
      id: 'm1',
      name: 'take.mp3',
      bytes: ascii('ID3 not really an mp3'),
      mimeType: 'audio/mpeg',
      lastModified: 1,
    })
    const mounting = mountEditor(host, ctx)
    await vi.waitFor(() => {
      flushSync()
      expect(host.querySelector('[role="status"]')?.textContent).toBe('Decoding…')
    })
    expect(ctx.onOpeningProgress).toHaveBeenLastCalledWith(true)
    expect(button('Cancel')).toBeDefined()
    resolve()
    handle = await mounting
    flushSync()
    expect(ctx.onOpeningProgress).toHaveBeenLastCalledWith(false)
    expect(button('Cancel')).toBeUndefined()
    expect(host.querySelector('.au-editor')).not.toBeNull()
    expect(ctx.onTitle).toHaveBeenCalledWith('take.mp3')
  })

  it('Cancel while opening rejects as a cancellation that says the opening was cancelled', async () => {
    const resolve = stubSlowDecoder([new Float32Array(RATE).fill(0.25)])
    host = document.body.appendChild(document.createElement('div'))
    const ctx = context({
      id: 'm1',
      name: 'take.mp3',
      bytes: ascii('ID3 not really an mp3'),
      mimeType: 'audio/mpeg',
      lastModified: 1,
    })
    const mounting = mountEditor(host, ctx)
    await vi.waitFor(() => {
      flushSync()
      expect(button('Cancel')).toBeDefined()
    })
    button('Cancel').click()
    const error = await mounting.catch((e: unknown) => e)
    expect(error).toMatchObject({ name: 'AbortError', message: 'Opening take.mp3 was cancelled.' })
    resolve()
    flushSync()
    expect(ctx.onOpeningProgress).toHaveBeenLastCalledWith(false)
    expect(host.childElementCount).toBe(0)
    expect(ctx.onTitle).not.toHaveBeenCalled()
  })
})

/** the Sound effects popover, once its lazy part has arrived */
async function openSounds(name = 'Sound effects') {
  button(name).click()
  return vi.waitFor(() => {
    flushSync()
    const pop = host.querySelector<HTMLElement>(`[role="dialog"][aria-label="${name}"]`)
    expect(pop?.querySelectorAll('[data-sfx]')).toHaveLength(SFX.length)
    return pop!
    // the first open compiles the lazy part and the artboard dictionary
  }, 20_000)
}

describe('audio sound effects', () => {
  it('Sound effects lists the built-in sounds with their lengths; Import audio still opens the file chooser', async () => {
    stubDecoder([new Float32Array(RATE).fill(0.25)])
    const ctx = await open(wavFile())
    const pop = await openSounds()
    const arrow = pop.querySelector<HTMLElement>('[data-sfx="arrow"]')!
    expect(arrow.textContent).toContain('Arrow')
    expect(arrow.querySelector('[data-sfx-name]')!.getAttribute('title')).toBe('Arrow')
    expect(arrow.textContent).toContain('0.6')
    expect(arrow.querySelector('button[aria-label="Play Arrow"]')).not.toBeNull()
    // sorted by name in the UI language
    const names = [...pop.querySelectorAll('[data-sfx-name]')].map((n) => n.textContent ?? '')
    expect(names).toEqual([...names].sort((a, b) => a.localeCompare(b, 'en')))
    // Escape closes it, the focus back on Sound effects
    press('Escape', {}, pop)
    expect(host.querySelector('[role="dialog"]')).toBeNull()
    expect(document.activeElement).toBe(button('Sound effects'))
    // Import audio is the file import in one click, as before: a new track
    const tracks = host.querySelectorAll('canvas.au-wave').length
    pickNext(new File([new Uint8Array(writeWav([new Float32Array(RATE)], RATE))], 'more.wav'))
    button('Import audio').click()
    await vi.waitFor(() => expect(ctx.onDirty).toHaveBeenLastCalledWith(true))
    flushSync()
    expect(host.querySelectorAll('canvas.au-wave')).toHaveLength(tracks + 1)
    expect(host.querySelector('[role="dialog"]')).toBeNull()
  })

  it('a sound effect goes in at the cursor as one undo step and is selected', async () => {
    const { renderSfx } = await import('@gladoffice/music-core/sfx')
    const click = renderSfx('click', RATE).length
    const ctx = await open(wavFile())
    const length = () => host.querySelector('[aria-label="Playback"]')!.textContent
    selectFrames(RATE, RATE)
    const pop = await openSounds()
    pop.querySelector<HTMLButtonElement>('[data-sfx="click"] [data-sfx-insert]')!.click()
    await vi.waitFor(() => expect(ctx.onDirty).toHaveBeenLastCalledWith(true))
    flushSync()
    expect(host.querySelector('[role="dialog"]')).toBeNull()
    expect(length()).toContain(`Length ${clock(2 + click / RATE)}`)
    // the clip is selected: from the cursor to its end
    expect(length()).toContain(clock(1))
    expect(length()).toContain(clock(1 + click / RATE))
    // one undo step takes it out
    press('z', { ctrlKey: true })
    flushSync()
    expect(length()).toContain('Length 0:02.000')
    expect(button('Undo').disabled).toBe(true)
  })

  it('the sound names come from the artboard dictionary in the UI language', async () => {
    const ctx = context(wavFile())
    ctx.lang = 'de'
    host = document.body.appendChild(document.createElement('div'))
    handle = await mountEditor(host, ctx)
    flushSync()
    await vi.waitFor(() => {
      flushSync()
      expect(button('Soundeffekte')).toBeDefined()
    })
    button('Soundeffekte').click()
    // the artboard dictionary's German for `Applause|sound`, not a copy in Audio's own
    await vi.waitFor(() => {
      flushSync()
      const name = host.querySelector('[data-sfx="applause"] [data-sfx-name]')?.textContent
      expect(name).toBe('Applaus')
    }, 20_000)
  })

  it('a preview plays the sound without moving the playhead', async () => {
    await open(wavFile())
    selectFrames(RATE, RATE)
    const time = () => host.querySelector('.au-time')!.textContent
    const before = time()
    const pop = await openSounds()
    const played = sources.length
    pop
      .querySelector<HTMLButtonElement>('[data-sfx="chime"] button[aria-label="Play Chime"]')!
      .click()
    await vi.waitFor(() => expect(sources.length).toBe(played + 1))
    flushSync()
    // mono, on its own player: the transport is not playing
    expect(buffers.at(-1)).toBe(1)
    expect(button('Play')).toBeDefined()
    expect(time()).toBe(before)
    expect(host.querySelector('[role="dialog"]')).not.toBeNull()
  })
})
