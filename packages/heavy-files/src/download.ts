// SPDX-License-Identifier: Apache-2.0
/**
 * The worker's side of heavy files on use (docs/spec/architecture.md, Heavy files on use): a
 * folder named by its content, with `files.json` listing each served file's pieces and their
 * sizes. A file above the host's limit is cut into pieces (`name.0.ext`, `name.1.ext`, …); a
 * file the host would not compress is served gzipped (`name.gz`) and decompressed here.
 * Progress counts the bytes as they arrive; a host's fallback page or an error status is a
 * failure, never data; an aborted signal stops every request.
 */

/** the folder's list of files */
export const LIST_FILE = 'files.json'
/** the list of a build's models downloaded on their own, in its models' folder (files.ts, modelFiles) */
export const DOWNLOADS_FILE = 'downloads.json'
/** a piece of such a model: its URL from the site's root, its size and its SHA-256 (hex) */
export interface Piece {
  url: string
  size: number
  sha256: string
}
/** the Cache Storage the worker keeps verified pieces in (no service worker in the apps) */
export const MODELS_CACHE = 'gladoffice-models'
/** each served file's pieces, their sizes in bytes */
export type FileSizes = Record<string, number[]>

/** the URLs of a served file's pieces: the file itself, or `name.0.ext`, `name.1.ext`, … */
export function pieceUrls(folder: string, name: string, sizes: FileSizes): string[] {
  const pieces = sizes[name] ?? [0]
  if (pieces.length === 1) return [folder + name]
  const dot = name.lastIndexOf('.')
  return pieces.map((_, i) => `${folder}${name.slice(0, dot)}.${i}${name.slice(dot)}`)
}

export interface Fetching {
  fetcher?: typeof fetch
  signal?: AbortSignal
}

function join(chunks: Uint8Array[]): Uint8Array {
  if (chunks.length === 1) return chunks[0]!
  const out = new Uint8Array(chunks.reduce((n, c) => n + c.length, 0))
  let at = 0
  for (const c of chunks) {
    out.set(c, at)
    at += c.length
  }
  return out
}

/**
 * The error for a piece that is not the one its build named, after dropping it from every cache:
 * the service worker and MODELS_CACHE answer from the cache first, so a stored damaged piece
 * would fail every Retry the same way.
 */
async function damaged(url: string): Promise<Error> {
  try {
    for (const name of await caches.keys())
      await (await caches.open(name)).delete(url, { ignoreVary: true })
  } catch {
    // storage that cannot be read holds nothing to drop
  }
  return new Error(`${url} does not match its build`)
}

/**
 * a file's pieces (one or more URLs) joined, reporting bytes as they arrive; with `gzipped`,
 * each piece is a gzip stream of its own, unpacked here unless the host already did
 * (`Content-Encoding: gzip`); with `sizes`, each piece must have its listed size
 */
export async function download(
  urls: string[],
  onBytes: (count: number) => void,
  { fetcher = fetch, signal }: Fetching = {},
  gzipped = false,
  sizes?: readonly number[],
): Promise<Uint8Array> {
  const parts = await Promise.all(
    urls.map(async (url, i) => {
      const response = await fetcher(url, signal ? { signal } : undefined)
      const type = response.headers.get('content-type') ?? ''
      if (!response.ok || type.startsWith('text/html')) throw new Error(`Cannot load ${url}`)
      const encoded = response.headers.get('content-encoding') ?? ''
      const unpack = gzipped && !/gzip/i.test(encoded)
      const chunks: Uint8Array[] = []
      if (!response.body) {
        chunks.push(new Uint8Array(await response.arrayBuffer()))
        onBytes(chunks[0]!.length)
      } else {
        const reader = response.body.getReader()
        for (;;) {
          const { done, value } = await reader.read()
          if (done) break
          chunks.push(value)
          onBytes(value.length)
        }
      }
      const bytes = join(chunks)
      // a body the host encoded reaches us decoded, so its size is not the listed one
      if (!encoded && sizes?.[i] !== undefined && bytes.length !== sizes[i])
        throw await damaged(url)
      return unpack ? gunzip(bytes) : bytes
    }),
  )
  return join(parts)
}

/**
 * A model's pieces from `site`, each checked against the size and SHA-256 its build named
 * (`pieces`) before use; a checked piece is kept in `store`, where the next use, and the first-use
 * note, find it. A piece that does not match fails and is not kept.
 */
export async function loadVerified(
  pieces: readonly Piece[],
  site: string,
  store: Pick<Cache, 'match' | 'put'> | undefined,
  onBytes: (count: number) => void,
  fetching?: Fetching,
): Promise<Uint8Array> {
  const parts = await Promise.all(
    pieces.map(async ({ url, size, sha256 }) => {
      const at = new URL(url, site).href
      const kept = await store?.match(at)
      const bytes = kept
        ? new Uint8Array(await kept.arrayBuffer())
        : await download([at], onBytes, fetching)
      const digest = new Uint8Array(
        await crypto.subtle.digest('SHA-256', bytes as Uint8Array<ArrayBuffer>),
      )
      const hex = [...digest].map((b) => b.toString(16).padStart(2, '0')).join('')
      if (bytes.length !== size || hex !== sha256) throw await damaged(at)
      if (kept) onBytes(size)
      // A full or blocked store only costs the next use a download: these checked bytes still run.
      else await store?.put(at, new Response(bytes as Uint8Array<ArrayBuffer>)).catch(() => {})
      return bytes
    }),
  )
  return join(parts)
}

export async function readList(folder: string, fetching?: Fetching): Promise<FileSizes> {
  const bytes = await download([folder + LIST_FILE], () => {}, fetching)
  return JSON.parse(new TextDecoder().decode(bytes)) as FileSizes
}

/** the build's list of its models downloaded on their own (`folder`: the models' folder) */
export async function readDownloads(
  folder: string,
  fetching?: Fetching,
): Promise<Record<string, Piece[]>> {
  const bytes = await download([folder + DOWNLOADS_FILE], () => {}, fetching)
  return JSON.parse(new TextDecoder().decode(bytes)) as Record<string, Piece[]>
}

/** whether this device holds the response of `url` */
export async function isStored(url: string): Promise<boolean> {
  try {
    return Boolean(await globalThis.caches?.match(url))
  } catch {
    return false
  }
}

/** the pieces of a model downloaded on its own that this device does not hold yet */
export async function missingPieces(pieces: readonly Piece[], site: string): Promise<Piece[]> {
  const held = await Promise.all(pieces.map(({ url }) => isStored(new URL(url, site).href)))
  return pieces.filter((_, i) => !held[i])
}

/** the name a file is served under: gzipped when the list has it so */
const served = (name: string, sizes: FileSizes) => (sizes[`${name}.gz`] ? `${name}.gz` : name)

/** the bytes a page downloads for these files */
export const downloadBytes = (sizes: FileSizes, names: readonly string[]): number =>
  names.reduce((n, name) => n + (sizes[served(name, sizes)] ?? []).reduce((a, b) => a + b, 0), 0)

/**
 * whether the service worker holds every piece of these files: a download stopped halfway
 * (the tab closed) leaves some, and that is not a stored file
 */
export async function storedAll(
  folder: string,
  names: readonly string[],
  sizes: FileSizes,
): Promise<boolean> {
  const urls = names.flatMap((name) => pieceUrls(folder, served(name, sizes), sizes))
  return (await Promise.all(urls.map(isStored))).every(Boolean)
}

/** gzip data decompressed */
export async function gunzip(bytes: Uint8Array): Promise<Uint8Array> {
  const stream = new Blob([bytes as Uint8Array<ArrayBuffer>])
    .stream()
    .pipeThrough(new DecompressionStream('gzip'))
  return new Uint8Array(await new Response(stream).arrayBuffer())
}

/** a file of the folder, its pieces decompressed when gzipped and joined */
export async function loadFile(
  folder: string,
  name: string,
  sizes: FileSizes,
  onBytes: (count: number) => void,
  fetching?: Fetching,
): Promise<Uint8Array> {
  const file = served(name, sizes)
  return download(pieceUrls(folder, file, sizes), onBytes, fetching, file !== name, sizes[file])
}

/**
 * Forgets what a cancelled first download stored of the folder (the service worker keeps
 * each piece it served): nothing partial is kept.
 */
export async function forgetStored(cache: string, folder: string): Promise<void> {
  try {
    const store = await globalThis.caches?.open(cache)
    if (!store) return
    for (const request of await store.keys())
      if (request.url.startsWith(folder)) await store.delete(request)
  } catch {
    // storage that cannot be read holds nothing to forget
  }
}
