// SPDX-License-Identifier: Apache-2.0
// An effect's parameters and an automatic step's absolute start as a file or an op carries
// them (docs/spec/motion.md, 1.9; docs/spec/video.md, 1 and 5): the .glad parser and the
// agent's animation ops check them with these same rules.
import { KF_MAX_LENGTH } from './effects/keyframes'

/** ms on the scene's clock an automatic step may start at (docs/spec/video.md, 1) */
export const AT_MAX = 1_800_000

/**
 * a linked step's `link`: every field linked, each to a source id of up to 200 characters,
 * fits, so a copy's longer ids never push it out (motion/custom-motion-extras.md, 12.10)
 */
const LINK_MAX_LENGTH = 4096

const maxLength = (k: string) => (k === 'kf' ? KF_MAX_LENGTH : k === 'link' ? LINK_MAX_LENGTH : 200)

/** the elements an effect names (its `sync`, its `clickOn`), each absent or an id */
export const validIds = (...ids: unknown[]): boolean =>
  ids.every((id) => id === undefined || (typeof id === 'string' && id.length <= 200))

/**
 * an effect's parameters: a few names with plain values (docs/spec/motion.md, 1.9); a
 * string up to 200 characters, the keyframes effect's `kf` up to KF_MAX_LENGTH and `link`
 * up to LINK_MAX_LENGTH (docs/spec/video.md, 5, Length)
 */
export function validParams(v: unknown): boolean {
  if (typeof v !== 'object' || v === null || Array.isArray(v)) return false
  const entries = Object.entries(v)
  return (
    entries.length <= 16 &&
    entries.every(
      ([k, x]) =>
        k.length <= 40 &&
        ((typeof x === 'number' && Number.isFinite(x)) ||
          typeof x === 'boolean' ||
          (typeof x === 'string' && x.length <= maxLength(k))),
    )
  )
}
