// SPDX-License-Identifier: Apache-2.0
// The package's entry: upstream's module with GladOffice's stricter gate over the same names
// (UPSTREAM.md, zip-gate).
export * from '../index'
export {
  assertDeclaredSizesWithinLimits,
  assertZipInflatesWithinLimits,
  DEFAULT_ZIP_LIMITS,
  readVerifiedZipDirectory,
  type DeclaredPart,
} from './gate'
export { ZipPayloadReader } from './payload'
export {
  locateFileCentralDirectory,
  readCentralDirectory,
  readCentralRecords,
  ZIP_TAIL_BYTES,
  zipEntryDataStart,
  ZipLimitError,
  type CentralEntry,
  type CentralRecord,
} from './central-directory'
