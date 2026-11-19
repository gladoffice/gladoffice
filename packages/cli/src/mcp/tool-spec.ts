// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import type { TypedKey } from './op-schemas'

/**
 * How a tool parameter reaches the command: `inline` values are written to a
 * scratch file whose path is passed to the option, so an MCP client without a
 * filesystem can still send ops, specs and Markdown.
 */
export type ParamKind =
  | 'string'
  | 'boolean'
  | 'integer'
  | 'number'
  | 'inline-json'
  | 'inline-md'
  | 'inline-html'
  | 'inline-abc'
  | 'list'

export interface ParamSpec {
  /** parameter name in the tool schema */
  key: string
  /** the command option it becomes (`--<option>`); absent when key and option match */
  option?: string
  kind?: ParamKind
  /** closed set of string values; the schema becomes an enum */
  choices?: readonly string[]
  /** inline-json parameters: the typed schema advertised to clients (op-schemas.ts); runtime stays permissive */
  typed?: TypedKey
  description?: string
  required?: boolean
  /** inline parameters: the file name the command sees (a sheet is named after it) */
  stem?: string
  /** integers: the smallest value (default 0, or 1 for a count; tools.ts) and the largest */
  min?: number
  max?: number
}

export interface PositionalSpec {
  key: string
  description: string
  optional?: boolean
  /** several values, each its own positional (convert's `files`) */
  list?: boolean
}

export interface ToolSpec {
  name: string
  command: string
  verb?: string
  description: string
  positionals?: PositionalSpec[]
  /** argv appended to every call (`--type docx`) */
  fixed?: string[]
  /** a bare name takes its description from the command's OptionDef */
  options?: (string | ParamSpec)[]
  /** attach the PNGs listed in detail.files as image content */
  images?: boolean
  /** the text content is the result's summary, not the JSON envelope (guides) */
  plainText?: boolean
  readOnly?: boolean
}

export interface ResolvedParam extends Required<Pick<ParamSpec, 'key' | 'option' | 'kind'>> {
  description: string
  required: boolean
  choices?: readonly string[]
  typed?: TypedKey
  stem?: string
  min?: number
  max?: number
}

export interface ResolvedTool extends ToolSpec {
  params: ResolvedParam[]
}

export const OPS_JSON = 'inline-json' as const

// the guide's 3D domain, named only with the 3D switch on (resolveTools)
export const GUIDE_DOMAIN_3D = ' | 3d'
export const GUIDE_TOPICS_3D = ', for 3d: ops | animation | recipe | gallery'
// the guide's SVG domain, named only with the SVG switch on (resolveTools)
export const GUIDE_DOMAIN_SVG = ' | svg'

export const READ_THEN_APPLY = 'Ops target the ids and indexes the matching *_read tool lists. '
