// SPDX-License-Identifier: Apache-2.0
/**
 * A name from a list GladOffice keeps adding to (a role, an effect, a transition, an easing, a
 * built-in sound, a shape, an instrument: docs/format/README.md, Names from a growing list). A
 * reader keeps one it does not know verbatim and writes it back; only what it shows degrades.
 */
export const CATALOG_NAME = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,99}$/
export const isCatalogName = (v: unknown): v is string =>
  typeof v === 'string' && CATALOG_NAME.test(v)
