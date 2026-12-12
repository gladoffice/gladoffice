// SPDX-License-Identifier: Apache-2.0
/**
 * A code element in a `.glad` file (docs/spec/code-layer.md, 1): the reader's gate and its
 * clean-up of the optional fields. On the reading path of every first open, so nothing here
 * but checks.
 */
import type { CodeElement } from '../types'

/** a script as the model keeps it: the codec turns `media/<hex>.js` into this and back */
export const CODE_SRC = /^data:text\/javascript;base64,[A-Za-z0-9+/]*={0,2}$/

const plainObject = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === 'object' && !Array.isArray(v)

/** why a code element cannot be read, or null when it can */
export function codeProblem(e: Record<string, unknown>): string | null {
  if (typeof e.src !== 'string' || !CODE_SRC.test(e.src))
    return 'holds no script, or one outside the file; a design file carries its own code and never loads a remote address'
  return typeof e.runtime === 'string' ? null : 'names no runtime'
}

/** the optional fields well-formed or gone */
export function sanitizeCode(el: CodeElement): void {
  if (el.params !== undefined && !plainObject(el.params)) delete el.params
  if (el.seek !== true) delete el.seek
  const at = el.posterTime as unknown
  if (at !== undefined && !(typeof at === 'number' && Number.isFinite(at) && at >= 0))
    delete el.posterTime
  if (el.posterOf !== undefined && typeof el.posterOf !== 'string') delete el.posterOf
}
