// SPDX-License-Identifier: Apache-2.0
/**
 * Kind and Home card ids an older version stored under another name (docs/spec/shell.md,
 * Stored data from older versions): the only table of them. Readers of stored data pass
 * each stored id through `currentKind`; writers store only the new id.
 */
const RENAMED: Readonly<Record<string, string>> = {
  // the Image editor (image-editor.md; renamed 2026-11-14)
  picture: 'image',
  // the Batch convert card, which became Tools (tools.md; 2027-01-01)
  convert: 'tools',
}

/** the id as this version names it: a renamed id's new name, any other value as it is */
export const currentKind = <T>(stored: T): T =>
  (typeof stored === 'string' && Object.hasOwn(RENAMED, stored) ? RENAMED[stored] : stored) as T
