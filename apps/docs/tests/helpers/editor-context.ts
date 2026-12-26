// SPDX-License-Identifier: Apache-2.0
import type { EditorContext, OfficeFile } from '@gladoffice/platform'
import { vi } from 'vitest'

/** What the shell gives an editor, with a platform that stores nothing. */
export function context(file: OfficeFile): EditorContext {
  return {
    file,
    lang: 'en',
    onDirty: vi.fn(),
    onTitle: vi.fn(),
    exportFile: vi.fn(async () => false),
    platform: {
      files: {
        open: vi.fn(async () => []),
        openHandles: vi.fn(async () => []),
        save: vi.fn(async (saved) => saved),
        export: vi.fn(async () => 'download' as const),
        fromFile: vi.fn(),
        get: vi.fn(),
        recent: vi.fn(async () => []),
        forget: vi.fn(async () => {}),
        lastSaveResult: vi.fn(),
      },
      settings: { get: vi.fn(async (_key, fallback) => fallback), set: vi.fn() },
      autosave: { put: vi.fn(), get: vi.fn(), list: vi.fn(async () => []), remove: vi.fn() },
      dialogs: { confirm: vi.fn(async () => true), alert: vi.fn() },
    },
  }
}
