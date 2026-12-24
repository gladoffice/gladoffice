// SPDX-License-Identifier: Apache-2.0
/**
 * Office format conversion in the browser (docs/spec/architecture.md, File formats, tier
 * 3): doc, rtf and odt through LibreOffice's Writer, ppt and odp through Impress, xls and
 * ods (with their styles) through Calc, each built for WebAssembly and served from our
 * own origin. Apple Pages, Numbers and Keynote only open, each through its family's module,
 * and Visio and Publisher through Impress (as a presentation), where the deployed build has
 * the import filter (`Manifest.reads`). A module downloads only when a file needs it (about
 * 26 MB brotli each). The desktop app converts through the user's installed LibreOffice
 * instead when it found one, and falls back to the modules on any native failure
 * (docs/spec/native-compute.md, LibreOffice).
 *
 * Until the modules are deployed (`convert/manifest.json`) or where the page is not
 * cross-origin isolated (the build uses threads), `convert` rejects with
 * `ConverterUnavailableError`, which callers show as a message, not a failure.
 */

import { needsPassword } from '@gladoffice/platform/compound-file'
import { untilAborted } from '@gladoffice/platform/worker-task'
import { pageRunner } from './frame'
// on use, as the desktop app alone has the bridge
const nativeCompute = () => import('@gladoffice/platform/native-compute')

export type ConvertFormat = WritableFormat | OpenOnlyFormat
/** The formats the converter reads and writes. */
export type WritableFormat =
  'doc' | 'docx' | 'odt' | 'rtf' | 'ppt' | 'pptx' | 'odp' | 'xls' | 'xlsx' | 'ods'
/**
 * Formats the converter reads and never writes: Apple iWork (libetonyek's filters), Visio
 * (`vsdx`, `vsd`: libvisio) and Publisher (`pub`: libmspub).
 */
export type OpenOnlyFormat = 'pages' | 'numbers' | 'key' | 'vsdx' | 'vsd' | 'pub'

const OPEN_ONLY: readonly ConvertFormat[] = ['pages', 'numbers', 'key', 'vsdx', 'vsd', 'pub']
export const isOpenOnly = (format: ConvertFormat): format is OpenOnlyFormat =>
  OPEN_ONLY.includes(format)

export interface ConvertResult {
  bytes: Uint8Array
  format: ConvertFormat
  /** what of the source the other format cannot hold */
  notes?: ConvertNote[] | undefined
}
/** `path`: the names or texts of what is lost */
export type ConvertNote = { code: string; path: string; severity: 'warning' }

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

/**
 * What the person can do something about: the converter is not downloaded and there is no
 * connection, or the file has a password. The reasons are keys of `open-errors`.
 */
export class ConvertRefusedError extends Error {
  /** told, never offered for a bug report (`isInputError`) */
  readonly input = true
  constructor(
    readonly reason: 'converterOffline' | 'needsPassword',
    options?: ErrorOptions,
  ) {
    super(
      reason === 'needsPassword'
        ? 'The file is protected with a password.'
        : 'The office format converter could not be downloaded.',
      options,
    )
    this.name = 'ConvertRefusedError'
  }
}

/** A refusal in the user's language, any other error as it is. */
export const refusalIn = async (lang: string, error: unknown): Promise<unknown> =>
  error instanceof ConvertRefusedError
    ? new Error(
        await (await import('@gladoffice/ui/open-errors')).openErrorText(lang, error.reason),
        { cause: error },
      )
    : error

/** LibreOffice modules, and the formats each one reads and writes. */
export type ConvertModule = 'writer' | 'impress' | 'calc'

const FAMILIES: Record<ConvertModule, ConvertFormat[]> = {
  writer: ['doc', 'docx', 'odt', 'rtf', 'pages'],
  // Visio and Publisher load as drawings; the native entry hands them to Impress as slides
  impress: ['ppt', 'pptx', 'odp', 'key', 'vsdx', 'vsd', 'pub'],
  calc: ['xls', 'xlsx', 'ods', 'numbers'],
}

/** The module that converts between two formats (one family), or null. */
export function moduleFor(from: ConvertFormat, to: ConvertFormat): ConvertModule | null {
  if (from === to || isOpenOnly(to)) return null
  for (const [module, formats] of Object.entries(FAMILIES) as [ConvertModule, ConvertFormat[]][])
    if (formats.includes(from) && formats.includes(to)) return module
  return null
}

export function canConvert(from: ConvertFormat, to: ConvertFormat): boolean {
  return moduleFor(from, to) !== null
}

/** LibreOffice's export filter for each target format. */
export const FILTERS: Record<WritableFormat, string> = {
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

/**
 * Where the deployed modules are listed:
 * `{ "modules": { "writer": "convert/writer/" }, "reads": ["key"] }`.
 */
export const MANIFEST_URL = 'convert/manifest.json'

export interface Manifest {
  modules: Partial<Record<ConvertModule, string>>
  /**
   * The open-only formats the deployed modules read. The stock WebAssembly configuration
   * strips the Writer and Calc extras (`ENABLE_WASM_STRIP_SWEXPORTS`, `…_SCEXPORTS`) and
   * with them the Pages and Numbers filters (tools/lo-wasm/patches/iwork-filters.patch keeps
   * them); only a build whose wasm holds a format's filter lists it.
   */
  reads?: OpenOnlyFormat[]
}

/** How a module runs (a worker on an isolated page); replaceable in tests. */
export interface Runner {
  run(
    base: string,
    job: { bytes: Uint8Array; from: ConvertFormat; to: WritableFormat; filter: string },
    options: ConvertOptions,
  ): Promise<ConvertResult>
}

/**
 * The desktop app's installed LibreOffice (docs/spec/native-compute.md, LibreOffice);
 * replaceable in tests.
 */
export interface NativeConverter {
  convert(
    bytes: Uint8Array,
    job: { from: ConvertFormat; to: WritableFormat; filter: string },
  ): Promise<Uint8Array>
}

type Env = { base?: string; isolated?: boolean; runner?: Runner; native?: NativeConverter | null }

/** The installed LibreOffice when the desktop app found one; null on the web and on phones. */
async function nativeConverter(env: Env): Promise<NativeConverter | null> {
  if (env.native !== undefined) return env.native
  // a bridge chunk that cannot load (offline after a deploy) leaves the WebAssembly path
  const bridge = await nativeCompute().catch(() => null)
  if (!bridge) return null
  const { invokeNative, nativeCaps } = bridge
  return (await nativeCaps())?.libreoffice
    ? { convert: (bytes, job) => invokeNative('native_libreoffice_convert', bytes, job) }
    : null
}

const cancelled = () => new DOMException('The conversion was cancelled.', 'AbortError')

let manifest: Promise<Manifest | null> | null = null

const defaultRunner = pageRunner()

/** The deployed modules, read once per page; a request that failed is refused, made again next time. */
async function deployed(base: string): Promise<Manifest | null> {
  const pending = (manifest ??= fetch(new URL(MANIFEST_URL, base)).then((response) => {
    if (response.status === 404) return null
    if (!response.ok) throw new Error(`Converter manifest request failed: ${response.status}`)
    return response.json() as Promise<Manifest>
  }))
  try {
    return await pending
  } catch (error) {
    if (manifest === pending) manifest = null
    throw new ConvertRefusedError('converterOffline', { cause: error })
  }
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
  const deployment = await deployed(base)
  const listed = deployment?.modules[module]
  if (!listed || (isOpenOnly(from) && !deployment?.reads?.includes(from)))
    return new ConverterUnavailableError('not-deployed')
  // the threaded build needs a cross-origin isolated page
  if (!(env.isolated ?? globalThis.crossOriginIsolated === true))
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
  if (!canConvert(from, to)) return false
  if ((await nativeConverter(env)) !== null) return true
  return prepare(from, to, env).then(
    (ready) => !(ready instanceof Error),
    () => false,
  )
}

/**
 * `bytes` in format `from` as format `to`: through the installed LibreOffice in the desktop
 * app when it has one, falling back to the WebAssembly modules on any failure. Rejects with
 * `ConverterUnavailableError` when the WebAssembly module for the pair is needed but not
 * deployed or the page cannot run it.
 */
export async function convert(
  bytes: Uint8Array,
  from: ConvertFormat,
  to: ConvertFormat,
  options: ConvertOptions = {},
  env: Env = {},
): Promise<ConvertResult> {
  const { onProgress } = options
  if (!onProgress)
    return convertOnce(bytes, from, to, options, env).catch((error) => refused(error, bytes))
  // LibreOffice says nothing while it converts, and a save gives up on an editor after 120 s
  // without progress (apps/web save.ts) where the converter allows 180 s
  let last: Parameters<typeof onProgress> | undefined
  const heartbeat = setInterval(() => last && onProgress(...last), HEARTBEAT_MS)
  try {
    return await convertOnce(
      bytes,
      from,
      to,
      { ...options, onProgress: (...report) => onProgress(...(last = report)) },
      env,
    )
  } catch (error) {
    // a frame that could not load said nothing at all
    return refused(error, bytes, last?.[0] ?? 'download')
  } finally {
    clearInterval(heartbeat)
  }
}

const HEARTBEAT_MS = 10_000

/** A failed conversion's own error, or the reason a person can act on. */
function refused(error: unknown, bytes: Uint8Array, phase?: string): never {
  const own = error instanceof ConverterUnavailableError || error instanceof ConvertRefusedError
  if (own || (error as Error | null)?.name === 'AbortError') throw error
  if (phase === 'download' && navigator.onLine === false)
    throw new ConvertRefusedError('converterOffline', { cause: error })
  throw needsPassword(bytes) ? new ConvertRefusedError('needsPassword', { cause: error }) : error
}

async function convertOnce(
  bytes: Uint8Array,
  from: ConvertFormat,
  to: ConvertFormat,
  options: ConvertOptions,
  env: Env,
): Promise<ConvertResult> {
  let notes: ConvertNote[] | undefined
  if (from === 'odt') ({ bytes, notes } = (await import('./odt')).prepareOdt(bytes))
  const native = canConvert(from, to) ? await nativeConverter(env) : null
  if (!native) return { ...(await convertWasm(bytes, from, to, options, env)), notes }
  if (options.signal?.aborted) throw cancelled()
  // `canConvert` held, so `to` is a format the converter writes
  const job = { from, to: to as WritableFormat, filter: FILTERS[to as WritableFormat] }
  const { withNativeFallback } = await nativeCompute()
  const { signal } = options
  const work = withNativeFallback(
    async () => {
      options.onProgress?.('convert')
      return { bytes: await native.convert(bytes, job), format: to }
    },
    () =>
      signal?.aborted ? Promise.reject(cancelled()) : convertWasm(bytes, from, to, options, env),
    'LibreOffice',
  )
  // the native process cannot be stopped midway: Cancel answers at once, and its answer is
  // dropped when it comes
  const result = await untilAborted(work, signal).catch((error: unknown) => {
    throw signal?.aborted ? cancelled() : error
  })
  return { ...result, notes }
}

async function convertWasm(
  bytes: Uint8Array,
  from: ConvertFormat,
  to: ConvertFormat,
  options: ConvertOptions,
  env: Env,
): Promise<ConvertResult> {
  const ready = await prepare(from, to, env)
  if (ready instanceof Error) throw ready
  const result = await ready.runner
    .run(
      ready.url,
      // `prepare` found a module for the pair, so `to` is a format the converter writes
      { bytes, from, to: to as WritableFormat, filter: FILTERS[to as WritableFormat] },
      options,
    )
    .catch((error: unknown) => {
      // a release may have replaced the module folder this page was told about
      resetConverter()
      throw error
    })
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
