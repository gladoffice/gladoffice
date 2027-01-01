// SPDX-License-Identifier: Apache-2.0
// What the package's own native libraries do in the app (docs/spec/native-compute.md, In the
// packaged app): the capability probe, Remove Background, Smart Upscale and Smart Denoise on
// ONNX Runtime and on WebAssembly when a provider fails, Tesseract with a cache folder whose
// name is not ASCII, and LibreOffice left alone off Linux. Playwright cannot drive a packaged
// app, so the development build loads the addon and the libraries from the package's resources
// folder, GLADOFFICE_PACKAGED_RESOURCES (one with only `onnxruntime/` and `tesseract/` takes
// the development addon). Skips without it.
import { execFileSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { chmod, mkdir, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { delimiter, join, resolve } from 'node:path'
import { expect, test, type Locator, type Page } from '@playwright/test'
import { PACKED_ADDON } from '../../apps/desktop/electron/layout'
import { noisyTga, openSmartDenoise, roughness } from '../web/denoise-helpers'
import { dropTextPicture, editor } from '../web/helpers'
import { serveDenoise } from './denoise-site'
import { homeReady } from './desktop-helpers'
import { launchApp, type Launched } from './electron'

const resources = process.env.GLADOFFICE_PACKAGED_RESOURCES
  ? resolve(process.env.GLADOFFICE_PACKAGED_RESOURCES)
  : ''
const SLOW = 240_000

test.setTimeout(300_000)
test.beforeEach(() => {
  test.skip(!resources, 'GLADOFFICE_PACKAGED_RESOURCES names no package’s resources folder')
})

/**
 * What stands between the page and the compute process: nothing (`real`); the runtime's CPU
 * provider under a GPU's name (`cpu as gpu`), as the page asks for a GPU or nothing and CI's
 * machines have none; that, with each run refused by the runtime (`run fails`); or no provider
 * that opens the model (`load fails`).
 */
type Mode = 'real' | 'cpu as gpu' | 'load fails' | 'run fails'
type Call = { command: string; langs?: string[]; provider?: string; error?: string }
type Caps = {
  onnx: { providers: string[] } | null
  ocr: { library: string } | null
  libreoffice: { path: string; version: string } | null
}
type Noted = { nativeCalls: Call[]; nativeCaps?: Caps }
const GPUS = ['cuda', 'directml', 'coreml']

/** Notes the page's native calls, and changes them as `mode` says, on the port itself. */
function tapNative(mode: Mode): void {
  type Meta = { langs?: string[]; providers?: string[]; inputs?: { name: string }[] }
  type Answer = { id: number; bytes?: ArrayBuffer; value?: Caps; error?: unknown }
  const noted = window as unknown as Noted
  noted.nativeCalls = []
  // before the page's own listener, which starts the port
  window.addEventListener('message', (event) => {
    const port = event.ports[0]
    if (!(event.data as { gladofficeComputePort?: string })?.gladofficeComputePort || !port) return
    const waiting = new Map<number, Call>()
    const post = port.postMessage.bind(port) as (message: unknown) => void
    port.postMessage = (message: { id: number; command: string; meta?: Meta | null }) => {
      const { id, command, meta } = message
      const call: Call = { command, ...(meta?.langs && { langs: meta.langs }) }
      noted.nativeCalls.push(call)
      waiting.set(id, call)
      if (mode !== 'real' && command === 'native_onnx_load')
        meta!.providers = [mode === 'load fails' ? 'none' : 'cpu']
      if (mode === 'run fails' && command === 'native_onnx_run')
        meta!.inputs![0]!.name = 'no such input'
      post(message)
    }
    port.addEventListener('message', (answer) => {
      const data = answer.data as Answer
      const call = waiting.get(data.id)
      if (!call) return
      waiting.delete(data.id)
      let changed: Answer | undefined
      if (data.error !== undefined) call.error = String(data.error)
      else if (call.command === 'native_caps') {
        noted.nativeCaps = data.value
        const providers = ['directml', 'cpu']
        changed = { ...data, value: { ...data.value!, onnx: { ...data.value!.onnx, providers } } }
      } else if (call.command === 'native_onnx_load') {
        const loaded = JSON.parse(new TextDecoder().decode(data.bytes)) as { provider: string }
        call.provider = loaded.provider
        const named = JSON.stringify({ ...loaded, provider: 'directml' })
        changed = { ...data, bytes: new TextEncoder().encode(named).buffer }
      }
      if (mode === 'real' || !changed) return
      answer.stopImmediatePropagation()
      port.dispatchEvent(new MessageEvent('message', { data: changed }))
    })
  })
}

const callsOf = async (page: Page, command: string): Promise<Call[]> =>
  (await page.evaluate(() => (window as unknown as Noted).nativeCalls)).filter(
    (call) => call.command === command,
  )

/** the app on the package's libraries, its page's native calls noted */
async function launchNative(
  mode: Mode,
  env: Record<string, string> = {},
  userData?: string,
): Promise<Launched> {
  const addon = join(resources, ...PACKED_ADDON)
  if (existsSync(join(resources, 'app.asar')) && !existsSync(addon))
    throw new Error(`the package has no addon at ${addon}`)
  const launched = await launchApp([], [], userData, {
    GLADOFFICE_NATIVE_RESOURCES: resources,
    ...(existsSync(addon) && { GLADOFFICE_ADDON: addon }),
    ...env,
  })
  await launched.app.context().addInitScript(tapNative, mode)
  await launched.page.reload()
  await homeReady(launched.page)
  return launched
}

/** the probe's answer, asked on a port of the test's own */
async function capsOf(page: Page): Promise<Caps> {
  return page.evaluate(async () => {
    const request = 'native-spec'
    const taken = new Promise<MessagePort>((done) =>
      window.addEventListener('message', (event) => {
        const data = event.data as { gladofficeComputePort?: string } | null
        if (data?.gladofficeComputePort === request) done(event.ports[0]!)
      }),
    )
    type Desktop = { computePort(request: string): Promise<void> }
    await (window as unknown as { gladofficeDesktop: Desktop }).gladofficeDesktop.computePort(
      request,
    )
    const port = await taken
    const answered = new Promise((done) => (port.onmessage = done))
    port.postMessage({ id: 1, command: 'native_caps' })
    await answered
    return (window as unknown as Noted).nativeCaps!
  })
}

/** a blue disc on white, 24-bit TGA (top row first): a subject to cut out and edges to upscale */
function discTga(width: number, height: number): Buffer {
  const file = Buffer.alloc(18 + width * height * 3, 255)
  file.fill(0, 0, 18)
  file[2] = 2
  file.writeUInt16LE(width, 12)
  file.writeUInt16LE(height, 14)
  file[16] = 24
  file[17] = 0x20
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++)
      if (Math.hypot(x - width / 2, y - height / 2) < height / 3)
        file.set([170, 60, 40], 18 + (y * width + x) * 3)
  return file
}

const history = (root: Locator) => root.locator('[data-pe-panel="history"]').getByRole('button')

/**
 * The picture at 100 %: a small one opens zoomed in as far as the window has room, with the
 * pixel grid drawn over it at 800 %, so its colours on the canvas depended on the screen.
 */
async function actualSize(page: Page, root: Locator): Promise<void> {
  const percent = root.locator('.pe-status [data-zoom-percent]')
  // pressed again if the update question, which takes the keys, had just opened
  await expect(async () => {
    await page.keyboard.press('ControlOrMeta+Alt+Digit1')
    await expect(percent).toHaveText('100%', { timeout: 2000 })
  }).toPass({ timeout: 60_000 })
}

/**
 * The picture as the canvas shows it (around it the canvas is transparent): the
 * darkest value in a square at its left edge (255 on white; where the picture is transparent
 * the canvas draws a white and grey checkerboard) and how blue its middle is.
 */
const look = (root: Locator) =>
  root.locator('[data-pe-canvas]').evaluate((node) => {
    const { width, height } = node as HTMLCanvasElement
    const draw = (node as HTMLCanvasElement).getContext('2d')!
    const y = height >> 1
    const row = draw.getImageData(0, y, width, 1).data
    let left = 0
    while (left < width && row[left * 4 + 3] !== 255) left++
    const size = 16 * devicePixelRatio
    const edge = draw.getImageData(left + 1, y - size / 2, size, size).data
    const middle = (width >> 1) * 4
    return { edge: Math.min(...edge), blue: row[middle + 2]! - row[middle]! }
  })

type Feature = { picture: Buffer; run(root: Locator): Promise<void> }
const FEATURES: Record<string, Feature> = {
  'Remove Background': {
    picture: discTga(96, 72),
    async run(root) {
      await expect.poll(() => look(root)).toEqual({ edge: 255, blue: 130 })
      await root.locator('[data-pe-image-menu]').click()
      await root.locator('[data-pe-remove-background]').click()
      const apply = root.locator('[data-cutout-apply]')
      await expect(apply).toBeEnabled({ timeout: SLOW })
      await apply.click()
      await expect(history(root)).toHaveCount(2, { timeout: SLOW })
      // the background is the checkerboard now, the disc is still there
      await expect.poll(async () => (await look(root)).edge).toBeLessThan(230)
      expect((await look(root)).blue).toBeGreaterThan(60)
    },
  },
  'Smart Upscale': {
    picture: discTga(64, 48),
    async run(root) {
      await root.locator('[data-pe-image-menu]').click()
      await root.getByRole('menuitem', { name: 'Smart Upscale & Enhance…' }).click()
      const apply = root.locator('[data-upscale-apply]')
      await expect(apply).toBeEnabled({ timeout: SLOW })
      await apply.click()
      await expect(root.locator('.pe-status')).toContainText('128 × 96', { timeout: SLOW })
      await expect.poll(async () => (await look(root)).edge).toBeGreaterThan(235)
      expect((await look(root)).blue).toBeGreaterThan(60)
    },
  },
  'Smart Denoise': {
    picture: noisyTga(),
    async run(root) {
      const canvas = root.locator('[data-pe-canvas]')
      await expect.poll(() => roughness(canvas)).toBeGreaterThan(0)
      const noisy = await roughness(canvas)
      const dialog = await openSmartDenoise(root)
      expect(dialog, 'the desktop build has the denoise pack').not.toBeNull()
      const apply = dialog!.locator('[data-upscale-apply]')
      await expect(apply).toBeEnabled({ timeout: SLOW })
      await apply.click()
      await expect(history(root)).toHaveText(['Open', 'Smart Denoise'], { timeout: SLOW })
      await expect.poll(() => roughness(canvas)).toBeLessThan(noisy / 2)
    },
  },
}

/**
 * `name` on its picture in a new app; answers the native loads and runs it made, and the
 * WebAssembly runtimes the page asked for: it falls back without a word when it rejects an answer
 */
async function runFeature(
  name: string,
  mode: Mode,
): Promise<{ loads: Call[]; runs: Call[]; wasm: string[] }> {
  const site = name === 'Smart Denoise' ? await serveDenoise() : null
  if (typeof site === 'string') {
    if (process.env.CI) throw new Error(site)
    test.skip(true, site)
  }
  const env = site && typeof site === 'object' ? site.env : {}
  const folder = await realpath(await mkdtemp(join(tmpdir(), 'gladoffice-native-')))
  let launched: Launched | undefined
  try {
    launched = await launchNative(mode, env)
    const { app, page } = launched
    if (mode === 'real') {
      const providers = (await capsOf(page)).onnx?.providers ?? []
      test.skip(
        !providers.some((provider) => GPUS.includes(provider)),
        `ONNX Runtime lists only ${providers.join(', ') || 'nothing'}: the page never calls it`,
      )
    }
    const wasm: string[] = []
    page.on('request', (request) => {
      if (/ort-wasm-simd-threaded[^/]*\.wasm/.test(request.url())) wasm.push(request.url())
    })
    const path = join(folder, 'picture.tga')
    await writeFile(path, FEATURES[name]!.picture)
    // as the system hands a file to the running app
    await app.evaluate(
      ({ app: main }, file) =>
        void main.emit('open-file', { preventDefault: () => undefined }, file),
      path,
    )
    await expect(page.locator('.tab[aria-selected="true"]')).toContainText('picture')
    const root = await editor(page, 'image')
    await expect(history(root)).toHaveText(['Open'])
    await actualSize(page, root)
    await FEATURES[name]!.run(root)
    return {
      loads: await callsOf(page, 'native_onnx_load'),
      runs: await callsOf(page, 'native_onnx_run'),
      wasm,
    }
  } finally {
    await launched?.close()
    if (site && typeof site === 'object') site.close()
    await rm(folder, { recursive: true, force: true })
  }
}

test('the probe lists what the package’s libraries give on this system', async () => {
  const launched = await launchNative('real')
  try {
    const caps = await capsOf(launched.page)
    console.log(`native_caps: ${JSON.stringify(caps)}`)
    const providers = caps.onnx?.providers
    if (process.platform === 'win32') {
      // Windows' own copy, as the package ships none
      const directml = existsSync(join(process.env.SystemRoot!, 'System32', 'DirectML.dll'))
      expect(providers).toEqual(directml ? ['directml', 'cpu'] : ['cpu'])
    }
    // ONNX Runtime has no build for Intel Macs: the models run in WebAssembly there
    else if (process.platform === 'darwin' && process.arch === 'x64') expect(caps.onnx).toBeNull()
    // the package has the CPU build: no CUDA, whatever the machine has, and no Core ML
    else expect(providers).toEqual(['cpu'])
    expect(caps.ocr?.library).toBe('bundled')
  } finally {
    await launched.close()
  }
})

for (const name of Object.keys(FEATURES)) {
  test(`${name} runs in the native ONNX Runtime`, async () => {
    const { loads, runs, wasm } = await runFeature(name, 'cpu as gpu')
    expect(loads).toEqual([{ command: 'native_onnx_load', provider: 'cpu' }])
    expect(runs.length).toBeGreaterThan(0)
    expect(runs.filter((run) => run.error)).toEqual([])
    expect(wasm).toEqual([])
  })

  test(`${name} finishes on WebAssembly when a native run fails`, async () => {
    const { loads, runs, wasm } = await runFeature(name, 'run fails')
    expect(loads).toEqual([{ command: 'native_onnx_load', provider: 'cpu' }])
    // one refusal, then the web path for good
    expect(runs).toEqual([{ command: 'native_onnx_run', error: expect.any(String) }])
    // the control: the page's request for the runtime is seen
    expect(wasm.length).toBeGreaterThan(0)
  })

  test(`${name} runs on WebAssembly when no provider opens the model`, async () => {
    const { loads, runs } = await runFeature(name, 'load fails')
    expect(loads).toEqual([{ command: 'native_onnx_load', error: expect.any(String) }])
    expect(runs).toEqual([])
  })

  // on a machine with a GPU the model runs on it; without one DirectML may refuse to open it,
  // which is the failing provider itself. The picture is right either way, and the log says which
  test(`${name} gives its result with this system's own GPU provider`, async () => {
    const { loads, runs, wasm } = await runFeature(name, 'real')
    expect(loads).toHaveLength(1)
    const [failed] = [...loads, ...runs].filter((call) => call.error)
    console.log(
      `${name}: ${failed ? `WebAssembly, as ${failed.command} said: ${failed.error}` : loads[0]!.provider}`,
    )
    if (failed) return
    expect(GPUS).toContain(loads[0]!.provider)
    expect(runs.length).toBeGreaterThan(0)
    expect(wasm).toEqual([])
  })
}

test('Tesseract reads with a cache folder whose name is not ASCII, one language and two', async () => {
  // the cache is in the app's data folder, which on Windows is below the user's name
  const userData = await mkdtemp(join(tmpdir(), 'gladoffice-缓存-'))
  const launched = await launchNative('real', {}, userData)
  try {
    const { page } = launched
    await page.locator('.create-card.image').click()
    const root = await editor(page, 'image')
    await dropTextPicture(root.locator('[data-pe-canvas]'), 'Hello Glad Office')
    await expect(root.locator('[data-pe-layer]')).toHaveCount(2)
    const read = async (language: string) => {
      const before = (await callsOf(page, 'native_ocr_recognize')).length
      // the dialog opens on the language chosen last
      await page.evaluate(
        (code) => localStorage.setItem('gladoffice.ui.ocrLanguage', code),
        language,
      )
      await root.locator('[data-pe-image-menu]').click()
      await root.locator('[data-command="image.image.recognise-text"]').click()
      const dialog = root.locator('[data-pe-dialog] [data-pe-ocr]')
      await expect(dialog.locator('[data-pe-ocr-language]')).toHaveAttribute('value', language)
      await dialog.locator('[data-pe-ocr-recognise]').click()
      const text = dialog.locator('[data-pe-ocr-text]')
      await expect(text).toBeVisible({ timeout: 90_000 })
      await expect(text).toHaveValue(/Hello\s+Glad\s+Office/i)
      await page.keyboard.press('Escape')
      await expect(dialog).toHaveCount(0)
      const calls = (await callsOf(page, 'native_ocr_recognize')).slice(before)
      expect(calls.length).toBeGreaterThan(0)
      return calls
    }
    for (const { langs, error } of await read('eng')) {
      expect(langs).toEqual(['eng'])
      expect(error).toBeUndefined()
    }
    for (const { langs, error } of await read('fra')) {
      expect(langs).toEqual(['fra', 'eng'])
      if (!error) continue
      // two languages are read from files, by the folder's short name on Windows; a drive that
      // keeps no short names leaves the page to tesseract.js
      expect(process.platform, error).toBe('win32')
      expect(error).toMatch(/No short name|No folder Tesseract can read/)
      console.log(`two languages: tesseract.js, as the app said: ${error}`)
    }
  } finally {
    await launched.close()
  }
})

/** A LibreOffice as far as the app asks one: it tells its version, and leaves the file `started`. */
async function fakeLibreOffice(folder: string, started: string): Promise<void> {
  const version = 'LibreOffice 26.8.4.1 1(Build:1)'
  if (process.platform !== 'win32') {
    const program = join(folder, 'soffice')
    await writeFile(program, `#!/bin/sh\n: > '${started}'\necho '${version}'\n`)
    return chmod(program, 0o755)
  }
  // a real program, as the app starts it without a shell; every Windows has this compiler
  const source = join(folder, 'soffice.cs')
  await writeFile(
    source,
    `class P { static void Main() { System.IO.File.WriteAllText(@"${started}", ""); System.Console.WriteLine("${version}"); } }`,
  )
  const compiler = 'Microsoft.NET\\Framework64\\v4.0.30319\\csc.exe'
  execFileSync(join(process.env.SystemRoot!, compiler), [
    '/nologo',
    `/out:${join(folder, 'soffice.exe')}`,
    source,
  ])
}

test('an installed LibreOffice is started on Linux and Windows, never on macOS', async () => {
  const folder = await realpath(await mkdtemp(join(tmpdir(), 'gladoffice-office-')))
  const programs = join(folder, 'programs')
  const started = join(folder, 'started')
  await mkdir(programs)
  await fakeLibreOffice(programs, started)
  const launched = await launchNative('real', {
    PATH: [programs, process.env.PATH].join(delimiter),
  })
  try {
    const { libreoffice } = await capsOf(launched.page)
    // the other two are the control: there the same program is found and asked for its version
    const used = process.platform !== 'darwin'
    expect(libreoffice?.version).toBe(used ? '26.8.4.1' : undefined)
    expect(existsSync(started)).toBe(used)
  } finally {
    await launched.close()
    await rm(folder, { recursive: true, force: true })
  }
})
