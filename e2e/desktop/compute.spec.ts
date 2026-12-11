// SPDX-License-Identifier: Apache-2.0
// The compute process (docs/spec/desktop-electron.md, The compute process): the page reaches
// the addon's native_* functions over a port the main process hands it, and a crashed process
// closes that port while the next one works. With GLADOFFICE_COMPUTE_OUT set it also records
// the port's round trip for 1, 20 and 100 MB and, when the app has a GPU provider, an upscale
// tile through it, as float32 and as 8-bit pixels (native-compute.md, IPC throughput).
import { readFileSync } from 'node:fs'
import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { expect, test } from '@playwright/test'
import { repoRoot as repo } from '../web/helpers'
import { launchApp, type Launched } from './electron'

test.describe.configure({ mode: 'serial' })

let launched: Launched
const results: Record<string, unknown> = {}

test.beforeAll(async () => {
  launched = await launchApp()
  await launched.page.waitForLoadState('domcontentloaded')
  // the page's own code takes no port yet (step 3), so the specs' helper is the only caller
  await launched.page.evaluate(() => {
    let next = 0
    const self = window as unknown as Record<string, unknown>
    self.computePort = async (request: string) => {
      const desktop = (
        window as unknown as { gladofficeDesktop: { computePort(r: string): Promise<void> } }
      ).gladofficeDesktop
      const port = new Promise<MessagePort>((done) => {
        const take = (event: MessageEvent) => {
          if ((event.data as { gladofficeComputePort?: string })?.gladofficeComputePort !== request)
            return
          window.removeEventListener('message', take)
          done(event.ports[0]!)
        }
        window.addEventListener('message', take)
      })
      await desktop.computePort(request)
      return port
    }
    self.call = (port: MessagePort, command: string, meta?: unknown, bytes?: ArrayBuffer) =>
      new Promise((done) => {
        const id = (next += 1)
        const answer = (event: MessageEvent) => {
          if ((event.data as { id?: number }).id !== id) return
          port.removeEventListener('message', answer)
          done(event.data)
        }
        port.addEventListener('message', answer)
        port.start()
        // never transferred: MessagePortMain loses a message with a transferred buffer
        port.postMessage({ id, command, meta, bytes })
      })
  })
})

test.afterAll(async () => {
  if (process.env.GLADOFFICE_COMPUTE_OUT)
    await writeFile(process.env.GLADOFFICE_COMPUTE_OUT, `${JSON.stringify(results, null, 2)}\n`)
  await launched?.close()
})

type Page = typeof launched.page
type Answer = { bytes?: ArrayBuffer; value?: unknown; error?: string }

test('the page gets a compute port, echoes bytes and reads the caps', async () => {
  const found = await launched.page.evaluate(async () => {
    const self = window as unknown as {
      computePort(r: string): Promise<MessagePort>
      call(port: MessagePort, command: string, meta?: unknown, bytes?: ArrayBuffer): Promise<Answer>
    }
    const port = await self.computePort('spec')
    const sent = Uint8Array.from({ length: 1 << 16 }, (_, at) => at % 251)
    const echoed = await self.call(port, 'native_echo', undefined, sent.slice().buffer)
    const back = new Uint8Array(echoed.bytes!)
    const caps = await self.call(port, 'native_caps')
    const refused = await self.call(port, 'read_file')
    return {
      same: back.length === sent.length && back.every((byte, at) => byte === sent[at]),
      caps: caps.value as { version: number },
      refused: refused.error,
    }
  })
  results.caps = found.caps
  expect(found.same).toBe(true)
  expect(found.caps.version).toBe(1)
  expect(found.refused).toMatch(/Unknown native command/)
  await measure(launched.page)
})

// Electron's behaviour the page relies on not using; when this fails, transfers work again
test('a call whose buffer is transferred is lost, so the page never transfers', async () => {
  const answered = await launched.page.evaluate(async () => {
    const self = window as unknown as { computePort(r: string): Promise<MessagePort> }
    const port = await self.computePort('transfer')
    const bytes = new Uint8Array(16).buffer
    return new Promise<boolean>((done) => {
      port.onmessage = () => done(true)
      port.postMessage({ id: 1, command: 'native_echo', bytes }, [bytes])
      setTimeout(() => done(false), 3_000)
    })
  })
  expect(answered).toBe(false)
})

test('a crashed compute process closes the port and the next port works', async () => {
  const { page, app } = launched
  await page.evaluate(async () => {
    const self = window as unknown as Record<string, unknown> & {
      computePort(r: string): Promise<MessagePort>
    }
    const port = await self.computePort('before')
    // held, so the port is not collected before the crash
    self.before = port
    self.beforeClosed = new Promise((done) => port.addEventListener('close', () => done(true)))
    port.start()
  })
  const metrics = await app.evaluate(({ app: main }) => main.getAppMetrics())
  const compute = metrics.find(
    (metric) =>
      metric.serviceName === 'GladOffice native compute' ||
      metric.name === 'GladOffice native compute',
  )
  expect(compute).toBeTruthy()
  process.kill(compute!.pid, 'SIGKILL')
  const after = await page.evaluate(async () => {
    const self = window as unknown as {
      beforeClosed: Promise<boolean>
      computePort(r: string): Promise<MessagePort>
      call(port: MessagePort, command: string, meta?: unknown, bytes?: ArrayBuffer): Promise<Answer>
    }
    const closed = await Promise.race([
      self.beforeClosed,
      new Promise((done) => setTimeout(() => done(false), 10_000)),
    ])
    const port = await self.computePort('after')
    const echoed = await self.call(port, 'native_echo', undefined, new Uint8Array([1, 2, 3]).buffer)
    return { closed, echoed: [...new Uint8Array(echoed.bytes!)] }
  })
  expect(after).toEqual({ closed: true, echoed: [1, 2, 3] })
})

/** Round trips through the port, recorded, not asserted (native-compute.md, Measurement rule). */
async function measure(page: Page): Promise<void> {
  if (!process.env.GLADOFFICE_COMPUTE_OUT) return
  results.echo = await page.evaluate(async () => {
    const self = window as unknown as {
      computePort(r: string): Promise<MessagePort>
      call(port: MessagePort, command: string, meta?: unknown, bytes?: ArrayBuffer): Promise<Answer>
    }
    const port = await self.computePort('echo')
    const out: Record<string, number[]> = {}
    for (const mb of [1, 20, 100]) {
      const times: number[] = []
      for (let run = 0; run < 4; run += 1) {
        const bytes = new Uint8Array(mb << 20).fill(run)
        const start = performance.now()
        await self.call(port, 'native_echo', undefined, bytes.buffer)
        times.push(performance.now() - start)
      }
      out[`${mb} MB`] = times.slice(1) // the first warms the process up
    }
    return out
  })
  const providers =
    (results.caps as { onnx?: { providers: string[] } | null }).onnx?.providers ?? []
  const provider = providers.includes('cuda') ? 'cuda' : 'cpu'
  const model = readFileSync(join(repo, 'packages/cutout/assets/realesr-general-x4v3_fp16.onnx'))
  results.upscaleTile = await page.evaluate(
    async ({ model, provider }) => {
      const self = window as unknown as {
        computePort(r: string): Promise<MessagePort>
        call(
          port: MessagePort,
          command: string,
          meta?: unknown,
          bytes?: ArrayBuffer,
        ): Promise<Answer>
      }
      const port = await self.computePort('upscale')
      const bytes = Uint8Array.from(atob(model), (char) => char.charCodeAt(0))
      const started = performance.now()
      const loaded = await self.call(
        port,
        'native_onnx_load',
        { providers: [provider] },
        bytes.buffer,
      )
      if (loaded.error) return { error: loaded.error }
      const loadMs = performance.now() - started
      const session = JSON.parse(new TextDecoder().decode(loaded.bytes)) as {
        session: number
        provider: string
        inputs: { name: string }[]
      }
      const dims = [1, 3, 324, 324]
      // float32 both ways, then 8-bit pixels both ways (native-compute.md, Commands), in turn
      const runs: Record<string, { roundTrip: number; model: number; bytes: number }[]> = {
        float32: [],
        unorm8: [],
      }
      for (let run = 0; run < 8; run += 1) {
        const unorm8 = run % 2 === 1
        const tensor = unorm8
          ? Uint8Array.from({ length: 3 * 324 * 324 }, (_, at) => at % 255)
          : Float32Array.from({ length: 3 * 324 * 324 }, (_, at) => (at % 255) / 255)
        const input = { name: session.inputs[0]!.name, dtype: 'float32', dims, offset: 0 }
        const start = performance.now()
        const answer = await self.call(
          port,
          'native_onnx_run',
          unorm8
            ? {
                session: session.session,
                unorm8: 1,
                inputs: [{ ...input, unorm8: true, length: tensor.byteLength }],
              }
            : { session: session.session, inputs: [{ ...input, length: tensor.byteLength }] },
          tensor.buffer,
        )
        const roundTrip = performance.now() - start
        if (answer.error) return { error: answer.error }
        const frame = new Uint8Array(answer.bytes!)
        const length = new DataView(answer.bytes!).getUint32(0, true)
        const meta = JSON.parse(new TextDecoder().decode(frame.subarray(4, 4 + length))) as {
          ms: number
        }
        const bytes = tensor.byteLength + frame.byteLength
        runs[unorm8 ? 'unorm8' : 'float32']!.push({ roundTrip, model: meta.ms, bytes })
      }
      await self.call(port, 'native_onnx_release', { session: session.session })
      const timed = (list: (typeof runs)['float32']) => ({ first: list[0], then: list.slice(1) })
      return {
        provider: session.provider,
        loadMs,
        float32: timed(runs.float32!),
        unorm8: timed(runs.unorm8!),
      }
    },
    { model: model.toString('base64'), provider },
  )
}
