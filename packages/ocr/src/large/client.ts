// SPDX-License-Identifier: Apache-2.0
// The page's side of the large model (docs/spec/native-compute.md, OCR with the large model):
// one worker a recogniser, shared by all who read with it and ended with the last.
import { modelFolder, modelsSite, ortFolder } from '@gladoffice/cutout/folder'
import { stringsFor, uiLang } from '@gladoffice/cutout/i18n'
import { withLarger } from '@gladoffice/cutout/larger'
import { serveNativeOnnx } from '@gladoffice/heavy-files/native-page'
import { showToast } from '@gladoffice/ui/toast-bus'
import type { OcrBlocks, OcrRotation } from '../index'
import type { LargeOcrWorker } from './adapter'
import { recogniserFor, type Recogniser } from './models'
import type { OcrReply, OcrRequest } from './worker'

type Asked = OcrRequest extends infer R ? (R extends unknown ? Omit<R, 'id'> : never) : never

interface Engine {
  ask<T>(request: Asked, onProgress?: (share: number) => void): Promise<T>
  opened: Promise<unknown>
  users: number
  end(): void
}

const engines = new Map<Recogniser, Engine>()

function tell(): void {
  void stringsFor(uiLang(document.documentElement.lang)).then((strings) =>
    showToast(strings.largerFell, 'info'),
  )
}

/** The shared rule hears of a failure: no large model again in this visit, the user told once. */
const failed = (error: unknown) =>
  withLarger(
    'ocr',
    () => Promise.reject(error),
    async () => {},
    tell,
  )

function start(recogniser: Recogniser): Engine {
  const worker = new Worker(new URL('./worker.ts', import.meta.url), {
    type: 'module',
    name: 'ocr',
  })
  serveNativeOnnx(worker, { cpu: true })
  const calls = new Map<
    number,
    { resolve(value: unknown): void; reject(error: Error): void; onProgress?(share: number): void }
  >()
  let ids = 0
  worker.onmessage = ({ data }: MessageEvent<OcrReply>) => {
    const call = calls.get(data.id)
    if (data.type === 'progress') return call?.onProgress?.(data.share)
    calls.delete(data.id)
    if (data.type === 'done') call?.resolve(data.value)
    else call?.reject(new Error(data.message))
  }
  worker.onerror = (event) => {
    for (const call of calls.values())
      call.reject(new Error(event.message || 'The OCR worker failed'))
    calls.clear()
  }
  const engine: Engine = {
    ask: <T>(request: Asked, onProgress?: (share: number) => void) =>
      new Promise<T>((resolve, reject) => {
        const id = ++ids
        calls.set(id, { resolve: resolve as (value: unknown) => void, reject, onProgress })
        worker.postMessage({ ...request, id } as OcrRequest)
      }),
    opened: Promise.resolve(),
    users: 0,
    end() {
      if (engines.get(recogniser) === engine) engines.delete(recogniser)
      worker.terminate()
    },
  }
  engine.opened = engine.ask({
    type: 'open',
    recogniser,
    folder: modelFolder(),
    site: modelsSite(),
    ort: ortFolder(),
  })
  engine.opened.catch(() => engine.end())
  engines.set(recogniser, engine)
  return engine
}

async function join(engine: Engine): Promise<LargeOcrWorker> {
  engine.users++
  await engine.opened
  const heard = async <T>(answer: Promise<T>): Promise<T> => {
    try {
      return await answer
    } catch (error) {
      await failed(error)
      throw error
    }
  }
  return {
    turn: (png) => heard(engine.ask<OcrRotation>({ type: 'turn', png })),
    recognize: (png, onProgress) => heard(engine.ask<OcrBlocks>({ type: 'read', png }, onProgress)),
    terminate() {
      if (!--engine.users) engine.end()
    },
  }
}

/** A worker on the large model when it is here and reads `langs`, else null. */
export async function openLarge(langs: readonly string[]): Promise<LargeOcrWorker | null> {
  const recogniser = recogniserFor(langs)
  if (!recogniser) return null
  // an open one is joined as it is: its own memory would count against it
  const open = engines.get(recogniser)
  if (open) return join(open).catch(() => null)
  return withLarger<LargeOcrWorker | null>(
    'ocr',
    () => join(engines.get(recogniser) ?? start(recogniser)),
    async () => null,
    tell,
  )
}
