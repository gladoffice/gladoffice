// SPDX-License-Identifier: Apache-2.0
// The package limits an original Office file is checked against before a reader unpacks it.
// Apart from the central-directory reader (zip.ts), so `has-macros`, which Sheets loads when
// a workbook opens, does not bring the zip gate into its first open.
import { assertZipInflatesWithinLimits, DEFAULT_ZIP_LIMITS } from '@gladoffice/zip-gate'
import type { Kind } from './package'

/** Check original Office input before a reader unpacks it. */
export function assertOfficeZip(bytes: Uint8Array, kind: Kind): Promise<void> {
  const limits =
    kind === 'xlsx' ? { ...DEFAULT_ZIP_LIMITS, maxTotalBytes: 256 * 1024 ** 2 } : DEFAULT_ZIP_LIMITS
  return assertZipInflatesWithinLimits(bytes, limits)
}
