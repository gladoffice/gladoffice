// SPDX-License-Identifier: Apache-2.0
// partCaseFixed for a caller without a ZIP reader of its own (docs/spec/editors/spreadsheet.md,
// Part names in any letter case).
import { unzipSync } from 'fflate'
import { partCaseFixed } from './part-case-check'

/** The package with each entry spelled as its relationships spell it; the same bytes when it is. */
export const respelledZip = async (bytes: Uint8Array): Promise<Uint8Array> =>
  (await partCaseFixed(bytes, async (zip, names) => {
    const wanted = new Set(names)
    return Object.entries(unzipSync(zip, { filter: ({ name }) => wanted.has(name) })).map(
      ([name, data]) => ({ name, bytes: data }),
    )
  })) ?? bytes
