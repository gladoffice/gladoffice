// SPDX-License-Identifier: Apache-2.0
// A `.glad` package for a test from a document in the file's shape with its pages inline
// (docs/format/glad.md): `document.json` lists the pages, each page is its own file.
import { strToU8, zipSync, type Zippable } from 'fflate'
import { GLADOFFICE_MIME } from '../src/export/formats'
import { packageJson } from '../src/export/glad-files'

export function packageOf(document: Record<string, unknown>): Uint8Array {
  const files: Zippable = { mimetype: [strToU8(GLADOFFICE_MIME), { level: 0 }] }
  for (const [path, text] of packageJson(document)) files[path] = strToU8(text)
  return zipSync(files)
}
