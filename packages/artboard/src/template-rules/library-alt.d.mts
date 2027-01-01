// SPDX-License-Identifier: Apache-2.0
// Types for library-alt.mjs (plain JavaScript, run by Node and bundled by the editor).

interface Described {
  alt?: string
  extensions?: Record<string, unknown>
}
export const LIBRARY_ALT: string
export function hasLibraryAlt(el: Described): boolean
export function setLibraryAlt(el: Described, alt?: string): void
export function ownAlt(el: Described): void
