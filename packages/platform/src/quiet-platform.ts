// SPDX-License-Identifier: Apache-2.0
import { platform } from './index'
import type { Platform } from './types'

/**
 * The real platform for an editor no one sees (the app's Batch convert, the CLI's office page):
 * it writes no file, setting or recovery copy, an alert becomes a note (its title, a blank
 * line, its message) and a confirm takes its default, OK. `storedSettings` false answers
 * every setting with its default.
 */
export function quietPlatform(
  notes: string[],
  { storedSettings }: { storedSettings: boolean },
): Platform {
  return {
    ...platform,
    files: {
      ...platform.files,
      open: async () => [],
      save: async (file) => file,
      export: async () => 'download',
      forget: async () => {},
      rename: async () => 'none',
    },
    settings: {
      get: storedSettings
        ? (key, fallback) => platform.settings.get(key, fallback)
        : async (_key, fallback) => fallback,
      set: async () => {},
    },
    autosave: {
      put: async () => {},
      get: async () => undefined,
      list: async () => [],
      remove: async () => {},
    },
    dialogs: {
      alert: async (message, title) => void notes.push(title ? `${title}\n\n${message}` : message),
      confirm: async () => true,
    },
  }
}
