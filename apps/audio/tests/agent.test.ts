// SPDX-License-Identifier: Apache-2.0
// The Audio editor's agent surface (docs/spec/audio.md, AI).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushSync } from 'svelte'
import type { EditorContext, EditorHandle, OfficeFile } from '@gladoffice/platform'
import { readWav, writeWav } from '@gladoffice/audio-core'
import { withTags } from '@gladoffice/audio-core/tags'
import { readSoundTags } from '@gladoffice/audio-core/tags-file'
import { encodeFlacFile } from '@gladoffice/audio-core/flac'
import { mountEditor } from '../src/index'
import { SAVE_THROUGH_WORKSPACE } from '@gladoffice/platform/agent-surface'

// counts the surfaces made, so a test sees when the module is first used
const made = vi.hoisted(() => ({ count: 0 }))
vi.mock('../src/agent/surface', async (original) => {
  const real = await original<typeof import('../src/agent/surface')>()
  return {
    ...real,
    createAudioAgentSurface: (...args: Parameters<typeof real.createAudioAgentSurface>) => {
      made.count++
      return real.createAudioAgentSurface(...args)
    },
  }
})

// the speech client stubbed: the real model is absent in tests
const speech = vi.hoisted(() => ({
  availability: vi.fn(
    async () => ({ state: 'ready', bytes: 1 }) as { state: string; bytes?: number },
  ),
  speakAll: vi.fn(async () => ({
    audio: new Float32Array(12000).fill(0.25),
    sampleRate: 24000,
    duration: 0.5,
    words: [{ t0: 0, t1: 0.4, text: 'Hello' }],
  })),
}))
vi.mock('@gladoffice/tts/client', () => ({ speech }))

const RATE = 8000

/** a 32-bit float WAV whose 1.25 an encode would clip, an ISFT tag after its data */
function floatWav(): Uint8Array {
  const enc = (s: string) => new TextEncoder().encode(s)
  const head = new Uint8Array(44)
  const v = new DataView(head.buffer)
  const samples = new Uint8Array(Float32Array.of(0.5, 1.25, -1.5, 0).buffer)
  const isft = new Uint8Array([
    ...enc('LIST'),
    18,
    0,
    0,
    0,
    ...enc('INFOISFT'),
    5,
    0,
    0,
    0,
    ...enc('Rec'),
    0,
    0,
    0,
  ])
  head.set(enc('RIFF'))
  head.set(enc('WAVEfmt '), 8)
  v.setUint32(16, 16, true)
  v.setUint16(20, 3, true)
  v.setUint16(22, 1, true)
  v.setUint32(24, RATE, true)
  v.setUint32(28, RATE * 4, true)
  v.setUint16(32, 4, true)
  v.setUint16(34, 32, true)
  head.set(enc('data'), 36)
  v.setUint32(40, samples.length, true)
  const bytes = new Uint8Array([...head, ...samples, ...isft])
  v.setUint32(4, bytes.length - 8, true)
  bytes.set(head.subarray(4, 8), 4)
  return bytes
}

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
    agentSessionId: 'session',
    agentHost: { requestAgent: vi.fn() },
  }
}

let handle: EditorHandle | undefined

async function open() {
  const host = document.body.appendChild(document.createElement('div'))
  handle = await mountEditor(host, context(wavFile()))
  flushSync()
  return handle
}

beforeEach(() => {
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
  document.body.innerHTML = ''
  vi.unstubAllGlobals()
})

async function call(agent: NonNullable<EditorHandle['agent']>, name: string, input = {}) {
  const reply = await agent.execute({ runId: 'r1', call: { id: name, name, input } })
  if (!reply.ok) throw new Error(reply.message)
  return reply.value
}

/** the mix the editor saves as WAV, in seconds */
async function savedSeconds(h: EditorHandle) {
  const file = await h.save({ format: 'wav' })
  const wav = readWav(file.bytes)
  return wav.channels[0]!.length / wav.sampleRate
}

describe('audio agent', () => {
  it('the agent loads on the first call', async () => {
    made.count = 0
    const h = await open()
    expect(h.agent).toBeDefined()
    // nothing of the surface is made until the dock asks
    expect(made.count).toBe(0)
    const context = await h.agent!.inspect({})
    expect(context.ok).toBe(true)
    if (context.ok) {
      expect(context.value.manifest.domain).toBe('audio')
      // the editor prompt sends saving and exporting to the workspace tools
      expect(context.value.manifest.systemPrompt).toContain(SAVE_THROUGH_WORKSPACE)
      expect(context.value.manifest.systemPrompt).not.toContain('Never save, export')
      expect(context.value.manifest.tools.map((t) => t.name)).toEqual(
        expect.arrayContaining(['audio_read', 'audio_apply', 'audio_check', 'guide']),
      )
    }
    expect(made.count).toBe(1)
    await h.agent!.inspect({})
    expect(made.count).toBe(1)
    // the Save As formats are the export formats
    expect(h.exportFormats?.().map((f) => f.id)).toContain('flac')
    const exported = await h.exportAs!('wav')
    expect(exported.name).toBe('voice.wav')
    expect(readWav(exported.bytes).sampleRate).toBe(RATE)
  })

  it('audio_read describes tracks, selection and loudness without samples', async () => {
    const h = await open()
    const agent = h.agent!
    await agent.inspect({})
    expect((await agent.beginRun({ runId: 'r1', attachmentIds: [] })).ok).toBe(true)
    const result = await call(agent, 'audio_read')
    const info = JSON.parse(result.output)
    expect(info).toMatchObject({ sampleRate: RATE, channels: 2, seconds: 2 })
    expect(info.tracks).toHaveLength(1)
    expect(info.tracks[0]).toMatchObject({ name: 'voice', seconds: 2, volume: 1 })
    expect(info.tracks[0].loudness).toBeLessThan(0)
    expect(info.tracks[0].peakDb).toBeCloseTo(-6, 0)
    expect(info.selection).toMatchObject({ from: 0, to: 0 })
    // a description, never the samples
    expect(result.output.length).toBeLessThan(2000)
    const check = JSON.parse((await call(agent, 'audio_check')).output)
    expect(check.issues.map((i: { code: string }) => i.code)).toContain('loudness')
    const guide = await call(agent, 'guide', { topic: 'level' })
    expect(guide.output).toContain('normalize')
    await agent.endRun({ runId: 'r1' })
  })

  it("audio_apply cuts and fades through the editor's undo", async () => {
    const h = await open()
    const agent = h.agent!
    await agent.inspect({})
    await agent.beginRun({ runId: 'r1', attachmentIds: [] })
    const result = await call(agent, 'audio_apply', {
      ops: [
        { op: 'cut', from: 0, to: 0.5 },
        { op: 'fadeIn', from: 0, to: 0.25 },
      ],
    })
    expect(result.isError).toBeFalsy()
    expect(result.mutated).toBe(true)
    expect(await savedSeconds(h)).toBe(1.5)
    // a rejected batch changes nothing and names the failing op
    const bad = await call(agent, 'audio_apply', {
      ops: [{ op: 'delete', from: 0, to: 0.1 }, { op: 'gain' }],
    })
    expect(bad.isError).toBe(true)
    expect(JSON.parse(bad.output).failure).toMatchObject({ index: 1, op: 'gain' })
    expect(await savedSeconds(h)).toBe(1.5)
    await agent.endRun({ runId: 'r1' })
    // the batch is one step of the editor's own history
    expect(h.undo!()).toBe(true)
    expect(await savedSeconds(h)).toBe(2)
    expect(h.redo!()).toBe(true)
    expect((await agent.undoRun({ runId: 'r1' })).ok).toBe(true)
    expect(await savedSeconds(h)).toBe(2)
  })

  it("the agent sets the project's tags with setDocumentInfo through the editor's undo, and reads them back", async () => {
    const h = await open()
    const agent = h.agent!
    await agent.inspect({})
    await agent.beginRun({ runId: 'r1', attachmentIds: [] })
    const result = await call(agent, 'audio_apply', {
      ops: [
        {
          op: 'setDocumentInfo',
          title: 'Interview',
          authors: [{ name: 'Ana', role: 'artist' }],
          album: 'Talks',
        },
      ],
    })
    expect(result.isError).toBeFalsy()
    expect(result.mutated).toBe(true)
    expect(JSON.parse((await call(agent, 'audio_read')).output).meta).toEqual({
      title: 'Interview',
      authors: [{ name: 'Ana', role: 'artist' }],
      album: 'Talks',
    })
    // a malformed field is refused as the CLI refuses it
    const bad = await call(agent, 'audio_apply', {
      ops: [{ op: 'setDocumentInfo', license: 'not a license!' }],
    })
    expect(bad.isError).toBe(true)
    await agent.endRun({ runId: 'r1' })
    // a sound saved from the tab carries the tags
    const wav = new TextDecoder('latin1').decode((await h.save({ format: 'wav' })).bytes)
    expect(wav).toContain('INAM')
    expect(wav).toContain('Interview')
    // one step of the editor's own history
    expect(h.undo!()).toBe(true)
    const undone = new TextDecoder('latin1').decode((await h.save({ format: 'wav' })).bytes)
    expect(undone).not.toContain('Interview')
  })

  it('a sound file whose tags cannot be read opens with them marked unreadable, and the agent cannot edit its Info', async () => {
    // a LIST INFO whose last item lacks its size (review r5): never shown as no tags
    const file = wavFile(1)
    const list = new Uint8Array([...'LIST'].map((c) => c.charCodeAt(0)).concat([8, 0, 0, 0]))
    const body = new TextEncoder().encode('INFOISFT')
    const bytes = new Uint8Array(file.bytes.length + 16)
    bytes.set(file.bytes)
    bytes.set(list, file.bytes.length)
    bytes.set(body, file.bytes.length + 8)
    new DataView(bytes.buffer).setUint32(4, bytes.length - 8, true)
    const host = document.body.appendChild(document.createElement('div'))
    handle = await mountEditor(host, context({ ...file, bytes }))
    flushSync()
    const agent = handle.agent!
    await agent.inspect({})
    await agent.beginRun({ runId: 'r1', attachmentIds: [] })
    const read = JSON.parse((await call(agent, 'audio_read')).output)
    expect(read.meta).toBeUndefined()
    expect(read.infoLocked).toMatch(/LIST INFO/)
    const refused = await call(agent, 'audio_apply', {
      ops: [{ op: 'setDocumentInfo', title: 'Interview' }],
    })
    expect(refused.isError).toBe(true)
    expect(refused.output).toMatch(/could not be read/)
    await agent.endRun({ runId: 'r1' })
  })

  it('saving a sound file whose only change is its Info encodes it again, every float sample kept', async () => {
    // review r6 P1: a float WAV's 1.25 was clipped by an encode
    const bytes = floatWav()
    const host = document.body.appendChild(document.createElement('div'))
    handle = await mountEditor(host, context({ ...wavFile(), name: 'float.wav', bytes }))
    flushSync()
    const agent = handle.agent!
    await agent.inspect({})
    await agent.beginRun({ runId: 'r1', attachmentIds: [] })
    const set = await call(agent, 'audio_apply', {
      ops: [{ op: 'setDocumentInfo', title: 'Take' }],
    })
    expect(set.isError, set.output).toBeFalsy()
    await agent.endRun({ runId: 'r1' })
    const saved = (await handle.save()).bytes
    // tags are never rewritten in place: the whole file is written, float as float
    expect(readSoundTags(saved).meta).toEqual({ title: 'Take' })
    expect(readWav(saved).channels[0]).toEqual(Float32Array.of(0.5, 1.25, -1.5, 0))
  })

  it('Save As and an export encode and name what the format cannot hold', async () => {
    // review r7: Save As FLAC lost the keywords; review r8: an encoding option is checked by
    // its output
    const bytes = floatWav()
    const host = document.body.appendChild(document.createElement('div'))
    const h = (handle = await mountEditor(
      host,
      context({ ...wavFile(), name: 'float.wav', bytes }),
    ))
    flushSync()
    // the float WAV opens as 24-bit: 16-bit PCM is an encode, the 1.25 sample clipped
    const pcm = readWav((await h.save({ format: 'wav' })).bytes).channels[0]!
    expect(pcm[1]).toBeLessThan(1)
    // review r9: a chosen 24-bit WAV is a 24-bit WAV, never the float file's own bytes
    const chosen = (await h.save({ format: 'wav24' })).bytes
    expect(new DataView(chosen.buffer, chosen.byteOffset).getUint16(20, true)).toBe(1)
    expect(readWav(chosen).channels[0]![1]).toBeLessThan(1)
    const agent = h.agent!
    await agent.inspect({})
    await agent.beginRun({ runId: 'r1', attachmentIds: [] })
    const set = await call(agent, 'audio_apply', {
      ops: [{ op: 'setDocumentInfo', title: 'Take', keywords: ['radio'] }],
    })
    expect(set.isError, set.output).toBeFalsy()
    await agent.endRun({ runId: 'r1' })
    // review r8 (product rule): a FLAC holds no keywords: left out, named in the save's
    // notices (the shell shows them; review r10: Batch Convert and a live save get them too)
    const asFlac = await h.save({ format: 'flac' })
    expect(readSoundTags(asFlac.bytes).meta).toEqual({ title: 'Take' })
    expect(asFlac.notices?.join(' ')).toContain('written without keywords')
    expect(asFlac.infoDropped).toEqual(['keywords'])
    // review r9: the live export returns what it left out
    const exported = await h.exportAs!('flac')
    expect(readSoundTags(exported.bytes).meta).toEqual({ title: 'Take' })
    expect(exported.infoDropped).toEqual(['keywords'])
    // Save: the file itself encoded again in its own encoding, every float sample kept
    const saved = (await h.save()).bytes
    expect(new TextDecoder('latin1').decode(saved)).toMatch(/IKEY.{4}radio/s)
    expect(readWav(saved).channels[0]).toEqual(Float32Array.of(0.5, 1.25, -1.5, 0))
  })

  it('a sound op encodes, faithfully: Save after a neutral track edit keeps every float sample', async () => {
    // review r8 P1: setTrack mute false made a new track array, and Save clipped 1.25;
    // review r9: pan 0 on a track without pan did the same. Every sound op now encodes, a
    // float WAV in float
    const bytes = floatWav()
    const host = document.body.appendChild(document.createElement('div'))
    const h = (handle = await mountEditor(
      host,
      context({ ...wavFile(), name: 'float.wav', bytes }),
    ))
    flushSync()
    const agent = h.agent!
    await agent.inspect({})
    await agent.beginRun({ runId: 'r1', attachmentIds: [] })
    const set = await call(agent, 'audio_apply', {
      ops: [
        { op: 'setTrack', mute: false, pan: 0 },
        { op: 'addLabel', text: 'x', at: 0 },
        { op: 'removeLabel', label: 'l1' },
        { op: 'setDocumentInfo', title: 'Take' },
      ],
    })
    expect(set.isError, set.output).toBeFalsy()
    await agent.endRun({ runId: 'r1' })
    const saved = (await h.save()).bytes
    expect(new DataView(saved.buffer, saved.byteOffset).getUint16(20, true)).toBe(3)
    expect(readWav(saved).channels[0]).toEqual(Float32Array.of(0.5, 1.25, -1.5, 0))
    expect(new TextDecoder('latin1').decode(saved)).toMatch(/INAM.{4}Take/s)
  })

  it('a save writes the encoding its format names, sniffed from the bytes, never a WAV in a .flac', async () => {
    // review r9: a 16-bit WAV named take.flac was saved as FLAC with a RIFF header
    const host = document.body.appendChild(document.createElement('div'))
    const h = (handle = await mountEditor(host, context({ ...wavFile(), name: 'take.flac' })))
    flushSync()
    const agent = h.agent!
    await agent.inspect({})
    await agent.beginRun({ runId: 'r1', attachmentIds: [] })
    const set = await call(agent, 'audio_apply', {
      ops: [{ op: 'setDocumentInfo', title: 'Take' }],
    })
    expect(set.isError, set.output).toBeFalsy()
    await agent.endRun({ runId: 'r1' })
    const saved = (await h.exportAs!('flac')).bytes
    expect(new TextDecoder('latin1').decode(saved.subarray(0, 4))).toBe('fLaC')
    expect(readSoundTags(saved).meta).toEqual({ title: 'Take' })
  })

  it('a FLAC with cover art keeps its picture blocks through a sound edit, Save and Save As FLAC', async () => {
    const left = Float32Array.from({ length: RATE }, (_, i) => 0.25 * Math.sin(i / 3))
    const plain = encodeFlacFile([left], RATE, 16)
    const picture = Uint8Array.from({ length: 200 }, (_, i) => (i * 13) & 0xff)
    const bytes = new Uint8Array(plain.length + 4 + picture.length)
    // a picture block right after STREAMINFO, last when STREAMINFO was
    bytes.set(plain.subarray(0, 42))
    bytes[4] = 0
    bytes.set([6 | (plain[4]! & 0x80), 0, 0, picture.length], 42)
    bytes.set(picture, 46)
    bytes.set(plain.subarray(42), 46 + picture.length)
    // the browser's decoder
    vi.stubGlobal(
      'OfflineAudioContext',
      class {
        decodeAudioData = async () => ({
          numberOfChannels: 1,
          sampleRate: RATE,
          getChannelData: () => left,
        })
      },
    )
    const host = document.body.appendChild(document.createElement('div'))
    const name = 'cover.flac'
    const h = (handle = await mountEditor(host, context({ ...wavFile(), name, bytes })))
    flushSync()
    const agent = h.agent!
    await agent.inspect({})
    await agent.beginRun({ runId: 'r1', attachmentIds: [] })
    const gain = await call(agent, 'audio_apply', { ops: [{ op: 'gain', db: -1 }] })
    expect(gain.isError, gain.output).toBeFalsy()
    await agent.endRun({ runId: 'r1' })
    const has = (saved: Uint8Array) =>
      Buffer.from(saved).includes(Buffer.from(picture)) &&
      new TextDecoder('latin1').decode(saved.subarray(0, 4)) === 'fLaC'
    expect(has((await h.save()).bytes)).toBe(true)
    expect(has((await h.save({ format: 'flac24' })).bytes)).toBe(true)
  })

  it('review r10: a plain Save writes the encoding the bytes are, whatever the name says, float unclipped', async () => {
    // a float WAV named take.flac: a title-only Save and a sound edit both write float WAV
    const bytes = floatWav()
    const host = document.body.appendChild(document.createElement('div'))
    const h = (handle = await mountEditor(
      host,
      context({ ...wavFile(), name: 'take.flac', bytes }),
    ))
    flushSync()
    const agent = h.agent!
    const run = async (ops: unknown[]) => {
      await agent.inspect({})
      await agent.beginRun({ runId: 'r1', attachmentIds: [] })
      const r = await call(agent, 'audio_apply', { ops })
      expect(r.isError, r.output).toBeFalsy()
      await agent.endRun({ runId: 'r1' })
    }
    await run([{ op: 'setDocumentInfo', title: 'Take' }])
    const titled = (await h.save()).bytes
    expect(new TextDecoder('latin1').decode(titled.subarray(0, 4))).toBe('RIFF')
    expect(readWav(titled).channels[0]).toEqual(Float32Array.of(0.5, 1.25, -1.5, 0))
    expect(readSoundTags(titled).meta).toEqual({ title: 'Take' })
    await run([{ op: 'setTrack', mute: false }])
    const edited = (await h.save()).bytes
    expect(new TextDecoder('latin1').decode(edited.subarray(0, 4))).toBe('RIFF')
    expect(readWav(edited).channels[0]).toEqual(Float32Array.of(0.5, 1.25, -1.5, 0))
  })

  it('review r11: a 64-bit float WAV after a neutral edit is Save As, never narrowed under its name', async () => {
    const head = new Uint8Array(44)
    const v = new DataView(head.buffer)
    const samples = new Uint8Array(Float64Array.of(0.5, 1.25, -1.5, 0).buffer)
    head.set(new TextEncoder().encode('RIFF'))
    v.setUint32(4, 36 + samples.length, true)
    head.set(new TextEncoder().encode('WAVEfmt '), 8)
    v.setUint32(16, 16, true)
    v.setUint16(20, 3, true)
    v.setUint16(22, 1, true)
    v.setUint32(24, RATE, true)
    v.setUint32(28, RATE * 8, true)
    v.setUint16(32, 8, true)
    v.setUint16(34, 64, true)
    head.set(new TextEncoder().encode('data'), 36)
    v.setUint32(40, samples.length, true)
    const bytes = new Uint8Array([...head, ...samples])
    const host = document.body.appendChild(document.createElement('div'))
    const ctx = context({ ...wavFile(), name: 'f64.wav', bytes })
    const h = (handle = await mountEditor(host, ctx))
    flushSync()
    const agent = h.agent!
    await agent.inspect({})
    await agent.beginRun({ runId: 'r1', attachmentIds: [] })
    const r = await call(agent, 'audio_apply', { ops: [{ op: 'setTrack', mute: false }] })
    expect(r.isError, r.output).toBeFalsy()
    await agent.endRun({ runId: 'r1' })
    // the mix is 32-bit float: no exact writer of 64-bit float, so Save asks for Save As
    await expect(h.save()).rejects.toMatchObject({ name: 'AbortError' })
    await new Promise((resolve) => setTimeout(resolve))
    expect(ctx.request).toHaveBeenCalledWith('save-as')
    // the Info was not touched, and Save As offers a WAV: nothing to say
    expect(host.textContent).not.toMatch(/could not be written/)
  })

  it('review r17: an MP3 whose tags cannot be read is Save As after a gain edit, the file left as it was', async () => {
    // an ID3v2.3 tag with an extended header (flag 0x40), which the tag reader refuses to guess
    const body = new Uint8Array(40)
    body.set([0, 0, 0, 6], 0)
    body.set([...'TIT2'].map((c) => c.charCodeAt(0)).concat([0, 0, 0, 2, 0, 0, 0, 0x78]), 10)
    const tag = new Uint8Array([0x49, 0x44, 0x33, 3, 0, 0x40, 0, 0, 0, body.length, ...body])
    const frame = Uint8Array.of(0xff, 0xfb, 0x90, 0x64, ...Array.from({ length: 413 }, () => 0))
    const bytes = new Uint8Array([...tag, ...frame, ...frame])
    expect(readSoundTags(bytes).unreadable).toMatch(/extended header/)
    const left = Float32Array.from({ length: RATE }, (_, i) => 0.25 * Math.sin(i / 3))
    vi.stubGlobal(
      'OfflineAudioContext',
      class {
        decodeAudioData = async () => ({
          numberOfChannels: 1,
          sampleRate: RATE,
          getChannelData: () => left,
        })
      },
    )
    const host = document.body.appendChild(document.createElement('div'))
    const file = { id: 'm1', name: 'talk.mp3', bytes, mimeType: 'audio/mpeg', lastModified: 1 }
    const ctx = context(file)
    const h = (handle = await mountEditor(host, ctx))
    flushSync()
    const agent = h.agent!
    await agent.inspect({})
    await agent.beginRun({ runId: 'r1', attachmentIds: [] })
    const gain = await call(agent, 'audio_apply', { ops: [{ op: 'gain', db: -3 }] })
    expect(gain.isError, gain.output).toBeFalsy()
    await agent.endRun({ runId: 'r1' })
    // an encode over the file would lose the tags it cannot read: Save hands back no bytes
    // to write over it and asks for Save As
    await expect(h.save()).rejects.toMatchObject({ name: 'AbortError' })
    await new Promise((resolve) => setTimeout(resolve))
    expect(ctx.request).toHaveBeenCalledWith('save-as')
    // and the reason is said before the picker opens
    expect(host.textContent).toMatch(/could not be read \(its ID3 tag has an extended header\)/)
  })

  it('review r11: an Info edit of an 8-bit WAV is refused at once: no writer here saves it', async () => {
    const head = new Uint8Array(44)
    const v = new DataView(head.buffer)
    const samples = Uint8Array.from({ length: RATE }, (_, i) => 128 + Math.round(60 * Math.sin(i)))
    head.set(new TextEncoder().encode('RIFF'))
    v.setUint32(4, 36 + samples.length, true)
    head.set(new TextEncoder().encode('WAVEfmt '), 8)
    v.setUint32(16, 16, true)
    v.setUint16(20, 1, true)
    v.setUint16(22, 1, true)
    v.setUint32(24, RATE, true)
    v.setUint32(28, RATE, true)
    v.setUint16(32, 1, true)
    v.setUint16(34, 8, true)
    head.set(new TextEncoder().encode('data'), 36)
    v.setUint32(40, samples.length, true)
    const bytes = new Uint8Array([...head, ...samples])
    const host = document.body.appendChild(document.createElement('div'))
    const h = (handle = await mountEditor(
      host,
      context({ ...wavFile(), name: 'eight.wav', bytes }),
    ))
    flushSync()
    const agent = h.agent!
    await agent.inspect({})
    await agent.beginRun({ runId: 'r1', attachmentIds: [] })
    const r = await call(agent, 'audio_apply', { ops: [{ op: 'setDocumentInfo', title: 'Eight' }] })
    expect(r.isError).toBeTruthy()
    expect(r.output).toContain('8-bit WAV is not written here')
    await agent.endRun({ runId: 'r1' })
  })

  it('review r11: after a save the Info saved is what the file holds, so the next export and Save name the dropped field again', async () => {
    const host = document.body.appendChild(document.createElement('div'))
    const h = (handle = await mountEditor(host, context()))
    flushSync()
    const agent = h.agent!
    await agent.inspect({})
    await agent.beginRun({ runId: 'r1', attachmentIds: [] })
    const r = await call(agent, 'audio_apply', {
      ops: [{ op: 'setDocumentInfo', title: 'Rec', language: ['fr'] }],
    })
    expect(r.isError, r.output).toBeFalsy()
    await agent.endRun({ runId: 'r1' })
    const saved = await h.save()
    expect(saved.infoDropped).toEqual(['language'])
    h.saved!(saved)
    const again = await h.exportAs!('wav')
    expect(again.infoDropped).toEqual(['language'])
    expect(readSoundTags(again.bytes).meta).toEqual({ title: 'Rec' })
    // review r12: a second plain Save hands the file back as it is, and names it again
    const second = await h.save()
    expect(second.bytes).toBe(saved.bytes)
    expect(second.infoDropped).toEqual(['language'])
    expect(second.notices?.join(' ')).toContain('language')
  })

  it('review r10: a new tab has no source to protect: Save and the recovery copy name what a WAV cannot hold', async () => {
    const host = document.body.appendChild(document.createElement('div'))
    const h = (handle = await mountEditor(host, context()))
    flushSync()
    const agent = h.agent!
    await agent.inspect({})
    await agent.beginRun({ runId: 'r1', attachmentIds: [] })
    const r = await call(agent, 'audio_apply', {
      ops: [{ op: 'setDocumentInfo', title: 'Rec', language: ['fr'] }],
    })
    expect(r.isError, r.output).toBeFalsy()
    await agent.endRun({ runId: 'r1' })
    const recovery = await h.save({ background: true })
    expect(readSoundTags(recovery.bytes).meta).toEqual({ title: 'Rec' })
    const saved = await h.save()
    expect(readSoundTags(saved.bytes).meta).toEqual({ title: 'Rec' })
    expect(saved.infoDropped).toEqual(['language'])
  })

  it('a save writes the whole Info of the document, not only what changed since the open', async () => {
    // review r8: radio → news (saved) → radio, then Save As FLAC: no field differed from
    // the open, and the FLAC held no keyword
    const file = wavFile()
    const bytes = withTags(file.bytes, { title: 'Radio', keywords: ['radio'] })
    const host = document.body.appendChild(document.createElement('div'))
    const h = (handle = await mountEditor(host, context({ ...file, bytes })))
    flushSync()
    const agent = h.agent!
    // one run at a time, each under the id `call` uses
    const info = async (title: string) => {
      const runId = 'r1'
      await agent.inspect({})
      await agent.beginRun({ runId, attachmentIds: [] })
      const r = await call(agent, 'audio_apply', { ops: [{ op: 'setDocumentInfo', title }] })
      expect(r.isError, r.output).toBeFalsy()
      await agent.endRun({ runId })
    }
    await info('News')
    await h.save()
    await info('Radio')
    // the FLAC holds the title as the document has it now; the keywords it cannot hold are named
    const flac = await h.save({ format: 'flac' })
    expect(readSoundTags(flac.bytes).meta).toEqual({ title: 'Radio' })
    expect(flac.notices?.join(' ')).toContain('written without keywords')
  })

  it("undoing an older run that only set tags refuses while a newer run's tags are on top", async () => {
    const h = await open()
    const agent = h.agent!
    const run = async (runId: string, name: string, input: Record<string, unknown> = {}) => {
      await agent.inspect({})
      await agent.beginRun({ runId, attachmentIds: [] })
      const reply = await agent.execute({ runId, call: { id: name, name, input } })
      await agent.endRun({ runId })
      if (!reply.ok) throw new Error(reply.message)
      return reply.value
    }
    const meta = async () => JSON.parse((await run('read', 'audio_read')).output).meta
    const undo = async (runId: string) => {
      const reply = await agent.undoRun({ runId })
      return reply.ok ? reply.value : reply.message
    }
    await run('a', 'audio_apply', { ops: [{ op: 'setDocumentInfo', title: 'Interview' }] })
    await run('b', 'audio_apply', { ops: [{ op: 'setDocumentInfo', album: 'Talks' }] })
    // both runs keep the same tracks: only the whole state tells them apart
    expect(await undo('a')).toBe('not-latest')
    expect(await meta()).toEqual({ title: 'Interview', album: 'Talks' })
    expect(await undo('b')).toBe('undone')
    expect(await undo('a')).toBe('undone')
    expect(await meta()).toBeUndefined()
  })

  it("a sound the agent adds from an attachment keeps its own bytes in the project, as Import audio's does", async () => {
    const take = wavFile(1)
    const host = document.body.appendChild(document.createElement('div'))
    const ctx = context(wavFile())
    ctx.agentHost = {
      requestAgent: vi.fn(),
      readAttachment: vi.fn(async () => ({
        ok: true as const,
        value: { name: 'take.wav', bytes: take.bytes },
      })),
    }
    handle = await mountEditor(host, ctx)
    flushSync()
    const agent = handle.agent!
    await agent.inspect({})
    await agent.beginRun({ runId: 'r1', attachmentIds: ['a1'] })
    const result = await call(agent, 'audio_apply', {
      ops: [{ op: 'addTrack', name: 'Take', file: 'attachment:0' }],
    })
    expect(result.isError, result.output).toBeFalsy()
    await agent.endRun({ runId: 'r1' })
    const saved = await handle.save({ format: 'gladaudio' })
    const { unzipSync, strFromU8 } = await import('fflate')
    const json = strFromU8(unzipSync(saved.bytes)['project.json']!)
    expect(json).toContain('"name": "take.wav"')
    expect(json).not.toContain('"origin": "render"')
  })

  it('silence at the end keeps the length in the editor', async () => {
    const h = await open()
    const agent = h.agent!
    await agent.inspect({})
    await agent.beginRun({ runId: 'r1', attachmentIds: [] })
    const result = await call(agent, 'audio_apply', { ops: [{ op: 'silence', from: 1.5, to: 2 }] })
    expect(result.isError).toBeFalsy()
    expect(await savedSeconds(h)).toBe(2)
    const file = await h.save({ format: 'wav' })
    const tail = readWav(file.bytes).channels[0]!.subarray(1.5 * RATE)
    expect(Math.max(...tail.map(Math.abs))).toBe(0)
    await agent.endRun({ runId: 'r1' })
  })

  it("audio_apply inserts a built-in sound by id through the editor's undo", async () => {
    const { renderSfx } = await import('@gladoffice/music-core/sfx')
    const pop = renderSfx('pop', RATE).length / RATE
    const h = await open()
    const agent = h.agent!
    await agent.inspect({})
    await agent.beginRun({ runId: 'r1', attachmentIds: [] })
    const result = await call(agent, 'audio_apply', {
      ops: [{ op: 'insertSound', sound: 'pop', at: 1 }],
    })
    expect(result.isError, result.output).toBeFalsy()
    expect(result.mutated).toBe(true)
    expect(await savedSeconds(h)).toBeCloseTo(2 + pop, 3)
    // the guide names the op and the search its id comes from (group sound)
    const guide = await call(agent, 'guide', { topic: 'sound' })
    expect(guide.output).toContain('insertSound')
    expect(guide.output).toContain('sound_search')
    const found = await call(agent, 'sound_search', { query: 'drum roll' })
    expect(found.output).toContain('drum-roll: Drum roll, music, ')
    // inserting a sound is never a deletion to ask about
    expect(
      await agent.assess!({
        runId: 'r1',
        call: {
          id: 'a',
          name: 'audio_apply',
          input: { ops: [{ op: 'insertSound', sound: 'pop' }] },
        },
      }),
    ).toEqual({ ok: true, value: null })
    await agent.endRun({ runId: 'r1' })
    expect(h.undo!()).toBe(true)
    expect(await savedSeconds(h)).toBe(2)
  })

  it('seconds after a manual edit are refused until the agent reads again', async () => {
    const h = await open()
    const agent = h.agent!
    await agent.inspect({})
    await agent.beginRun({ runId: 'r1', attachmentIds: [] })
    const cut = { ops: [{ op: 'delete', from: 0, to: 0.5 }] }
    const apply = () =>
      agent.execute({ runId: 'r1', call: { id: 'c', name: 'audio_apply', input: cut } })
    // the run's own edits never count
    expect(await apply()).toMatchObject({ ok: true })
    expect(await apply()).toMatchObject({ ok: true })
    // the person takes the last cut back: what stood at 0 s is at 0.5 s now
    expect(h.undo!()).toBe(true)
    const refused = await apply()
    expect(refused).toMatchObject({ ok: false, code: 'stale' })
    expect(!refused.ok && refused.message).toContain('Read the document again')
    expect(await savedSeconds(h)).toBe(1.5)
    await call(agent, 'audio_read')
    expect(await apply()).toMatchObject({ ok: true })
    expect(await savedSeconds(h)).toBe(1)
  })

  it('an edit still working when its run ends, or when the person edits, changes nothing', async () => {
    const h = await open()
    const agent = h.agent!
    const speak = async () => {
      let spoken!: () => void
      const line = await speech.speakAll()
      speech.speakAll.mockClear()
      speech.speakAll.mockImplementationOnce(
        () => new Promise((resolve) => (spoken = () => resolve(line))),
      )
      const input = { ops: [{ op: 'tts', text: 'Hello.', at: 1 }] }
      const working = agent.execute({ runId: 'r1', call: { id: 'c', name: 'audio_apply', input } })
      await vi.waitFor(() => expect(speech.speakAll).toHaveBeenCalled())
      return { working, spoken }
    }
    await agent.inspect({})
    await agent.beginRun({ runId: 'r1', attachmentIds: [] })
    await call(agent, 'audio_apply', { ops: [{ op: 'delete', from: 0, to: 0.5 }] })
    const edited = await speak()
    expect(h.undo!()).toBe(true)
    edited.spoken()
    expect(await edited.working).toMatchObject({ ok: false, code: 'stale' })
    expect(await savedSeconds(h)).toBe(2)
    // a timeout or Stop ends the run while the speech is made
    await call(agent, 'audio_read')
    const late = await speak()
    const ended = agent.endRun({ runId: 'r1' })
    late.spoken()
    expect(await late.working).toMatchObject({ ok: false, code: 'stale' })
    await ended
    expect(await savedSeconds(h)).toBe(2)
  })

  it("audio_apply speaks text through the editor's undo", async () => {
    const h = await open()
    const agent = h.agent!
    await agent.inspect({})
    await agent.beginRun({ runId: 'r1', attachmentIds: [] })
    const result = await call(agent, 'audio_apply', {
      ops: [{ op: 'tts', text: 'Hello.', voice: 'af_maple', at: 1 }],
    })
    expect(result.isError, result.output).toBeFalsy()
    expect(JSON.parse(result.output).summary[0]).toContain('"t0":1,')
    expect(speech.speakAll).toHaveBeenCalledWith(
      { text: 'Hello.', voice: 'af_maple' },
      expect.objectContaining({ signal: expect.any(AbortSignal) }),
    )
    expect(await savedSeconds(h)).toBeCloseTo(2.5, 3)
    // the guide lists the voices
    expect((await call(agent, 'guide', { topic: 'edit' })).output).toContain('af_maple')
    await agent.endRun({ runId: 'r1' })
    expect(h.undo!()).toBe(true)
    expect(await savedSeconds(h)).toBe(2)
  })

  it('audio_apply tts is refused before the speech download', async () => {
    speech.availability.mockResolvedValueOnce({ state: 'download', bytes: 1e8 })
    speech.speakAll.mockClear()
    const h = await open()
    const agent = h.agent!
    await agent.inspect({})
    await agent.beginRun({ runId: 'r1', attachmentIds: [] })
    const result = await call(agent, 'audio_apply', { ops: [{ op: 'tts', text: 'Hello.' }] })
    expect(result.isError).toBe(true)
    expect(result.output).toContain('not downloaded')
    expect(speech.speakAll).not.toHaveBeenCalled()
    expect(await savedSeconds(h)).toBe(2)
    await agent.endRun({ runId: 'r1' })
  })

  it('deleting most of a track asks first', async () => {
    const h = await open()
    const agent = h.agent!
    await agent.inspect({})
    await agent.beginRun({ runId: 'r1', attachmentIds: [] })
    const assess = (ops: unknown[]) =>
      agent.assess!({ runId: 'r1', call: { id: 'a', name: 'audio_apply', input: { ops } } })
    expect(await assess([{ op: 'delete', from: 0, to: 1.5 }])).toEqual({
      ok: true,
      value: { kind: 'delete-content', count: 2, unit: 'seconds' },
    })
    expect(await assess([{ op: 'trim', from: 0, to: 0.5 }])).toMatchObject({
      value: { kind: 'delete-content', unit: 'seconds' },
    })
    expect(await assess([{ op: 'removeTrack' }])).toMatchObject({
      value: { kind: 'delete-content' },
    })
    // silence keeps the length, but the sound it takes counts, also at the end
    expect(await assess([{ op: 'silence', from: 0.5, to: 2 }])).toMatchObject({
      value: { kind: 'delete-content' },
    })
    expect(
      await assess([
        { op: 'loudnessMatch', truePeakCeilingDb: -1 },
        { op: 'gate', from: 0.2, to: 2 },
      ]),
    ).toMatchObject({ value: { kind: 'delete-content' } })
    // a small cut, an effect, or a batch the editor refuses anyway is not asked about
    expect(await assess([{ op: 'delete', from: 0, to: 0.5 }])).toEqual({ ok: true, value: null })
    expect(await assess([{ op: 'tempo', speed: 200 }])).toEqual({ ok: true, value: null })
    // a lazily loaded effect stands in as itself, so a deletion beside it still asks
    expect(
      await assess([
        { op: 'compressor', ratio: 3 },
        { op: 'delete', from: 0, to: 1.5 },
      ]),
    ).toMatchObject({ value: { kind: 'delete-content' } })
    expect(await assess([{ op: 'delete', from: 0, to: 9 }])).toEqual({ ok: true, value: null })
    // assessing changes nothing
    expect(await savedSeconds(h)).toBe(2)
    await agent.endRun({ runId: 'r1' })
  })

  it('deleting most of a track asks first, whatever sound the batch adds', async () => {
    const agent = (await open()).agent!
    await agent.inspect({})
    await agent.beginRun({ runId: 'r1', attachmentIds: [] })
    const call = (ops: unknown[]) => ({
      runId: 'r1',
      call: { id: 'a', name: 'audio_apply', input: { ops } },
    })
    const cut = { op: 'delete', from: 0, to: 1.5 }
    const asks = { ok: true, value: { kind: 'delete-content', count: 2, unit: 'seconds' } }
    await agent.execute(call([{ op: 'copy', from: 0, to: 1.5 }]))
    for (const added of [
      { op: 'paste', at: 0 },
      { op: 'insertSynth', recipe: 'tone', at: 0 },
      { op: 'insertSound', sound: 'whoosh', at: 0 },
      { op: 'tts', text: 'Hello', at: 0 },
      { op: 'join', file: 'attachment:0' },
    ])
      expect(await agent.assess!(call([cut, added])), added.op).toEqual(asks)
    // the place is inside the file, whose length nobody knows yet: the dock asks unchecked
    const inFile = [
      { op: 'join', file: 'attachment:0' },
      { op: 'delete', from: 0, to: 9 },
    ]
    expect(await agent.assess!(call(inFile))).toMatchObject({ ok: false })
    expect(await agent.assess!(call([inFile[0], { op: 'gain', db: 1, from: 3, to: 9 }]))).toEqual({
      ok: true,
      value: null,
    })
    await agent.endRun({ runId: 'r1' })
  })
})
