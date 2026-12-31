// SPDX-License-Identifier: Apache-2.0
// A sound the agent adds from an attachment (docs/spec/audio.md, AI; docs/format/gladaudio.md,
// Media): its bytes, not its name, decide whether a project keeps them, and it is mixed down to
// the project's channels before it is resampled.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushSync } from 'svelte'
import type { EditorContext, EditorHandle } from '@gladoffice/platform'
import { writeWav } from '@gladoffice/audio-core'
import { mountEditor } from '../src/index'
import { click, pickNext, ui } from './harness'

const RATE = 48000

// the channel counts each resample was asked for
const resampled = vi.hoisted(() => [] as number[])
vi.mock('@gladoffice/audio-core', async (original) => {
  const real = await original<typeof import('@gladoffice/audio-core')>()
  return {
    ...real,
    resample: (channels: Float32Array[], from: number, to: number) => {
      resampled.push(channels.length)
      return real.resample(channels, from, to)
    },
  }
})

// a WebM attachment decodes as its first byte after the magic says: 1 = mono 48 kHz, 8 = eight
// channels at 8 kHz (the browser's decoder is absent in tests)
vi.mock('../src/decode', async (original) => {
  const real = await original<typeof import('../src/decode')>()
  return {
    ...real,
    decodeAudio: async (bytes: Uint8Array, options?: Parameters<typeof real.decodeAudio>[1]) => {
      if (bytes[0] !== 0x1a) return real.decodeAudio(bytes, options)
      // the channel count, in the WebM's last byte (audioOnlyWebm)
      const count = bytes[bytes.length - 1]!
      const rate = count === 8 ? 8000 : RATE
      return {
        channels: Array.from({ length: count }, () => new Float32Array(rate).fill(0.1)),
        sampleRate: rate,
        bits: 16 as const,
      }
    },
  }
})

/** a WebM naming only an audio codec (Opus) */
function audioOnlyWebm(count: number): Uint8Array {
  const el = (id: number[], body: number[]) => [...id, 0x80 | body.length, ...body]
  const ascii = (s: string) => [...s].map((c) => c.charCodeAt(0))
  const track = el([0xae], [...el([0x83], [2]), ...el([0x86], ascii('A_OPUS'))])
  return new Uint8Array([
    ...el([0x1a, 0x45, 0xdf, 0xa3], el([0x42, 0x82], ascii('webm'))),
    ...el(
      [0x18, 0x53, 0x80, 0x67],
      [...el([0x16, 0x54, 0xae, 0x6b], track), ...el([0xec], [count])],
    ),
  ])
}

let handle: EditorHandle | undefined

async function openWith(attachment: Uint8Array, name = 'take.webm') {
  const host = document.body.appendChild(document.createElement('div'))
  const ctx: EditorContext = {
    file: {
      id: 'f1',
      name: 'voice.wav',
      bytes: writeWav([new Float32Array(RATE)], RATE),
      mimeType: 'audio/wav',
      lastModified: 1,
    },
    lang: 'en',
    platform: {} as EditorContext['platform'],
    onDirty: vi.fn(),
    onTitle: vi.fn(),
    onPlaying: vi.fn(),
    request: vi.fn(),
    exportFile: vi.fn(async () => true),
    agentSessionId: 'session',
    agentHost: {
      requestAgent: vi.fn(),
      readAttachment: vi.fn(async () => ({
        ok: true as const,
        value: { name, bytes: attachment },
      })),
    },
  }
  handle = await mountEditor(host, ctx)
  flushSync()
  const agent = handle.agent!
  await agent.inspect({})
  await agent.beginRun({ runId: 'r1', attachmentIds: ['a1'] })
  const reply = await agent.execute({
    runId: 'r1',
    call: {
      id: 'apply',
      name: 'audio_apply',
      input: { ops: [{ op: 'addTrack', name: 'Take', file: 'attachment:0' }] },
    },
  })
  if (!reply.ok) throw new Error(reply.message)
  expect(reply.value.isError, reply.value.output).toBeFalsy()
  await agent.endRun({ runId: 'r1' })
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

describe('agent attachments', () => {
  it('a .gladsound attachment goes in with its layers', async () => {
    const sound = { format: 'gladsound', schema: 1, layers: [{ recipe: 'tick' }] }
    const h = await openWith(new TextEncoder().encode(JSON.stringify(sound)), 'blip.gladsound')
    const { unzipSync } = await import('fflate')
    const entries = unzipSync((await h.save({ format: 'gladaudio' })).bytes)
    expect(Object.keys(entries).some((n) => n.endsWith('.gladsound'))).toBe(true)
  })

  it('an audio-only Opus attachment named .webm keeps its own bytes in the project', async () => {
    const h = await openWith(audioOnlyWebm(1))
    const saved = await h.save({ format: 'gladaudio' })
    const { unzipSync, strFromU8 } = await import('fflate')
    const entries = unzipSync(saved.bytes)
    const json = strFromU8(entries['project.json']!)
    expect(json).toContain('"name": "take.webm"')
    expect(json).not.toContain('"origin": "render"')
    expect(Object.keys(entries).some((n) => n.endsWith('.weba'))).toBe(true)
  })

  it('Import audio of an eight-channel take.webm keeps its bytes, mixed down before it is resampled', async () => {
    const h = await openWith(audioOnlyWebm(1))
    ui.host = document.body.lastElementChild as HTMLElement
    resampled.length = 0
    pickNext(new File([new Uint8Array(audioOnlyWebm(8))], 'take.webm'))
    click('toolbar.importAudio')
    await vi.waitFor(() => expect(ui.host.querySelectorAll('.au-track')).toHaveLength(3))
    expect(resampled.length).toBeGreaterThan(0)
    expect(resampled.every((n) => n === 1)).toBe(true)
    const { unzipSync, strFromU8 } = await import('fflate')
    const json = strFromU8(
      unzipSync((await h.save({ format: 'gladaudio' })).bytes)['project.json']!,
    )
    expect(json.match(/"name": "take\.webm"/g)).toHaveLength(2)
  })

  it('an eight-channel attachment is mixed down to the mono project before it is resampled', async () => {
    resampled.length = 0
    const h = await openWith(audioOnlyWebm(8))
    expect(resampled.length).toBeGreaterThan(0)
    expect(resampled.every((n) => n === 1)).toBe(true)
    const saved = await h.save({ format: 'wav' })
    expect(saved.bytes.length).toBeGreaterThan(0)
  })
})
