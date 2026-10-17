// SPDX-License-Identifier: Apache-2.0
// The `chrome.*` surface the entry files use (Chrome and Firefox both provide it).
import type { Port } from './browser'

declare global {
  const chrome: {
    runtime: {
      readonly id?: string
      readonly lastError?: { message?: string }
      connect(info: { name: string }): Port
      connectNative(application: string): Port
      readonly onConnect: { addListener(listener: (port: Port) => void): void }
      getManifest(): { version: string; content_scripts?: { matches?: string[] }[] }
    }
    i18n: {
      getMessage(name: string): string
      getUILanguage(): string
    }
  }
}
export {}
