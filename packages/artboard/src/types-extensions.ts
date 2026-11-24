// SPDX-License-Identifier: Apache-2.0

/**
 * Data of the user's own or another tool's in a `.glad` document, page or element, kept
 * verbatim and written back on save, never read or checked beyond being a JSON object
 * (docs/spec/editors/design.md, The .glad file, Strict fields).
 */
export interface Extensible {
  extensions?: Record<string, unknown>
}
