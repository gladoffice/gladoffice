// SPDX-License-Identifier: Apache-2.0
import './lazy-parts'
import { expect, vi } from 'vitest'
import { documentEdits } from '@gladoffice/platform/document-edits'
import type { DocsHost } from '../../src/web/host'

/**
 * Waits until the mounted editor has opened its document. Opening parses the file and loads
 * the editor's lazy parts: seconds on a loaded machine, so vi.waitFor's 1 s default would fail
 * a correct opening; the test's own time limit bounds the wait instead.
 */
export async function docsOpened(controller: {
  sections: { length: number }
  status?: string
}): Promise<void> {
  await vi.waitFor(() => expect(controller.sections.length, controller.status).toBeGreaterThan(0), {
    timeout: 15_000,
  })
}

/** A browser host for one test editor: a blank document, no shell behind it. */
export function testHost(overrides: Partial<DocsHost> = {}): DocsHost {
  const edits = documentEdits({ onDirty() {} })
  return {
    initialFile: null,
    ready: () => () => {},
    edits,
    changed: edits.changed,
    nobody: edits.nobody,
    onDirty: vi.fn(),
    onTitle: vi.fn(),
    requestSave: vi.fn(),
    requestOpen: vi.fn(),
    requestNew: vi.fn(),
    openCopy: vi.fn(async () => {}),
    exportFile: vi.fn(async () => true),
    pickComparisonFile: async () => null,
    pickImage: async () => null,
    saveImageAs: async () => ({ ok: false }),
    ...overrides,
  }
}
