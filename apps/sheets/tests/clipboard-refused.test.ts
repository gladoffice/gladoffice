// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// Paste where the browser refuses the clipboard (docs/spec/editors/spreadsheet-screen.md).
import { ISheetClipboardService, SheetPasteCommand } from '@univerjs/sheets-ui'
import { BrowserClipboardService, IClipboardInterfaceService } from '@univerjs/ui'
import { afterEach, expect, it, vi } from 'vitest'

afterEach(() => vi.unstubAllGlobals())

it('a refused clipboard is said, and nothing older is pasted', async () => {
  const refuse = () => Promise.reject(new DOMException('no', 'NotAllowedError'))
  vi.stubGlobal('navigator', { clipboard: { read: refuse, readText: refuse } })
  const show = vi.fn()
  const clipboard = new BrowserClipboardService(
    { t: (key: string) => key } as never,
    { error: () => {} } as never,
    { show } as never,
  )
  const pasteByCopyId = vi.fn()
  const sheets = { copyContentCache: () => ({ getLastCopyId: () => 'older cut' }), pasteByCopyId }
  const accessor = {
    get: (id: unknown) =>
      id === IClipboardInterfaceService ? clipboard : id === ISheetClipboardService ? sheets : null,
  }
  expect(await SheetPasteCommand.handler(accessor as never, { value: 'default-paste' })).toBe(false)
  expect(pasteByCopyId).not.toHaveBeenCalled()
  expect(show).toHaveBeenCalledWith(
    expect.objectContaining({ content: 'ui.clipboard.authentication.content' }),
  )
})
