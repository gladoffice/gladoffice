// SPDX-License-Identifier: Apache-2.0
/**
 * Heavy files on use in the web build (docs/spec/architecture.md, Heavy files on use): a set of
 * source files copied into `<path>/<hash>/`, the folder named by their content, with a
 * `files.json` listing each served file's pieces. A file above 20 MiB is cut into pieces
 * (the host serves at most 25 MiB a file); with `gzip`, every file is served gzipped
 * (`name.gz`, the host does not compress unknown types), then cut. Never precached or bundled:
 * the page loads them on first use and the service worker keeps them. The dev server answers
 * `/<path>/<any>/<file>` from the sources. Also the one onnxruntime-web runtime (`ort/`).
 */
import { createHash } from 'node:crypto'
import { closeSync, mkdirSync, openSync, readFileSync, readSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { gzipSync } from 'node:zlib'
import type { Plugin } from 'vite'
import { LIST_FILE, pieceUrls, type FileSizes, type Piece } from './src/download'
import { glueOf, RUNTIMES } from './src/runtimes'

const PIECE_BYTES = 20 * 1024 * 1024
/** unpacked bytes per gzipped piece: packed, it stays far under 20 MiB */
const PACKED_PIECE_BYTES = 16 * 1024 * 1024

export interface HeavyFolder {
  /** the URL path the folders are served under (`cutout`, `ort`, `tts`) */
  path: string
  /** `<path>/<hash>/`, or '' when there is nothing to serve */
  folder(): string
  /** every served file by its name in the folder, pieces and the list included */
  served(): Map<string, Uint8Array>
  /** writes the files into `<outDir>/<folder>`; returns how many */
  write(outDir: string): number
}

/** what the dev server needs of a folder */
interface DevFolder {
  path: string
  served(): Pick<ReadonlyMap<string, Uint8Array>, 'get'>
}

/** a folder of `sources()` (each served name and its file on disk) */
export function heavyFolder(
  path: string,
  sources: () => Record<string, string>,
  {
    gzip = false,
    extra = () => ({}),
  }: { gzip?: boolean; extra?: () => Record<string, Uint8Array> } = {},
): HeavyFolder {
  let folder: string | undefined
  let files: Map<string, Uint8Array> | undefined
  const self: HeavyFolder = {
    path,
    folder() {
      if (folder !== undefined) return folder
      const entries = Object.entries(sources()).sort(([a], [b]) => a.localeCompare(b))
      const added = Object.entries(extra()).sort(([a], [b]) => a.localeCompare(b))
      if (!entries.length && !added.length) return (folder = '')
      const hash = createHash('sha256')
      for (const [name, file] of entries) hash.update(name).update(readFileSync(file))
      for (const [name, bytes] of added) hash.update(name).update(bytes)
      return (folder = `${path}/${hash.digest('hex').slice(0, 12)}/`)
    },
    served() {
      if (files) return files
      files = new Map()
      const sizes: FileSizes = {}
      for (const [source, file] of Object.entries(sources())) {
        const raw = readFileSync(file)
        const name = gzip ? `${source}.gz` : source
        // gzipped files are cut first and each piece packed on its own, so a piece is a whole
        // gzip stream: a host that sends it as `Content-Encoding: gzip` (vite preview) still
        // hands over correct bytes, as for the converter's pieces
        const step = gzip ? PACKED_PIECE_BYTES : PIECE_BYTES
        const pieces: Uint8Array[] = []
        for (let at = 0; at < raw.length; at += step) {
          const piece = raw.subarray(at, at + step)
          pieces.push(gzip ? gzipSync(piece, { level: 9 }) : piece)
        }
        if (!pieces.length) pieces.push(gzip ? gzipSync(raw, { level: 9 }) : raw)
        sizes[name] = pieces.map((piece) => piece.length)
        pieceUrls('', name, sizes).forEach((url, i) => files!.set(url, pieces[i]!))
      }
      files.set(LIST_FILE, new TextEncoder().encode(JSON.stringify(sizes)))
      for (const [name, bytes] of Object.entries(extra())) files.set(name, bytes)
      return files
    },
    write(outDir) {
      if (!self.folder()) return 0
      let count = 0
      for (const [name, bytes] of self.served()) {
        const target = join(outDir, self.folder(), name)
        mkdirSync(dirname(target), { recursive: true })
        writeFileSync(target, bytes)
        count++
      }
      return count
    },
  }
  return self
}

let pieceBuffer: Buffer | undefined

/** a file's pieces, all read into one buffer: use each before asking for the next */
function* piecesOf(file: string): Generator<Uint8Array> {
  const buffer = (pieceBuffer ??= Buffer.allocUnsafe(PIECE_BYTES))
  const fd = openSync(file, 'r')
  try {
    for (let read; (read = readSync(fd, buffer)) > 0;) yield buffer.subarray(0, read)
  } finally {
    closeSync(fd)
  }
}

/**
 * Models downloaded on their own (docs/spec/desktop.md, What the app carries): each at
 * `models/<its SHA-256>/`, in pieces, so a URL keeps its bytes across deploys and an app
 * release can rely on it. `list()` gives each piece's URL (from the site's root), size and
 * SHA-256; an app carries it in its own build, so it never takes either from the site.
 */
export function modelFiles(sources: () => Record<string, string>) {
  let models: { name: string; file: string; pieces: Piece[] }[] | undefined
  // only the names, sizes and sums are kept, and one piece is read at a time: the models are
  // 0.9 GB, and a build asks for the list at its start and for the bytes at its end
  // (docs/spec/architecture.md, Build memory)
  const all = () =>
    (models ??= Object.entries(sources()).map(([name, file]) => {
      const whole = createHash('sha256')
      const cuts: Omit<Piece, 'url'>[] = []
      for (const bytes of piecesOf(file)) {
        whole.update(bytes)
        const sha256 = createHash('sha256').update(bytes).digest('hex')
        cuts.push({ size: bytes.length, sha256 })
      }
      const folder = `models/${whole.digest('hex').slice(0, 16)}/`
      const urls = pieceUrls(folder, name, { [name]: cuts.map((c) => c.size) })
      return { name, file, pieces: cuts.map((cut, i) => ({ url: urls[i]!, ...cut })) }
    }))
  const list = (): Record<string, Piece[]> =>
    Object.fromEntries(all().map(({ name, pieces }) => [name, pieces]))
  const dev: DevFolder = {
    path: 'models',
    served: () => ({
      get(name) {
        for (const { file, pieces } of all()) {
          // the name after `models/<hash>/`, which may have folders of its own
          const i = pieces.findIndex((p) => p.url.split('/').slice(2).join('/') === name)
          if (i >= 0) return readFileSync(file).subarray(i * PIECE_BYTES, (i + 1) * PIECE_BYTES)
        }
        return undefined
      },
    }),
  }
  return {
    list,
    json: () => new TextEncoder().encode(JSON.stringify(list())),
    /** as a folder for the dev server: `/models/<hash>/<piece>` */
    dev,
    write(outDir: string): number {
      let count = 0
      for (const { file, pieces } of all()) {
        let i = 0
        for (const bytes of piecesOf(file)) {
          const target = join(outDir, pieces[i++]!.url)
          mkdirSync(dirname(target), { recursive: true })
          writeFileSync(target, bytes)
          count++
        }
      }
      return count
    },
  }
}

/** onnxruntime-web's two builds, each its script, WebAssembly glue and binary */
export const ortFolder = heavyFolder('ort', () => {
  const runtime = dirname(createRequire(import.meta.url).resolve('onnxruntime-web'))
  const files: Record<string, string> = {}
  for (const { script, binary } of Object.values(RUNTIMES))
    for (const name of [script, binary, glueOf(binary)]) files[name] = join(runtime, name)
  return files
})

const TYPES: Record<string, string> = {
  '.mjs': 'text/javascript',
  '.wasm': 'application/wasm',
  '.json': 'application/json',
}

/** the dev server answers `/<path>/<any>/<file>` from each folder's sources */
export function heavyDevFiles(folders: readonly DevFolder[]): Plugin {
  return {
    name: 'gladoffice-heavy-files',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use((request, response, next) => {
        const match = /^\/([\w-]+)\/[\w-]+\/([\w./-]+)$/.exec(request.url ?? '')
        const folder = match && folders.find((f) => f.path === match[1])
        const bytes = folder?.served().get(match![2]!)
        if (!bytes) return next()
        const type = /\.\w+$/.exec(match![2]!)?.[0] ?? ''
        response.setHeader('Content-Type', TYPES[type] ?? 'application/octet-stream')
        response.end(bytes)
      })
    },
  }
}
