// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice: browser adaptation and branding.
/// <reference types="vite/client" />
import type { SlidesApi } from '../shared/ipc'
import type { ProjectApi } from '@gladoffice/project-store'

declare global {
  interface Window {
    slidesApi: SlidesApi
    projectApi: ProjectApi
  }
}

export {}
