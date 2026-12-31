// SPDX-License-Identifier: Apache-2.0
// The large model as a worker of the page pool, and the same through a port for a worker that
// reads pages itself (docs/spec/native-compute.md, OCR with the large model).
import type { OcrBlocks, OcrProgress, OcrRotation, OcrWorker } from '../index'

export interface LargeOcrWorker {
  turn(png: Uint8Array): Promise<OcrRotation>
  recognize(png: Uint8Array, onProgress?: (share: number) => void): Promise<OcrBlocks>
  terminate(): void
}
export type OpenLarge = (langs: readonly string[]) => Promise<LargeOcrWorker | null>

async function bytesOf(image: unknown): Promise<Uint8Array> {
  return image instanceof Blob ? new Uint8Array(await image.arrayBuffer()) : (image as Uint8Array)
}

/** `large` behind tesseract.js's calls; from its first failure on, `standard` reads the pages. */
export function largeOcrWorker(
  large: LargeOcrWorker,
  standard: () => Promise<OcrWorker>,
  onProgress?: (p: OcrProgress) => void,
): OcrWorker {
  let other: Promise<OcrWorker> | undefined
  let gone = false
  // after a failure its gigabyte goes back at once
  const letGo = () => {
    if (!gone) large.terminate()
    gone = true
  }
  const worker = {
    get large() {
      return !gone
    },
    async turn(image: unknown) {
      if (gone) return 0
      try {
        return await large.turn(await bytesOf(image))
      } catch {
        letGo()
        return 0
      }
    },
    async recognize(image: unknown, options?: unknown, output?: unknown) {
      if (!gone)
        try {
          const share = (progress: number) => onProgress?.({ status: 'recognizing text', progress })
          return { data: await large.recognize(await bytesOf(image), share) }
        } catch {
          letGo()
        }
      const made = (other ??= standard())
      return (await made).recognize(image as never, options as never, output as never)
    },
    async terminate() {
      letGo()
      await other?.then((w) => w.terminate()).catch(() => {})
    },
  }
  return worker as unknown as OcrWorker
}

type Call = { id: number; reader: number } & (
  | { type: 'open'; langs: readonly string[] }
  | { type: 'turn' | 'recognize'; png: Uint8Array }
  | { type: 'terminate' }
)
type Asked = Call extends infer C ? (C extends unknown ? Omit<C, 'id'> : never) : never

/** Answers `largeThrough` at the port's other end; the function it returns ends its readers. */
export function serveLarge(port: MessagePort, open: OpenLarge): () => void {
  const readers = new Map<number, LargeOcrWorker>()
  let ended = false
  port.onmessage = async ({ data }: MessageEvent<Call>) => {
    const { id, reader } = data
    try {
      if (data.type === 'open') {
        const large = await open(data.langs)
        if (ended) return large?.terminate()
        if (large) readers.set(reader, large)
        return port.postMessage({ id, value: Boolean(large) })
      }
      if (data.type === 'terminate') {
        readers.get(reader)?.terminate()
        readers.delete(reader)
        return
      }
      port.postMessage({ id, value: await readers.get(reader)![data.type](data.png) })
    } catch (error) {
      port.postMessage({ id, error: String(error) })
    }
  }
  return () => {
    ended = true
    for (const large of readers.values()) large.terminate()
    readers.clear()
    port.close()
  }
}

/** The page's large model for a worker that holds the other end of `serveLarge`'s port. */
export function largeThrough(port: MessagePort): OpenLarge {
  const calls = new Map<number, { resolve(value: never): void; reject(error: Error): void }>()
  let ids = 0
  port.onmessage = ({ data }: MessageEvent<{ id: number; value?: never; error?: string }>) => {
    const call = calls.get(data.id)
    calls.delete(data.id)
    if (data.error === undefined) call?.resolve(data.value as never)
    else call?.reject(new Error(data.error))
  }
  const ask = <T>(call: Asked) =>
    new Promise<T>((resolve, reject) => {
      const id = ++ids
      calls.set(id, { resolve, reject })
      port.postMessage({ ...call, id })
    })
  return async (langs) => {
    const reader = ++ids
    if (!(await ask<boolean>({ type: 'open', reader, langs }))) return null
    return {
      turn: (png) => ask({ type: 'turn', reader, png }),
      recognize: (png) => ask({ type: 'recognize', reader, png }),
      terminate: () => port.postMessage({ type: 'terminate', reader }),
    }
  }
}
