// SPDX-License-Identifier: Apache-2.0
// The core reaches its host through window.desktop: the editor island's bridge
// in the browser, a stub under the gladoffice CLI. Consumers that typecheck the core
// sources (apps/docs, packages/cli) see this declaration through their own
// tsconfig include.
import type { DesktopApi } from './shared/ipc'

declare global {
  interface Window {
    desktop: DesktopApi
  }
}

export {}
