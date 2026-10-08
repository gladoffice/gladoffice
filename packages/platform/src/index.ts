// SPDX-License-Identifier: Apache-2.0
export type * from './types'
export { IndexedDbStorage } from './storage'
export { createPlatform, copyOfficeFile, SavePersistenceError } from './platform'
export type { PlatformOptions } from './platform'
export {
  PlatformError,
  PlatformCancelledError,
  UnsupportedCapabilityError,
  isPlatformCancellation,
  unsupportedCapability,
} from './errors'
export { mimeTypeForName } from './browser'
import { createPlatform } from './platform'
export const platform = createPlatform()
export { decodeText, encodeText, isTextFile } from './text'
export type { DecodedText, TextEncodingName } from './text'
