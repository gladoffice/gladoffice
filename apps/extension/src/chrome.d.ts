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
      openOptionsPage(): Promise<void>
    }
    storage: {
      local: {
        get(key: string): Promise<Record<string, unknown>>
        set(items: Record<string, unknown>): Promise<void>
      }
      readonly onChanged: {
        addListener(listener: (changes: Record<string, unknown>, areaName: string) => void): void
      }
    }
    i18n: {
      getMessage(name: string): string
      getUILanguage(): string
    }
  }
}
export {}
