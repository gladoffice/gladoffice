// SPDX-License-Identifier: Apache-2.0
// Types for scripts.mjs (plain JavaScript, run by Node and bundled by the editors).

export interface Script {
  name: string
  re: RegExp
  /** signs it shares with other scripts: they go with the text before them */
  shared?: RegExp
  /** its money sign, which Unicode counts to no script */
  sign?: RegExp
  /** catalogue tags (Google Fonts subset names) of a family that draws the script */
  tags: string[]
  /** the GladOffice family that draws it where a family lacks it */
  fallback: string
}
export const SCRIPTS: Script[]
export const FALLBACK_ORDER: string[]
export function coversText(tags: Iterable<string>, text: string): boolean
export function scriptRuns(
  tags: Iterable<string>,
  text: string,
): { text: string; fallback: string | null }[]
export function fallbacksFor(tags: Iterable<string>, text: string): string[]
