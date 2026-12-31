// SPDX-License-Identifier: Apache-2.0
import { CLOUD_STORAGE } from '@gladoffice/platform/cloud-build'

/**
 * Google Drive on this page, or null: in a build without a client id, where this folds and
 * nothing of it is built, and on an address Google does not answer to (docs/spec/cloud-storage.md, 1).
 */
export const cloudHere =
  CLOUD_STORAGE && location.origin === CLOUD_STORAGE.app ? CLOUD_STORAGE : null
