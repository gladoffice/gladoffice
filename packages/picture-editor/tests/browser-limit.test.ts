// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// A HEIC this browser cannot decode is a known browser limit, not a fault
// (docs/spec/shell.md, Opening; docs/spec/picture-editor.md, Formats): the mount rejects
// with BrowserLimitError and the message that says what to use instead.
import { afterEach, expect, it, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import type { EditorContext, Platform } from '@gladoffice/platform'
import { isBrowserLimit } from '@gladoffice/platform'
import { mountEditor } from '../src/shell.svelte'
import { stubBrowser } from './harness'

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  document.body.innerHTML = ''
})

it('a HEIC this browser cannot decode fails as a browser limit', async () => {
  stubBrowser()
  // no image decoder for HEIC, and no HEVC video decoder (Firefox, most Linux browsers)
  vi.stubGlobal('createImageBitmap', async () => {
    throw new DOMException('no HEIC here', 'InvalidStateError')
  })
  vi.stubGlobal(
    'VideoDecoder',
    class {
      static isConfigSupported = async () => ({ supported: false })
    },
  )
  const bytes = new Uint8Array(readFileSync(resolve(__dirname, 'fixtures/tiny.heic')))
  const context = {
    platform: {} as Platform,
    lang: 'en',
    onDirty: vi.fn(),
    onTitle: vi.fn(),
    file: { id: 'h', name: 'shelf.heic', bytes, mimeType: 'image/heic', lastModified: 1 },
  } as unknown as EditorContext
  const error = await mountEditor(document.createElement('div'), context).then(
    () => undefined,
    (e: unknown) => e,
  )
  expect(isBrowserLimit(error)).toBe(true)
  expect((error as Error).message).toMatch(/This browser cannot open HEIC images/)
})
