// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice: browser adaptation and branding.
/// <reference types="vite/client" />

import type { ProjectApi } from '@gladoffice/project-store'
import type { MarkdownApi } from '../shared/ipc'

declare global {
  interface Window {
    markdownApi: MarkdownApi
    projectApi?: Pick<ProjectApi, 'resolveChat' | 'appendChat' | 'loadChat' | 'rebindChat'>
  }
}

export {}
