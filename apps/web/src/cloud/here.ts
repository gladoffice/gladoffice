// SPDX-License-Identifier: Apache-2.0
import { CLOUD_STORAGE } from '@gladoffice/platform/cloud-build'
import { electron } from '@gladoffice/platform/desktop-window'

/**
 * Google Drive on this page, or null: in a build without a client id, where this folds and
 * nothing of it is built, on an address Google does not answer to, and in the mobile app
 * (docs/spec/cloud-storage.md, 1).
 */
export const cloudHere =
  CLOUD_STORAGE &&
  (CLOUD_STORAGE.desktop ? electron() : location.origin === CLOUD_STORAGE.site?.app)
    ? CLOUD_STORAGE
    : null
