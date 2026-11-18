// SPDX-License-Identifier: Apache-2.0
/**
 * Headless exports of finished work (docs/spec/conversions.md, Headless exports): routes
 * `convert` and `export` answer beyond the in-process conversions of commands/convert.ts.
 * Each area keeps its route table in `<area>-routes.ts` (loaded at startup, so data only)
 * and its producer in `<area>.ts` (loaded on first use, where the engines and the local
 * browser come in).
 */
import type { ParsedArgs } from '../args'
import type { CommandContext } from '../registry'

/** what a route makes: the bytes for the output path, or nothing when it wrote the file itself */
export interface Produced {
  bytes?: Uint8Array
  detail: Record<string, unknown>
  /** where the bytes go when not the asked output */
  output?: string
}

export interface ExportCall {
  input: string
  /** the input's extension, lower case, without the dot */
  from: string
  /** the target format, lower case */
  to: string
  /** the resolved output path (a folder for page images when the route says so) */
  output: string
  args: ParsedArgs
  ctx: CommandContext
}

export interface ExportArea {
  /** a short name for errors and guide listings */
  name: string
  /** source extension → target formats */
  routes: Readonly<Record<string, readonly string[]>>
  /** one line per route group for `guide export` and the convert help: `svg → pdf (vector, no browser)` */
  notes: readonly string[]
  /** the routes as one short phrase in `convert --to`'s route list, instead of each route (`a/b→each other`) */
  brief?: string
  load: () => Promise<{ produce: (call: ExportCall) => Promise<Produced> }>
}
