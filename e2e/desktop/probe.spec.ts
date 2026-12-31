// SPDX-License-Identifier: Apache-2.0
// Step 1's probe (docs/spec/desktop-electron.md, Migration, Step 1 probe): the app scheme
// loads code as the web host does, the page is isolated and holds no Node, and what Chromium
// in Electron decodes and encodes. Measurements that decide later steps (the H.264 encoder on
// Linux, WebGPU, local fonts) are recorded, not asserted, in GLADOFFICE_PROBE_OUT.
import { execFileSync } from 'node:child_process'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test } from '@playwright/test'
import { editor, repoRoot as repo } from '../web/helpers'
import { closeUpdateQuestion } from './desktop-helpers'
import { launchApp, type Launched } from './electron'

const dist = process.env.GLADOFFICE_DIST ?? join(repo, 'dist')
const contentDist = process.env.GLADOFFICE_CONTENT_DIST ?? join(repo, 'dist-usercontent')
const CLIP = join(repo, 'e2e/fixtures/conversion-matrix/viewers/clip.mp4')

test.describe.configure({ mode: 'serial' })

let launched: Launched
const results: Record<string, unknown> = {}

test.beforeAll(async () => {
  launched = await launchApp()
  // the page must register no service worker in the desktop app: any attempt is recorded
  await launched.app.context().addInitScript(() => {
    const container = globalThis.ServiceWorkerContainer?.prototype
    if (container)
      container.register = () => {
        ;(window as { probeWorkerRegistered?: boolean }).probeWorkerRegistered = true
        return new Promise(() => {})
      }
  })
  await launched.page.reload()
  await expect(launched.page.locator('.create-card.image')).toBeVisible()
  await closeUpdateQuestion(launched.page)
  results.userAgent = await launched.page.evaluate(() => navigator.userAgent)
})

test.afterAll(async () => {
  if (process.env.GLADOFFICE_PROBE_OUT)
    await writeFile(process.env.GLADOFFICE_PROBE_OUT, `${JSON.stringify(results, null, 2)}\n`)
  await launched?.close()
})

/** a file input on the page holding `path`, as the user picked it: its File carries the path */
async function pickedFile(path: string): Promise<void> {
  const { page } = launched
  await page.evaluate(() => {
    const input = document.createElement('input')
    input.type = 'file'
    input.id = 'probe-file'
    input.hidden = true
    document.body.append(input)
  })
  await page.setInputFiles('#probe-file', path)
}

test('the app page is cross-origin isolated and starts a module worker', async () => {
  // not `formats.worker-modules-*.js`, the modules it imports, which answer nothing: Windows
  // lists that file first
  const worker = readdirSync(join(dist, 'assets')).find((name) =>
    /^formats\.worker-(?!modules-).*\.js$/.test(name),
  )
  const found = await launched.page.evaluate(async (script) => {
    const started = new Worker(`/assets/${script}`, { type: 'module' })
    // an unknown request: any answer means the module and its imports loaded
    const answer = await new Promise<string>((done) => {
      started.onmessage = (event) => done(`message ${JSON.stringify(event.data).slice(0, 80)}`)
      started.onerror = (event) => done(`error ${event.message}`)
      started.postMessage({ id: 1, request: { op: 'probe' } })
      setTimeout(() => done('timeout'), 15_000)
    })
    started.terminate()
    return {
      origin: location.origin,
      crossOriginIsolated,
      sharedArrayBuffer: typeof SharedArrayBuffer === 'function',
      moduleWorker: answer,
    }
  }, worker!)
  Object.assign(results, found)
  expect(found.origin).toBe('app://gladoffice')
  expect(found.crossOriginIsolated).toBe(true)
  expect(found.sharedArrayBuffer).toBe(true)
  expect(found.moduleWorker).toMatch(/^message /)
})

test('a missing chunk answers 404 with the scripts’ headers, the app page answers a query', async () => {
  const found = await launched.page.evaluate(async () => {
    const missing = await fetch('/assets/missing-0000.js')
    const page = await fetch('/?release=probe')
    return {
      missing: missing.status,
      coep: missing.headers.get('cross-origin-embedder-policy'),
      page: page.status,
      pageType: page.headers.get('content-type'),
    }
  })
  expect(found).toEqual({
    missing: 404,
    coep: 'require-corp',
    page: 200,
    pageType: 'text/html; charset=utf-8',
  })
})

test('the page has no ipcRenderer, require or process', async () => {
  const found = await launched.page.evaluate(() => ({
    require: typeof (window as { require?: unknown }).require,
    process: typeof (window as { process?: unknown }).process,
    ipcRenderer: typeof (window as { ipcRenderer?: unknown }).ipcRenderer,
    desktop: Object.keys((window as { gladofficeDesktop?: object }).gladofficeDesktop ?? {}).sort(),
  }))
  expect(found).toEqual({
    require: 'undefined',
    process: 'undefined',
    ipcRenderer: 'undefined',
    desktop: ['computePort', 'invoke', 'on', 'pathOf', 'spelling'],
  })
  const maximized = await launched.page.evaluate(() =>
    (
      window as unknown as { gladofficeDesktop: { invoke(c: string): Promise<unknown> } }
    ).gladofficeDesktop.invoke('window_is_maximized'),
  )
  expect(typeof maximized).toBe('boolean')
  await expect(
    launched.page.evaluate(() =>
      (
        window as unknown as { gladofficeDesktop: { invoke(c: string): Promise<unknown> } }
      ).gladofficeDesktop.invoke('no_such_command'),
    ),
  ).rejects.toThrow(/Unknown command/)
})

test('the page knows it is the desktop app: no service worker, its window buttons, a command and an event through the platform', async () => {
  const { page } = launched
  expect(
    await page.evaluate(
      () => (window as { probeWorkerRegistered?: boolean }).probeWorkerRegistered,
    ),
  ).toBeUndefined()
  const buttons = page.locator('.window-controls .window-control')
  await expect(buttons).toHaveCount(process.platform === 'linux' ? 3 : 0)
  test.skip(process.platform === 'darwin', 'macOS keeps the system’s traffic lights')
  // the event as the main process sends it, heard through the preload
  await page.evaluate(() => {
    type Desktop = { on(event: string, listener: (payload: unknown) => void): () => void }
    const desktop = (window as unknown as { gladofficeDesktop: Desktop }).gladofficeDesktop
    const heard: unknown[] = ((window as { probeMaximized?: unknown[] }).probeMaximized = [])
    desktop.on('window-maximized', (maximized) => heard.push(maximized))
  })
  const heard = () => page.evaluate(() => (window as { probeMaximized?: unknown[] }).probeMaximized)
  if (process.platform === 'win32') {
    // the system's own button, which the page cannot press
    await launched.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.maximize())
    await expect.poll(heard).toContain(true)
    await launched.app.evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows()[0]!.unmaximize(),
    )
    await expect.poll(heard).toContain(false)
    return
  }
  // Maximize: the platform's `window_toggle_maximize`, then its `window_is_maximized` round trip
  await page.getByRole('button', { name: 'Maximize' }).click()
  await expect(page.getByRole('button', { name: 'Restore' })).toBeVisible()
  expect(await heard()).toContain(true)
  // headless, a maximised window's buttons fall outside the page's viewport: restore it from
  // the main process for the tests that follow
  await launched.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.unmaximize())
  await expect(page.getByRole('button', { name: 'Maximize' })).toBeVisible()
})

test('on Windows the system draws the window buttons, and Maximize answers as one, which snap layouts need', async () => {
  test.skip(process.platform !== 'win32', 'the page draws them on Linux, macOS has its own')
  const { app, page } = launched
  await expect(page.locator('html')).toHaveAttribute('data-title-bar-overlay', '')
  const bar = await page.evaluate(() => {
    const overlay = (
      navigator as unknown as {
        windowControlsOverlay: { visible: boolean; getTitlebarAreaRect(): DOMRect }
      }
    ).windowControlsOverlay
    const { x, width, height } = overlay.getTitlebarAreaRect()
    const tools = document.querySelector('.shell-tools')!.getBoundingClientRect()
    return { visible: overlay.visible, end: x + width, height, tools: tools.right, all: innerWidth }
  })
  expect(bar.visible).toBe(true)
  expect(bar.height).toBe(44)
  expect(bar.tools).toBeLessThanOrEqual(bar.end)
  // the middle of the second of the three buttons, asked as Windows asks: WM_NCHITTEST
  const { handle, x, y } = await app.evaluate(
    ({ BrowserWindow, screen }, middle) => {
      const window = BrowserWindow.getAllWindows()[0]!
      const inside = window.getContentBounds()
      const point = screen.dipToScreenPoint({ x: Math.round(inside.x + middle), y: inside.y + 22 })
      return { handle: String(window.getNativeWindowHandle().readBigUInt64LE()), ...point }
    },
    (bar.end + bar.all) / 2,
  )
  const place = ((y & 0xffff) << 16) | (x & 0xffff)
  const answer = execFileSync(
    'powershell',
    [
      '-NoProfile',
      '-Command',
      `Add-Type -Namespace Win -Name Api -MemberDefinition '[DllImport("user32.dll")] public static extern IntPtr SendMessage(IntPtr window, uint message, IntPtr w, IntPtr l);'; [Win.Api]::SendMessage([IntPtr]${handle}, 0x84, [IntPtr]0, [IntPtr]${place}).ToInt64()`,
    ],
    { encoding: 'utf8' },
  )
  const HTMAXBUTTON = '9'
  expect(answer.trim()).toBe(HTMAXBUTTON)
})

test('a content page loads in a frame of the content origin and says it is ready', async () => {
  const pages = JSON.parse(
    readFileSync(join(contentDist, 'desktop-headers.json'), 'utf8'),
  ) as object
  const show = Object.keys(pages).find((name) => name.startsWith('show.'))!
  const ready = await launched.page.evaluate(async (name) => {
    const frame = document.createElement('iframe')
    frame.sandbox.add('allow-scripts')
    frame.src = `gladoffice-content://localhost/${name}`
    const answer = new Promise<unknown>((done) => {
      addEventListener('message', (event) => {
        if (event.source === frame.contentWindow) done((event.data as { type?: string }).type)
      })
      setTimeout(() => done('timeout'), 10_000)
    })
    document.body.append(frame)
    const type = await answer
    frame.remove()
    return type
  }, show)
  expect(ready).toBe('gladoffice-content-ready')
})

test('an H.264 clip with AAC sound plays, from a picked file and over the app scheme', async () => {
  await pickedFile(CLIP)
  const play = async (source: 'picked' | string) =>
    launched.page.evaluate(async (from) => {
      const input = document.querySelector<HTMLInputElement>('#probe-file')!
      const video = document.createElement('video')
      video.muted = true
      video.src = from === 'picked' ? URL.createObjectURL(input.files![0]!) : from
      document.body.append(video)
      try {
        await video.play()
        await new Promise<void>((done, fail) => {
          const started = performance.now()
          const tick = () =>
            video.currentTime > 0.3
              ? done()
              : performance.now() - started > 15_000
                ? fail(new Error(`stuck at ${video.currentTime}`))
                : setTimeout(tick, 50)
          tick()
        })
        return {
          width: video.videoWidth,
          height: video.videoHeight,
          played: video.currentTime > 0.3,
        }
      } catch (error) {
        return { error: String(error) }
      } finally {
        video.remove()
      }
    }, source)
  const picked = await play('picked')
  results.h264Playback = picked
  expect(picked).toEqual({ width: 160, height: 120, played: true })
  const sound = await launched.page.evaluate(async () => {
    const input = document.querySelector<HTMLInputElement>('#probe-file')!
    const context = new OfflineAudioContext(2, 48_000, 48_000)
    const audio = await context.decodeAudioData(await input.files![0]!.arrayBuffer())
    return { duration: Math.round(audio.duration * 10) / 10, channels: audio.numberOfChannels }
  })
  results.aacDecode = sound
  expect(sound.duration).toBeGreaterThan(0)
  // a template's clip over app://, which seeks with byte ranges
  // the desktop build (`app-web.mjs --desktop`) carries no templates: they load from the site
  const motion = join(dist, 'templates/motion')
  const clip = existsSync(motion)
    ? readdirSync(motion).find((name) => name.endsWith('.mp4'))
    : undefined
  if (clip) {
    const served = await play(`/templates/motion/${clip}`)
    results.appSchemePlayback = served
    expect(served).toMatchObject({ played: true })
    const range = await launched.page.evaluate(
      async (path) => (await fetch(path, { headers: { Range: 'bytes=0-99' } })).status,
      `/templates/motion/${clip}`,
    )
    expect(range).toBe(206)
  }
  const large = process.env.GLADOFFICE_PROBE_CLIP
  if (large && existsSync(large)) {
    await launched.page.locator('#probe-file').evaluate((node) => node.remove())
    await pickedFile(large)
    results.largeClipPlayback = await play('picked')
  }
  await launched.page.locator('#probe-file').evaluate((node) => node.remove())
})

test('probe: WebCodecs encoders, WebGPU and local fonts', async () => {
  const { page } = launched
  results.codecs = await page.evaluate(async () => {
    const video: Record<string, unknown> = {}
    // Baseline, Main and High at level 4.0, the lowest that holds 1080p30
    for (const codec of ['avc1.420028', 'avc1.4d0028', 'avc1.640028'])
      for (const hardwareAcceleration of [
        'no-preference',
        'prefer-software',
        'prefer-hardware',
      ] as const) {
        const config = {
          codec,
          width: 1920,
          height: 1080,
          bitrate: 8_000_000,
          framerate: 30,
          hardwareAcceleration,
        }
        const { supported } = await VideoEncoder.isConfigSupported(config)
        let encoded = 'not tried'
        if (supported) {
          const chunks: number[] = []
          let failure = ''
          const encoder = new VideoEncoder({
            output: (chunk) => chunks.push(chunk.byteLength),
            error: (error) => (failure = error.message),
          })
          try {
            encoder.configure(config)
            const canvas = new OffscreenCanvas(1920, 1080)
            const draw = canvas.getContext('2d')!
            for (let i = 0; i < 10; i++) {
              draw.fillStyle = `hsl(${i * 36} 80% 50%)`
              draw.fillRect(0, 0, 1920, 1080)
              const frame = new VideoFrame(canvas, { timestamp: (i * 1_000_000) / 30 })
              encoder.encode(frame, { keyFrame: i === 0 })
              frame.close()
            }
            await encoder.flush()
            encoded = failure || `${chunks.length} chunks`
          } catch (error) {
            encoded = failure || String(error)
          }
          encoder.close()
        }
        video[`${codec} ${hardwareAcceleration}`] = { supported, encoded }
      }
    const audio: Record<string, unknown> = {}
    for (const codec of ['mp4a.40.2', 'opus']) {
      const config = { codec, sampleRate: 48_000, numberOfChannels: 2, bitrate: 128_000 }
      const { supported } = await AudioEncoder.isConfigSupported(config)
      let encoded = 'not tried'
      if (supported) {
        const chunks: number[] = []
        let failure = ''
        const encoder = new AudioEncoder({
          output: (chunk) => chunks.push(chunk.byteLength),
          error: (error) => (failure = error.message),
        })
        try {
          encoder.configure(config)
          const samples = new Float32Array(48_000 * 2)
          for (let i = 0; i < samples.length; i++) samples[i] = Math.sin(i / 20) * 0.3
          encoder.encode(
            new AudioData({
              format: 'f32',
              sampleRate: 48_000,
              numberOfChannels: 2,
              numberOfFrames: 48_000,
              timestamp: 0,
              data: samples,
            }),
          )
          await encoder.flush()
          encoded = failure || `${chunks.length} chunks`
        } catch (error) {
          encoded = failure || String(error)
        }
        encoder.close()
      }
      audio[codec] = { supported, encoded }
    }
    const decode = {
      avc1: (await VideoDecoder.isConfigSupported({ codec: 'avc1.640028' })).supported,
      mp4a: (
        await AudioDecoder.isConfigSupported({
          codec: 'mp4a.40.2',
          sampleRate: 48_000,
          numberOfChannels: 2,
        })
      ).supported,
      canPlayMp4: document
        .createElement('video')
        .canPlayType('video/mp4; codecs="avc1.640028, mp4a.40.2"'),
    }
    return { videoEncoder: video, audioEncoder: audio, decode }
  })
  // what the GPU process offers: hardware video encoding, WebGPU on hardware or software
  results.gpuFeatureStatus = await launched.app.evaluate(({ app }) => app.getGPUFeatureStatus())
  results.webgpu = await page.evaluate(async () => {
    const gpu = (
      navigator as { gpu?: { requestAdapter(): Promise<{ info?: Record<string, string> } | null> } }
    ).gpu
    if (!gpu) return 'no navigator.gpu'
    const adapter = await gpu.requestAdapter()
    return adapter
      ? {
          vendor: adapter.info?.vendor,
          architecture: adapter.info?.architecture,
          description: adapter.info?.description,
        }
      : 'no adapter'
  })
  // Local Font Access asks for a user's gesture: a click first
  await page.mouse.click(640, 700)
  results.localFonts = await page.evaluate(async () => {
    const query = (window as { queryLocalFonts?: () => Promise<{ family: string }[]> })
      .queryLocalFonts
    if (!query) return 'no queryLocalFonts'
    try {
      const fonts = await query()
      return { faces: fonts.length, families: new Set(fonts.map((font) => font.family)).size }
    } catch (error) {
      return String(error)
    }
  })
})

test('a dropped File carries its path through the preload, a built one none', async () => {
  await pickedFile(CLIP)
  const found = await launched.page.evaluate(() => {
    type Desktop = { pathOf(file: File): string }
    const desktop = (window as unknown as { gladofficeDesktop: Desktop }).gladofficeDesktop
    const file = document.querySelector<HTMLInputElement>('#probe-file')!.files![0]!
    // a detached target: Home's own drop handler must not open the file
    const target = document.createElement('div')
    let dropped = ''
    target.addEventListener('drop', (event) => {
      dropped = desktop.pathOf(event.dataTransfer!.files[0]!)
    })
    const transfer = new DataTransfer()
    transfer.items.add(file)
    target.dispatchEvent(new DragEvent('drop', { dataTransfer: transfer }))
    return { dropped, built: desktop.pathOf(new File(['x'], 'made.txt')) }
  })
  await launched.page.locator('#probe-file').evaluate((node) => node.remove())
  results.dropPath = found
  expect(found).toEqual({ dropped: CLIP, built: '' })
})

test('a picture over 4 MP opens through the format worker', async () => {
  const { page } = launched
  let photo = process.env.GLADOFFICE_PROBE_PHOTO
  if (!photo || !existsSync(photo)) {
    // 3000 × 2000 (6 MP), made by the page itself
    const bytes = await page.evaluate(async () => {
      const canvas = new OffscreenCanvas(3000, 2000)
      const draw = canvas.getContext('2d')!
      draw.fillStyle = '#3366cc'
      draw.fillRect(0, 0, 3000, 2000)
      const blob = await canvas.convertToBlob({ type: 'image/jpeg', quality: 0.9 })
      return [...new Uint8Array(await blob.arrayBuffer())]
    })
    photo = join(tmpdir(), `gladoffice-probe-${process.pid}.jpg`)
    await writeFile(photo, Buffer.from(bytes))
  }
  const failures: string[] = []
  page.on('pageerror', (error) => failures.push(error.message))
  // the workers the page starts, by their script
  await page.evaluate(() => {
    const Original = window.Worker
    const started: string[] = ((window as { probeWorkers?: string[] }).probeWorkers = [])
    window.Worker = class extends Original {
      constructor(url: string | URL, options?: WorkerOptions) {
        super(url, options)
        started.push(String(url).replace(/^.*\/assets\//, ''))
      }
    }
  })
  // dropped, as the app's Open asks the main process for its dialog (migration step 4)
  await pickedFile(photo)
  const started = Date.now()
  await page.evaluate(() => {
    const transfer = new DataTransfer()
    transfer.items.add(document.querySelector<HTMLInputElement>('#probe-file')!.files![0]!)
    document.body.dispatchEvent(
      new DragEvent('drop', { dataTransfer: transfer, bubbles: true, cancelable: true }),
    )
  })
  await page.locator('#probe-file').evaluate((node) => node.remove())
  const name = photo.replace(/^.*[\\/]/, '').replace(/\.jpg$/, '')
  await expect(page.locator('.tab[aria-selected="true"]')).toContainText(name, { timeout: 60_000 })
  const opened = await editor(page, 'image')
  await expect(opened.locator('[data-pe-layer]')).toHaveCount(1)
  const workers = await page.evaluate(() => (window as { probeWorkers?: string[] }).probeWorkers!)
  results.largePicture = {
    file: photo,
    openMs: Date.now() - started,
    workers,
    pageErrors: failures,
  }
  expect(failures).toEqual([])
  expect(workers.some((url) => url.startsWith('formats.worker'))).toBe(true)
})
