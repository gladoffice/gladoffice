// SPDX-License-Identifier: Apache-2.0
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushSync } from 'svelte'
import type { EditorContext, EditorHandle, OfficeFile } from '@gladoffice/platform'
import { writeWav } from '@gladoffice/audio-core'
import { mountEditor } from '../src/index'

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
  }
}

/** a stand-in for Web Audio: buffers, sources and their start calls */
const sources: Record<string, unknown>[] = []
class FakeAudioContext {
  currentTime = 0
  destination = {}
  resume = async () => {}
  close = async () => {}
  createBuffer(channels: number, length: number, sampleRate: number) {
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
      start: (when: number, offset: number) => (source.started = [when, offset]),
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

let handle: EditorHandle | undefined
let host: HTMLElement

async function open(file?: OfficeFile) {
  host = document.body.appendChild(document.createElement('div'))
  const ctx = context(file)
  handle = await mountEditor(host, ctx)
  flushSync()
  return ctx
}

const button = (name: string) =>
  [...host.querySelectorAll<HTMLButtonElement>('button')].find(
    (b) => b.getAttribute('aria-label') === name || b.textContent?.trim() === name,
  )!

beforeEach(() => {
  sources.length = 0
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
  it('the File row has File and Quick access', async () => {
    const ctx = await open()
    expect(host.querySelector('.gladoffice-file-row .gladoffice-file-menu-trigger')).not.toBeNull()
    const quick = host.querySelector('.gladoffice-file-row .gladoffice-quick-access')!
    expect([...quick.querySelectorAll('button')].map((b) => b.getAttribute('aria-label'))).toEqual([
      'Save',
      'Undo',
      'Redo',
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
    expect(handle!.saveFormats!().map((f) => f.id)).toEqual(['wav', 'wav24', 'flac', 'mp3'])
    handle!.dispose()
    document.body.replaceChildren()
    // a browser that encodes Opus and not AAC
    vi.stubGlobal('AudioData', class {})
    vi.stubGlobal('AudioEncoder', {
      isConfigSupported: async (config: AudioEncoderConfig) => ({
        supported: config.codec === 'opus',
      }),
    })
    await open(wavFile())
    expect(handle!.saveFormats!().map((f) => f.id)).toEqual(['wav', 'wav24', 'flac', 'mp3', 'ogg'])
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
    expect(ctx.onPlaying).toHaveBeenCalledWith(true)
    expect(button('Pause')).toBeTruthy()
    button('Stop').click()
    expect(ctx.onPlaying).toHaveBeenLastCalledWith(false)
  })

  it('record adds a track', async () => {
    const stopTrack = vi.fn()
    const recorded = writeWav([new Float32Array(RATE).fill(0.25)], RATE)
    vi.stubGlobal('navigator', {
      ...navigator,
      mediaDevices: {
        getUserMedia: vi.fn(async () => ({ getTracks: () => [{ stop: stopTrack }] })),
      },
    })
    vi.stubGlobal(
      'MediaRecorder',
      class {
        mimeType = 'audio/wav'
        ondataavailable: ((e: { data: Blob }) => void) | null = null
        onstop: (() => void) | null = null
        start() {}
        stop() {
          this.ondataavailable?.({ data: new Blob([recorded.slice()]) })
          this.onstop?.()
        }
      },
    )
    const ctx = await open(wavFile())
    expect(host.querySelectorAll('.au-track')).toHaveLength(1)
    expect(navigator.mediaDevices.getUserMedia).not.toHaveBeenCalled()
    button('Record').click()
    await vi.waitFor(() => expect(host.querySelector('meter')).not.toBeNull())
    expect(navigator.mediaDevices.getUserMedia).toHaveBeenCalledWith({ audio: true })
    button('Stop recording').click()
    await vi.waitFor(() => expect(host.querySelectorAll('.au-track')).toHaveLength(2))
    expect(stopTrack).toHaveBeenCalled()
    expect(host.querySelectorAll('.au-track')[1]!.textContent).toContain('Recording 2')
    expect(ctx.onDirty).toHaveBeenLastCalledWith(true)
    expect(await handle!.undo!()).toBe(true)
    flushSync()
    expect(host.querySelectorAll('.au-track')).toHaveLength(1)
  })
})
