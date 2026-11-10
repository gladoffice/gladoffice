// SPDX-License-Identifier: Apache-2.0
/**
 * Office format conversion in the browser (docs/spec/architecture.md, File formats, tier
 * 3): doc, rtf and odt through LibreOffice's Writer, ppt and odp through Impress, xls and
 * ods (with their styles) through Calc, each built for WebAssembly and served from our
 * own origin. A module downloads only when a file needs it (about 26 MB brotli each).
 *
 * Until the modules are deployed (`convert/manifest.json`) or where the page is not
 * cross-origin isolated (the build uses threads), `convert` rejects with
 * `ConverterUnavailableError`, which callers show as a message, not a failure.
 */

import { frameRunner } from './frame'

export type ConvertFormat =
  'doc' | 'docx' | 'odt' | 'rtf' | 'ppt' | 'pptx' | 'odp' | 'xls' | 'xlsx' | 'ods'

export interface ConvertResult {
  bytes: Uint8Array
  format: ConvertFormat
}

export interface ConvertOptions {
  signal?: AbortSignal
  /** download of the module (first use), its start, then the conversion */
  onProgress?(phase: 'download' | 'start' | 'convert', fraction?: number): void
}

/** The converter is not available: modules not deployed, or no cross-origin isolation. */
export class ConverterUnavailableError extends Error {
  constructor(readonly reason: 'not-deployed' | 'not-isolated') {
    super(
      reason === 'not-deployed'
        ? 'The office format converter is not available in this build.'
        : 'The office format converter needs a cross-origin isolated page.',
    )
    this.name = 'ConverterUnavailableError'
  }
}

/** LibreOffice modules, and the formats each one reads and writes. */
export type ConvertModule = 'writer' | 'impress' | 'calc'

const FAMILIES: Record<ConvertModule, ConvertFormat[]> = {
  writer: ['doc', 'docx', 'odt', 'rtf'],
  impress: ['ppt', 'pptx', 'odp'],
  calc: ['xls', 'xlsx', 'ods'],
}

/** The module that converts between two formats (one family), or null. */
export function moduleFor(from: ConvertFormat, to: ConvertFormat): ConvertModule | null {
  if (from === to) return null
  for (const [module, formats] of Object.entries(FAMILIES) as [ConvertModule, ConvertFormat[]][])
    if (formats.includes(from) && formats.includes(to)) return module
  return null
}

export function canConvert(from: ConvertFormat, to: ConvertFormat): boolean {
  return moduleFor(from, to) !== null
}

/** LibreOffice's export filter for each target format. */
export const FILTERS: Record<ConvertFormat, string> = {
  docx: 'MS Word 2007 XML',
  doc: 'MS Word 97',
  odt: 'writer8',
  rtf: 'Rich Text Format',
  pptx: 'Impress MS PowerPoint 2007 XML',
  ppt: 'MS PowerPoint 97',
  odp: 'impress8',
  xlsx: 'Calc MS Excel 2007 XML',
  xls: 'MS Excel 97',
  ods: 'calc8',
}

/** Where the deployed modules are listed: `{ "modules": { "writer": "convert/writer/" } }`. */
export const MANIFEST_URL = 'convert/manifest.json'

export interface Manifest {
  modules: Partial<Record<ConvertModule, string>>
}

/** How a module runs (a worker on an isolated page); replaceable in tests. */
export interface Runner {
  run(
    base: string,
    job: { bytes: Uint8Array; from: ConvertFormat; to: ConvertFormat; filter: string },
    options: ConvertOptions,
  ): Promise<ConvertResult>
}

type Env = { base?: string; isolated?: boolean; runner?: Runner }

let manifest: Promise<Manifest | null> | null = null

// The shell imports this module before opening editor iframes. Its runner owns
// the frames, listeners and idle timers, which survive closing an editor tab.
const page =
  typeof window === 'undefined'
    ? undefined
    : (window.top! as Window & { __gladofficeConverterRunner?: Runner })
const defaultRunner = page && (page.__gladofficeConverterRunner ??= frameRunner())

/** The deployed modules, read once per page; a request that failed is made again next time. */
async function deployed(base: string): Promise<Manifest | null> {
  const pending = (manifest ??= fetch(new URL(MANIFEST_URL, base)).then((response) => {
    if (response.status === 404) return null
    if (!response.ok) throw new Error(`Converter manifest request failed: ${response.status}`)
    return response.json() as Promise<Manifest>
  }))
  try {
    return await pending
  } catch {
    if (manifest === pending) manifest = null
    return null
  }
}

/**
 * Whether the threaded build can run: a cross-origin isolated page, or one that has
 * SharedArrayBuffer anyway. The Linux desktop app is the second kind: WebKitGTK never
 * isolates its custom scheme, so the app turns shared memory on (docs/spec/desktop.md).
 */
export function sharedMemory(scope: {
  crossOriginIsolated?: boolean
  SharedArrayBuffer?: unknown
}): boolean {
  return scope.crossOriginIsolated === true || typeof scope.SharedArrayBuffer === 'function'
}

/** Where the pair's module is and what runs it, or why it cannot run here. */
async function prepare(
  from: ConvertFormat,
  to: ConvertFormat,
  env: Env,
): Promise<{ url: string; runner: Runner } | ConverterUnavailableError> {
  const module = moduleFor(from, to)
  if (!module) throw new Error(`No conversion from ${from} to ${to}.`)
  const base = env.base ?? (typeof document === 'undefined' ? '' : document.baseURI)
  const listed = (await deployed(base))?.modules[module]
  if (!listed) return new ConverterUnavailableError('not-deployed')
  if (!(env.isolated ?? sharedMemory(globalThis)))
    return new ConverterUnavailableError('not-isolated')
  const runner = env.runner ?? defaultRunner
  if (!runner) return new ConverterUnavailableError('not-deployed')
  return { url: new URL(listed, base).href, runner }
}

/**
 * Whether `convert(from → to)` would run here: the module is deployed, the page is
 * cross-origin isolated and a runner exists. For lists such as Save as type; opening a
 * file still calls `convert` and shows its message.
 */
export async function available(
  from: ConvertFormat,
  to: ConvertFormat,
  env: Env = {},
): Promise<boolean> {
  return canConvert(from, to) && !((await prepare(from, to, env)) instanceof Error)
}

/**
 * `bytes` in format `from` as format `to`. Rejects with `ConverterUnavailableError` when
 * the module for the pair is not deployed or the page cannot run it.
 */
export async function convert(
  bytes: Uint8Array,
  from: ConvertFormat,
  to: ConvertFormat,
  options: ConvertOptions = {},
  env: Env = {},
): Promise<ConvertResult> {
  const ready = await prepare(from, to, env)
  if (ready instanceof Error) throw ready
  const result = await ready.runner.run(
    ready.url,
    { bytes, from, to, filter: FILTERS[to] },
    options,
  )
  // The shared runner returns a parent-realm array; parsers run in this editor's realm.
  return {
    bytes: new Uint8Array(result.bytes.buffer, result.bytes.byteOffset, result.bytes.byteLength),
    format: result.format,
  }
}

/** Forget the manifest (tests; a deployment changing under a long-lived page). */
export function resetConverter(): void {
  manifest = null
}
