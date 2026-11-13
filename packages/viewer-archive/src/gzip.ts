// SPDX-License-Identifier: Apache-2.0
/**
 * gzip with the browser's own `DecompressionStream`: a `.tar.gz` (or `.tgz`) is listed as
 * its tar, any other `.gz` as the one file it holds.
 */
import { ArchiveError, ENTRY_LIMIT, isTar, type Archive, type Entry } from './archive'

/** the gzip stream's bytes, or `null` once they pass `limit` (never held past it) */
async function gunzip(bytes: Uint8Array, limit: number): Promise<Uint8Array | null> {
  const stream = new ReadableStream<BufferSource>({
    start(controller) {
      controller.enqueue(bytes as Uint8Array<ArrayBuffer>)
      controller.close()
    },
  }).pipeThrough(new DecompressionStream('gzip'))
  const reader = stream.getReader()
  const chunks: Uint8Array[] = []
  let total = 0
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      total += value.length
      if (total > limit) {
        await reader.cancel()
        return null
      }
      chunks.push(value)
    }
  } catch {
    throw new ArchiveError('corrupt')
  }
  const out = new Uint8Array(total)
  let at = 0
  for (const chunk of chunks) {
    out.set(chunk, at)
    at += chunk.length
  }
  return out
}

/** the original name stored in the gzip header, if any */
function storedName(bytes: Uint8Array): string | undefined {
  const flags = bytes[3]!
  if (!(flags & 8)) return undefined
  let at = 10
  if (flags & 4) at += 2 + (bytes[10]! | (bytes[11]! << 8))
  const end = bytes.indexOf(0, at)
  if (end < 0) return undefined
  const name = new TextDecoder('latin1').decode(bytes.subarray(at, end))
  return name.split(/[/\\]/).pop() || undefined
}

export async function readGzip(name: string, bytes: Uint8Array): Promise<Archive> {
  const tarName = /\.(tgz|tar\.gz)$/i.test(name)
  // the whole tar is held while it is listed (and once more while it is joined), so a
  // .tar.gz gets one entry's limit, not the archive total (security review 2026-11-13)
  const data = await gunzip(bytes, ENTRY_LIMIT)
  if (data && (tarName || isTar(data))) {
    return { format: 'tar', entries: (await import('./tar')).readTar(data) }
  }
  if (!data && tarName) throw new ArchiveError('tooLarge')
  // a single file: ISIZE (the size modulo 4 GiB) names its size when it is too large
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const entry: Entry = {
    path: storedName(bytes) ?? name.replace(/\.gz$/i, ''),
    dir: false,
    size: data ? data.length : Math.max(view.getUint32(bytes.length - 4, true), ENTRY_LIMIT + 1),
    packed: bytes.length,
    blocked: !data,
    read: async () => {
      if (!data || entry.blocked) throw new ArchiveError('tooLarge')
      return data.slice()
    },
  }
  return { format: 'gz', entries: [entry] }
}
