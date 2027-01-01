// SPDX-License-Identifier: Apache-2.0
// Translation on the device (docs/spec/translate-offline.md): what the browser's client and the
// Node entry offer, and the models a pair of languages takes.
import type { Piece } from '@gladoffice/heavy-files'
import type { Lang } from '@gladoffice/i18n'

/** a text for the engine; `html`: with tags, which it carries over to the words they go with */
export interface EngineText {
  text: string
  html: boolean
}

/** what the engine gets for a text, and the text's translation from its answers */
export interface Asked {
  texts: EngineText[]
  join(answers: string[]): string
}

export interface OfflineRequest {
  /** the folders of the models, one or two (`routeOf`) */
  route: readonly string[]
  texts: readonly EngineText[]
}

/**
 * `missing` (this build or install has not these models), `download` (`bytes` still to come
 * first), `ready` (stored, works offline)
 */
export type Availability =
  { state: 'missing' } | { state: 'download'; bytes: number } | { state: 'ready' }

export interface OfflineTranslator {
  availability(route: readonly string[]): Promise<Availability>
  translate(
    request: OfflineRequest,
    options?: { signal?: AbortSignal | undefined; onDownload?: DownloadProgress | undefined },
  ): Promise<string[]>
}
export type DownloadProgress = (loaded: number, total: number) => void

/**
 * The models from one language to another: one to or from English, else two by way of it. Null for
 * a language with itself, and between the two Chinese scripts, which English would only spoil.
 */
export function routeOf(from: Lang, to: Lang): string[] | null {
  if (from === to || (from.startsWith('zh') && to.startsWith('zh'))) return null
  return from === 'en' || to === 'en' ? [`${from}-${to}`] : [`${from}-en`, `en-${to}`]
}

/** the engine's WebAssembly, beside the models' folders */
export const ENGINE_FILE = 'engine.wasm'
/** where the build's list of models downloaded on their own has them; their content is gzipped */
const LISTED = 'translate/'

/** the folders of the models in the build's list (`fr-en`) */
export const listedModels = (list: Readonly<Record<string, Piece[]>>): string[] => [
  ...new Set(Object.keys(list).flatMap((name) => /^translate\/([^/]+)\//.exec(name)?.[1] ?? [])),
]

/** The engine and the route's models in the build's list; null when one of them is not there. */
export function routeFiles(
  list: Readonly<Record<string, Piece[]>>,
  route: readonly string[],
): { name: string; pieces: Piece[] }[] | null {
  const groups = [ENGINE_FILE, ...route.map((folder) => `${folder}/`)].map((start) =>
    Object.keys(list).filter((name) => name.startsWith(LISTED + start)),
  )
  if (groups.some((names) => !names.length)) return null
  return groups.flat().map((name) => ({ name: name.slice(LISTED.length), pieces: list[name]! }))
}
