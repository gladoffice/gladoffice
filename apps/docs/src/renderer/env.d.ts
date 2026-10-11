// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
/// <reference types="vite/client" />

import type { DesktopApi } from '@gladoffice/docs-core/shared/ipc'

declare global {
  interface Window {
    desktop: DesktopApi
  }
}

export {}
