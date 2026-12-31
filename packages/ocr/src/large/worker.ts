// SPDX-License-Identifier: Apache-2.0
// The large model's worker (docs/spec/native-compute.md, OCR with the large model): it opens the
// stored files and reads one page at a time, on the app's own ONNX Runtime, else in WebAssembly.
import { loadVerified, MODELS_CACHE, readDownloads } from '@gladoffice/heavy-files'
import {
  hasNative,
  invokeViaPage,
  nativeFirst,
  nativeOrt,
  openOrt,
  readOrt,
} from '@gladoffice/heavy-files/ort'
import type { Recogniser } from './models'
import { openLargeOcr, type LargeOcr, type OcrRuntime } from './read'
import type { Pixels } from './regions'

export type OcrRequest = { id: number } & (
  | { type: 'open'; recogniser: Recogniser; folder: string; site: string; ort: string }
  | { type: 'turn' | 'read'; png: Uint8Array }
)
export type OcrReply = { id: number } & (
  | { type: 'done'; value: unknown }
  | { type: 'progress'; share: number }
  | { type: 'error'; message: string }
)

/** The processor only: no GPU provider goes in here before its text and speed are measured. */
const PROVIDERS = ['cpu']

let opened: Promise<LargeOcr>

async function open({
  recogniser,
  folder,
  site,
  ort,
}: Extract<OcrRequest, { type: 'open' }>): Promise<LargeOcr> {
  const [list, store] = await Promise.all([readDownloads(folder), caches.open(MODELS_CACHE)])
  const file = (name: string) => {
    const pieces = list[`larger/${name}`]
    if (!pieces) throw new Error(`Cannot load ${name}: the build does not list it`)
    return loadVerified(pieces, site, store, () => {})
  }
  const openOn = (runtime: unknown) => openLargeOcr(runtime as OcrRuntime, recogniser, file)
  return nativeFirst(
    await hasNative(),
    () => openOn(nativeOrt(invokeViaPage, PROVIDERS)),
    async () => openOn(await openOrt(await readOrt(ort), 'wasm', () => {})),
  )
}

async function decode(png: Uint8Array): Promise<Pixels> {
  const picture = await createImageBitmap(new Blob([png as BlobPart]), {
    colorSpaceConversion: 'none',
  })
  const { width, height } = picture
  const context = new OffscreenCanvas(width, height).getContext('2d', { willReadFrequently: true })!
  // a see-through picture is read on white, as on the page
  context.fillStyle = 'white'
  context.fillRect(0, 0, width, height)
  context.drawImage(picture, 0, 0)
  picture.close()
  return context.getImageData(0, 0, width, height)
}

async function answer(request: OcrRequest, progress: (share: number) => void): Promise<unknown> {
  if (request.type === 'open') {
    await (opened = open(request))
    return undefined
  }
  const model = await opened
  const page = await decode(request.png)
  return request.type === 'turn' ? model.turn(page) : model.read(page, progress)
}

const reply = (message: OcrReply) => self.postMessage(message)
let last: Promise<unknown> = Promise.resolve()
self.onmessage = ({ data }: MessageEvent<OcrRequest>) => {
  const { id } = data
  // one page after another: each takes every core, and its pixels a hundred megabytes
  last = last
    .then(() => answer(data, (share) => reply({ id, type: 'progress', share })))
    .then(
      (value) => reply({ id, type: 'done', value }),
      (error) => reply({ id, type: 'error', message: String(error) }),
    )
}
