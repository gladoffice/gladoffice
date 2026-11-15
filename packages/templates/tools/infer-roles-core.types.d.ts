// SPDX-License-Identifier: MIT
/** Types of infer-roles-core.mjs, for its JSDoc (tsconfig.tools.json). */

/** words in an element's id and name, and the role they suggest (null for chrome) */
export type Hint = [words: string[], role: string | null]

/** a role a deck page's name suggests, and its test */
export type NameRole = [role: string, test: (s: string) => boolean]

/** what a text element's text and type say */
export interface TextInfo {
  text: string
  paras: string[]
  size: number
  bold: boolean
  chars: number
  lines: number
  digits: number
  numberish: number
  letters: number
  upper: boolean
  prominence: number
}

/** an element with its page-space box; a text's `info`, `hint`, `skip` and `strongHint` are set once it is read */
export interface FlatNode {
  el: Record<string, any>
  path: number[]
  parent: FlatNode | null
  x: number
  y: number
  w: number
  h: number
  order: number
  info: TextInfo
  hint?: string | null
  skip?: boolean
  strongHint?: boolean
}

/** every element with its page-space box, in drawing order */
export type Flatten = (
  elements: Record<string, any>[],
  ox?: number,
  oy?: number,
  path?: number[],
  parent?: FlatNode | null,
  out?: FlatNode[],
) => FlatNode[]
