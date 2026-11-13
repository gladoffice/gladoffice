// SPDX-License-Identifier: Apache-2.0
import type { EditorContext, Platform } from '@gladoffice/platform'
import { expect, test, vi } from 'vitest'
import { mountEditor } from '../src/index'
import { writeKf8 } from '../src/kf8-write'
import { sampleBook } from './fixtures'

test('a protected book reports its reason to the shell', async () => {
  const bytes = writeKf8(sampleBook())
  bytes[new DataView(bytes.buffer).getUint32(78) + 13] = 1
  const onOpenFailed = vi.fn()
  const context = {
    file: { id: 'b', name: 'locked.azw3', bytes, mimeType: '', lastModified: 0 },
    platform: {} as Platform,
    lang: 'en',
    onDirty: vi.fn(),
    onTitle: vi.fn(),
    request: vi.fn(),
    onOpenFailed,
  } as unknown as EditorContext
  await expect(mountEditor(document.createElement('div'), context)).rejects.toThrow()
  expect(onOpenFailed).toHaveBeenCalledWith(
    'This book is protected (DRM) and cannot be opened',
    // not a browser limit (platform EditorContext.onOpenFailed)
    false,
  )
  expect(context.onDirty).not.toHaveBeenCalled()
})
