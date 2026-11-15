// SPDX-License-Identifier: MIT
/** Types of import-delivery-core.mjs, for its JSDoc (tsconfig.tools.json). */

/** json-additions.json: per file, the keys a delivery adds to one of its fields (or the top) */
export type Fragments = Record<string, { field: string | null; entries: Record<string, unknown> }>

/** which delivered files are new, the same as ours, or differ from ours */
export interface CopyPlan {
  new: string[]
  same: string[]
  collision: string[]
}

/** a picture the delivery report lists as cut out, where it sits, and the report's line */
export interface Cutout {
  template: string
  page: string | null
  element: string | null
  picture: string | null
  line: string
}
