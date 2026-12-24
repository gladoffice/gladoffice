// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// Paste where the browser refuses the clipboard (docs/spec/editors/spreadsheet-screen.md).
import { BrowserClipboardService } from '@univerjs/ui'
import { afterEach, expect, it, vi } from 'vitest'

afterEach(() => vi.unstubAllGlobals())

it('a refused clipboard is said, not dropped', async () => {
  const refuse = () => Promise.reject(new DOMException('no', 'NotAllowedError'))
  vi.stubGlobal('navigator', { clipboard: { read: refuse, readText: refuse } })
  const show = vi.fn()
  const clipboard = new BrowserClipboardService(
    { t: (key: string) => key } as never,
    { error: () => {} } as never,
    { show } as never,
  )
  expect(await clipboard.read()).toEqual([])
  expect(show).toHaveBeenCalledWith(
    expect.objectContaining({ content: 'ui.clipboard.authentication.content' }),
  )
})
