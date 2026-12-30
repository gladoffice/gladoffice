// SPDX-License-Identifier: Apache-2.0
// The Audio editor mounted in jsdom with stand-ins for Web Audio, the decoder and the file
// picker, for the command tests (editor-commands.test.ts, effects-dialog.test.ts).
import { afterEach, beforeEach, expect, vi } from 'vitest'
import { flushSync } from 'svelte'
import type { EditorContext, EditorHandle, OfficeFile } from '@gladoffice/platform'
import { readWav, writeWav } from '@gladoffice/audio-core'
import { mountEditor } from '../src/index'

export const RATE = 8000

export function soundFile(channels: Float32Array[], name = 'voice.wav'): OfficeFile {
  return {
    id: name,
    name,
    bytes: writeWav(channels, RATE, 24),
    mimeType: 'audio/wav',
    lastModified: 1,
  }
}

/** a stereo ramp: each sample says where it came from, so an edit's place can be read back */
export const ramp = (seconds: number) =>
  Float32Array.from({ length: Math.round(seconds * RATE) }, (_, i) => (i % 1000) / 2000 + 0.1)

export const sine = (freq: number, seconds: number, amp = 0.5) =>
  Float32Array.from(
    { length: Math.round(seconds * RATE) },
    (_, i) => amp * Math.sin((2 * Math.PI * freq * i) / RATE),
  )

/** the sources Web Audio was asked to start */
export const sources: Record<string, unknown>[] = []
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
      connect: () => {},
      disconnect: () => {},
      stop: () => (source.stopped = true),
      start: (...args: number[]) => (source.started = args),
    }
    sources.push(source)
    return source
  }
  createGain() {
    return { gain: { value: 1 }, connect: () => {}, disconnect: () => {} }
  }
  createAnalyser() {
    return { fftSize: 1024, getFloatTimeDomainData: (a: Float32Array) => a.fill(0.25) }
  }
  createMediaStreamSource() {
    return { connect: () => {} }
  }
}

/** the browser's decoder: these channels for any file */
export function stubDecoder(channels: Float32Array[], sampleRate = RATE) {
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

/** the next file picker gives this file */
export function pickNext(file: File) {
  vi.spyOn(HTMLInputElement.prototype, 'click').mockImplementationOnce(function (
    this: HTMLInputElement,
  ) {
    Object.defineProperty(this, 'files', { value: [file] })
    this.onchange?.(new Event('change'))
  })
}

export const ui: {
  host: HTMLElement
  handle: EditorHandle | undefined
  ctx: EditorContext
  /** the recorder `stubMicrophone` gave */
  recorder?: { stop(): void }
} = {
  host: undefined!,
  handle: undefined,
  ctx: undefined!,
}

export async function open(file?: OfficeFile, extra: Partial<EditorContext> = {}) {
  ui.host = document.body.appendChild(document.createElement('div'))
  ui.ctx = {
    ...extra,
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
  ui.handle = await mountEditor(ui.host, ui.ctx)
  flushSync()
  return ui.ctx
}

/** every control of this command now in the editor (a track's button is one per track) */
export const controls = <T extends HTMLElement = HTMLButtonElement>(command: string) => [
  ...ui.host.querySelectorAll<T>(`[data-command="${command}"]`),
]

/** the buttons that open the menus a command may live in, in the row's order */
const MENUS = ['menu.edit', 'menu.effects']

/**
 * The control for a command, by its data-command (docs/testing/coverage.md). A command that
 * only lives in a menu is found by opening the menus' own buttons, each by its data-command.
 */
export function button(command: string): HTMLButtonElement | undefined {
  const direct = controls(command)[0]
  if (direct) return direct
  for (const menu of MENUS) {
    const trigger = controls(menu)[0]
    if (!trigger) continue
    if (trigger.getAttribute('aria-expanded') !== 'true') {
      trigger.click()
      flushSync()
    }
    const row = controls(command)[0]
    if (row) return row
  }
  return undefined
}

export function click(command: string) {
  const found = button(command)
  expect(found, command).toBeTruthy()
  found!.click()
  flushSync()
}

/** the name a control carries, for the controls that rename themselves (Play and Pause) */
export const nameOf = (control: HTMLElement | undefined) =>
  control?.getAttribute('aria-label') ?? control?.textContent?.trim()

/** a key pressed on the editor */
export function press(key: string, init: KeyboardEventInit = {}) {
  const at = ui.host.querySelector<HTMLElement>('.au-editor')!
  const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init })
  at.dispatchEvent(event)
  flushSync()
  return event
}

/** a 1:1 view (one frame a pixel from 0), then a drag over frames a to b of track `index` */
export function selectFrames(a: number, b: number, index = 0) {
  press('Home')
  for (let i = 0; i < 20; i++) click('toolbar.zoomIn')
  for (let i = 0; i < 4; i++) click('toolbar.zoomOut')
  const canvas = ui.host.querySelectorAll<HTMLCanvasElement>('canvas.au-wave')[index]!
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

/**
 * Effects › the effect (`effect.<id>`): its dialog, once there (its code loads with the first
 * effect opened, docs/spec/audio.md, Budgets)
 */
export async function effectDialog(command: string): Promise<HTMLElement> {
  click(command)
  // the first dialog of a file loads its module, which takes seconds on a busy computer
  await vi.waitFor(() => expect(ui.host.querySelector('[role="dialog"]')).not.toBeNull(), 10_000)
  flushSync()
  return ui.host.querySelector<HTMLElement>('[role="dialog"]')!
}

/** Effects › the effect (`effect.<id>`), its fields filled in order, then Apply; resolves when it closed */
export async function applyEffect(command: string, values: number[] = []) {
  const dialog = await effectDialog(command)
  const inputs = [
    ...dialog.querySelectorAll<HTMLInputElement>('[data-command^="dialog.effect.param."]'),
  ]
  values.forEach((value, i) => {
    inputs[i]!.value = String(value)
    inputs[i]!.dispatchEvent(new Event('input', { bubbles: true }))
  })
  flushSync()
  click('dialog.effect.apply')
  await expect.poll(() => ui.host.querySelector('[role="dialog"]'), { timeout: 10000 }).toBeNull()
  flushSync()
}

/** the sound as it saves: its channels, read back from a 24-bit WAV */
export async function saved(): Promise<Float32Array[]> {
  const file = await ui.handle!.save({ format: 'wav24' })
  return readWav(file.bytes).channels
}

/**
 * a microphone and a recorder that records a second of sound, or these bytes; the tracks'
 * stop
 */
export function stubMicrophone(
  take: Uint8Array = writeWav([new Float32Array(RATE).fill(0.25)], RATE),
) {
  const stopTrack = vi.fn()
  vi.stubGlobal('navigator', {
    ...navigator,
    mediaDevices: {
      getUserMedia: vi.fn(async () => ({ getTracks: () => [{ stop: stopTrack }] })),
    },
  })
  vi.stubGlobal(
    'MediaRecorder',
    class {
      constructor() {
        ui.recorder = this
      }
      state = 'inactive'
      mimeType = 'audio/wav'
      ondataavailable: ((e: { data: Blob }) => void) | null = null
      onstop: (() => void) | null = null
      start() {
        this.state = 'recording'
      }
      stop() {
        if (this.state === 'inactive') return
        this.state = 'inactive'
        this.ondataavailable?.({ data: new Blob([take.slice()]) })
        this.onstop?.()
      }
    },
  )
  return stopTrack
}

/** the length the transport shows */
export const shownLength = () => ui.host.querySelector('[aria-label="Playback"]')!.textContent

export function setup() {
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
    ui.handle?.dispose()
    ui.handle = undefined
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
    document.body.replaceChildren()
  })
}
