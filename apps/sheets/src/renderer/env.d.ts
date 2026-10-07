// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice: browser adaptation and branding.
declare module '*.md?raw' {
  const content: string
  export default content
}

import type { DesktopApi } from '../shared/desktop-api'
import type { ProjectApi } from '@gladoffice/project-store'

declare global {
  interface Window {
    readonly desktopApi: DesktopApi
    readonly projectApi: ProjectApi
  }
}

export {}
