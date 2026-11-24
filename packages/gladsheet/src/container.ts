// SPDX-License-Identifier: Apache-2.0
// The ZIP form of a .gladsheet.
import type { GladsheetFiles } from './index'

export function packGladsheet(_files: GladsheetFiles): Uint8Array {
  throw new Error('not implemented')
}

export function unpackGladsheet(_zip: Uint8Array): GladsheetFiles {
  throw new Error('not implemented')
}
