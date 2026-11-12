// SPDX-License-Identifier: Apache-2.0
import './lazy-parts'
import { vi } from 'vitest'
import type { DocsHost } from '../../src/web/host'

/** A browser host for one test editor: a blank document, no shell behind it. */
export function testHost(overrides: Partial<DocsHost> = {}): DocsHost {
  return {
    initialFile: null,
    ready: () => () => {},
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
