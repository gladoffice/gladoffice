// SPDX-License-Identifier: Apache-2.0
// HyperFrames compositions opened from the shell (docs/spec/video.md, 5, Import): File ›
// Open or a drop of an `.html` or `.zip` that holds a `[data-composition-id]` root opens as a
// new video document. The sniff here is cheap and loads no editor code: an `.html` file's
// first bytes, or a zip's central directory and its index page only. The import itself
// (`@gladoffice/artboard/hyperframes`) is loaded only for a composition.
import type { OfficeFile } from '@gladoffice/platform'
import type { importHyperFrames } from '@gladoffice/artboard/hyperframes'

/** what the import left out (the artboard's `ImportNote`) */
export type CompositionNote = Awaited<ReturnType<typeof importHyperFrames>>['notes'][number]

/** a root of a composition: an element with `data-composition-id` (as the artboard's read.ts) */
const ROOT = /<[a-z][a-z0-9-]*\s[^>]*\bdata-composition-id\s*=/i
/** how much of a page is read to find the root */
const SNIFF_BYTES = 256 * 1024

const hasRoot = (bytes: Uint8Array) =>
  ROOT.test(new TextDecoder().decode(bytes.subarray(0, SNIFF_BYTES)))

/** a zip's index page, as the import finds it: `index.html` at the top or one folder down */
const isIndex = (name: string) =>
  /(^|\/)index\.html?$/i.test(name) && name.split('/').length <= 2 && !name.startsWith('__MACOSX/')

/** The start of a zip entry's data, read without a zip library; null when it cannot be read. */
async function zipIndexStart(zip: Uint8Array): Promise<Uint8Array | null> {
  const view = new DataView(zip.buffer, zip.byteOffset, zip.byteLength)
  // the end of central directory record: within the last 64 KiB plus its own 22 bytes
  let end = -1
  for (let at = zip.length - 22; at >= Math.max(0, zip.length - 22 - 0xffff); at--)
    if (view.getUint32(at, true) === 0x06054b50) {
      end = at
      break
    }
  if (end < 0) return null
  const count = view.getUint16(end + 10, true)
  let at = view.getUint32(end + 16, true)
  for (let i = 0; i < count && at + 46 <= zip.length; i++) {
    if (view.getUint32(at, true) !== 0x02014b50) return null
    const method = view.getUint16(at + 10, true)
    const size = view.getUint32(at + 20, true)
    const nameLength = view.getUint16(at + 28, true)
    const skip = nameLength + view.getUint16(at + 30, true) + view.getUint16(at + 32, true)
    const name = new TextDecoder().decode(zip.subarray(at + 46, at + 46 + nameLength))
    const local = view.getUint32(at + 42, true)
    at += 46 + skip
    if (!isIndex(name)) continue
    if (local + 30 > zip.length || view.getUint32(local, true) !== 0x04034b50) return null
    const start = local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true)
    const data = zip.subarray(start, start + size)
    if (method === 0) return data
    if (method !== 8 || typeof DecompressionStream === 'undefined') return null
    return inflateStart(data)
  }
  return null
}

/** the first bytes of raw deflate data (enough to find the root), then the stream stops */
async function inflateStart(data: Uint8Array): Promise<Uint8Array | null> {
  const source = new ReadableStream<BufferSource>({
    start(controller) {
      controller.enqueue(data as BufferSource)
      controller.close()
    },
  })
  const reader = source.pipeThrough(new DecompressionStream('deflate-raw')).getReader()
  const parts: Uint8Array[] = []
  let length = 0
  try {
    while (length < SNIFF_BYTES) {
      const { done, value } = await reader.read()
      if (done) break
      parts.push(value)
      length += value.length
    }
  } catch {
    return null
  } finally {
    void reader.cancel().catch(() => undefined)
  }
  const out = new Uint8Array(length)
  let offset = 0
  for (const part of parts) {
    out.set(part, offset)
    offset += part.length
  }
  return out
}

/**
 * Whether a file holds a HyperFrames composition: an `.html`/`.htm` file with a composition
 * root in its first bytes, or a `.zip` whose index page has one. Anything else is not
 * looked at, so ordinary files keep their routing.
 */
export async function isComposition(file: Pick<OfficeFile, 'name' | 'bytes'>): Promise<boolean> {
  if (/\.html?$/i.test(file.name)) return hasRoot(file.bytes)
  if (!/\.zip$/i.test(file.name)) return false
  try {
    const index = await zipIndexStart(file.bytes)
    return !!index && hasRoot(index)
  } catch {
    return false
  }
}

/** The composition as a new video document's `.glad` file, and what the import left out. */
export async function fromComposition(
  file: OfficeFile,
): Promise<{ file: OfficeFile; notes: CompositionNote[] }> {
  const [{ importHyperFrames }, { serializeDoc }] = await Promise.all([
    import('@gladoffice/artboard/hyperframes'),
    import('@gladoffice/artboard/model'),
  ])
  const blob = Object.assign(new Blob([file.bytes as BlobPart]), { name: file.name })
  const { doc, notes } = await importHyperFrames(blob)
  return {
    file: {
      id: crypto.randomUUID(),
      name: `${file.name.replace(/\.(zip|html?)$/i, '')}.glad`,
      // copied into this realm's array (the platform's check; a no-op cost in a page)
      bytes: new Uint8Array(new TextEncoder().encode(serializeDoc(doc))),
      mimeType: 'application/vnd.gladoffice+json',
      lastModified: Date.now(),
    },
    notes,
  }
}
