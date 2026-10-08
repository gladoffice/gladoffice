// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice: browser adaptation and branding.
/// <reference types="vite/client" />

import type { DesktopApi } from '@gladoffice/docs-core/shared/ipc'
import type { ProjectApi } from '@gladoffice/project-store'

declare global {
  interface Window {
    desktop: DesktopApi
    projectApi: ProjectApi
  }
}

export {}
