// SPDX-License-Identifier: Apache-2.0
// The `.glad` version (docs/format/README.md, Versions and extensions). No imports, so the
// site build reads it as it is (apps/web/config/site-meta.ts: the pinned schema's file name).

/**
 * the major version (`schema`) of the `.glad` files this version reads and writes; a file
 * of another major is refused
 */
export const GLAD_SCHEMA_VERSION = 6
/**
 * the minor version this version knows (`minor`, absent: 0, not written when 0; what each
 * brought: docs/format/CHANGELOG.md, and `minorOf` in glad-files.ts); a file of a higher minor
 * opens with the fields this version does not know dropped, read-only
 */
export const GLAD_MINOR = 1
/** the kind string a `.glad` document.json carries (`format`) */
export const GLAD_FORMAT = 'glad'
