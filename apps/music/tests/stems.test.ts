// SPDX-License-Identifier: Apache-2.0
// File › Export › Stems (docs/spec/music/interchange.md, Stems); the render Worker is a stand-in
// that answers with short stems, its own side is render-worker-stem.test.ts.
import { unzipSync } from 'fflate'
import { afterEach, expect, it, vi } from 'vitest'
import { flushSync } from 'svelte'
import type { EditorContext, EditorHandle, OfficeFile } from '@gladoffice/platform'
import { serialize } from '@gladoffice/music-core'
import { showToast } from '@gladoffice/ui/toast-bus'
import { mountEditor } from '../src/mount.svelte'
import type { StemRequest } from '../src/render-worker'
import { trackName } from '../src/names'
import { starterScore } from '../src/starter'
import { en } from '../src/strings'
import './setup-select'

vi.mock('@gladoffice/ui/toast-bus', async (original) => ({
  ...(await original<typeof import('@gladoffice/ui/toast-bus')>()),
  showToast: vi.fn(),
}))

const stub = { peak: 0.5, count: 0, hold: false, asked: [] as StemRequest[], ended: 0 }
class StemWorker extends EventTarget {
  onmessage: ((event: MessageEvent) => void) | null = null
  postMessage(request: StemRequest) {
    // the player's and the preview's own Workers stay silent
    if (request.type !== 'stem') return
    stub.asked.push(request)
    const tracks = request.doc.tracks.filter((t) => request.muted || !t.mix.mute)
    const samples = new Float32Array(100).fill(stub.peak)
    const answer = (data: unknown) => this.onmessage?.({ data } as MessageEvent)
    queueMicrotask(() => {
      answer({ progress: 0.5 })
      if (stub.hold) return
      const stem = { left: samples, right: samples.slice(), sampleRate: 44_100, peak: stub.peak }
      answer({
        stem: { ...stem, id: tracks[request.index]!.id, count: stub.count || tracks.length },
      })
    })
  }
  terminate() {
    stub.ended++
  }
}

let handle: EditorHandle | undefined
afterEach(() => {
  handle?.dispose()
  document.body.replaceChildren()
  vi.unstubAllGlobals()
  vi.clearAllMocks()
  Object.assign(stub, { peak: 0.5, count: 0, hold: false, asked: [], ended: 0 })
})

async function dialog() {
  vi.stubGlobal('Worker', StemWorker)
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      disconnect() {}
    },
  )
  vi.stubGlobal('requestAnimationFrame', (run: FrameRequestCallback) => setTimeout(() => run(0), 0))
  const doc = starterScore('Lantern')
  doc.tracks[1]!.mix.mute = true
  const host = document.body.appendChild(document.createElement('div'))
  const exported: OfficeFile[] = []
  const context = {
    file: {
      id: 'source',
      name: 'lantern.gladmusic',
      bytes: serialize(doc),
      mimeType: '',
      lastModified: 1,
    },
    lang: 'en',
    platform: { dialogs: { alert: vi.fn(async () => {}) } } as unknown as EditorContext['platform'],
    onDirty: vi.fn(),
    onTitle: vi.fn(),
    onBusy: vi.fn(),
    request: vi.fn(),
    exportFile: vi.fn(async (file: OfficeFile) => exported.push(file) > 0),
  } satisfies EditorContext
  handle = await mountEditor(host, context)
  flushSync()
  const press = (label: string) => {
    ;[...host.querySelectorAll<HTMLButtonElement>('[role=menuitem]')]
      .find((button) => button.textContent?.trim() === label)!
      .click()
    flushSync()
  }
  host.querySelector<HTMLButtonElement>('.gladoffice-file-menu-trigger')!.click()
  flushSync()
  press('Export')
  press('Stems, one file per track…')
  const box = await vi.waitFor(
    () => {
      flushSync()
      const found = host.querySelector<HTMLElement>('.music-stems')
      expect(found).not.toBeNull()
      return found!
    },
    { timeout: 30_000 },
  )
  const status = () => {
    flushSync()
    return host.querySelector('.music-message')?.textContent?.trim().replace(/\s+/g, ' ') ?? null
  }
  const submit = () => {
    box.querySelector<HTMLButtonElement>('[type=submit]')!.click()
    flushSync()
  }
  return { doc, host, box, context, exported, status, submit }
}

it('Export › Stems asks for the format and writes a ZIP of a file per track', async () => {
  const app = await dialog()
  expect(app.box.textContent).toContain('compressor and limiter are left out')
  app.submit()
  await vi.waitFor(() => expect(app.exported).toHaveLength(1), { timeout: 30_000 })
  expect(app.exported[0]).toMatchObject({
    name: 'lantern-stems.zip',
    mimeType: 'application/zip',
  })
  const files = unzipSync(app.exported[0]!.bytes)
  const heard = app.doc.tracks.filter((t) => !t.mix.mute)
  expect(Object.keys(files)).toEqual(heard.map((t, i) => `0${i + 1} ${trackName(t, en)}.wav`))
  // 16-bit stereo: 100 samples each, at the level the Worker gave
  for (const wav of Object.values(files)) {
    const view = new DataView(wav.buffer, wav.byteOffset)
    expect([view.getUint16(34, true), view.getUint32(40, true)]).toEqual([16, 400])
    expect(view.getInt16(44, true)).toBe(16_384)
  }
  expect(app.context.onBusy).toHaveBeenCalledWith(expect.stringContaining('still running'))
  await vi.waitFor(() => expect(app.status()).toBeNull())
  expect(app.host.querySelector('.music-stems')).toBeNull()
  expect(showToast).not.toHaveBeenCalled()
})

it('the stems of the muted tracks come only when asked for', async () => {
  const app = await dialog()
  app.box.querySelector<HTMLInputElement>('input[type=checkbox]')!.click()
  app.submit()
  await vi.waitFor(() => expect(app.exported).toHaveLength(1), { timeout: 30_000 })
  expect(Object.keys(unzipSync(app.exported[0]!.bytes))).toHaveLength(app.doc.tracks.length)
})

it('Cancel during the stems ends the Worker and writes nothing', async () => {
  const app = await dialog()
  stub.hold = true
  app.submit()
  await vi.waitFor(() => expect(app.status()).toMatch(/^Exporting WAV… \d+%$/), { timeout: 30_000 })
  const ended = stub.ended
  app.host.querySelector<HTMLButtonElement>('.music-status button.music-cancel')!.click()
  await vi.waitFor(() => expect(app.status()).toBeNull())
  expect(stub.ended).toBe(ended + 1)
  expect(stub.asked).toHaveLength(1)
  expect(app.context.exportFile).not.toHaveBeenCalled()
})

it('stems too big for one ZIP are refused after the first', async () => {
  const app = await dialog()
  stub.count = 10_000_000
  app.submit()
  await vi.waitFor(
    () => expect(app.status()).toMatch(/would take about [\d.]+ GB.*MP3.*command line/),
    { timeout: 30_000 },
  )
  expect(stub.asked).toHaveLength(1)
  expect(app.context.exportFile).not.toHaveBeenCalled()
})

it('stems lowered to fit their files say so', async () => {
  const app = await dialog()
  stub.peak = 2
  app.submit()
  await vi.waitFor(() => expect(app.exported).toHaveLength(1), { timeout: 30_000 })
  await vi.waitFor(() =>
    expect(showToast).toHaveBeenCalledExactlyOnceWith(
      'A track was too loud for its file, so all stems are 6 dB quieter.',
      'info',
    ),
  )
  const wav = Object.values(unzipSync(app.exported[0]!.bytes))[0]!
  expect(new DataView(wav.buffer, wav.byteOffset).getInt16(44, true)).toBe(32_767)
})
