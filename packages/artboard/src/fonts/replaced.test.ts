// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// Fonts that will be replaced (docs/spec/font-embedding.md, 10): Export names them first.
import { resetDeviceFonts } from '@gladoffice/fonts'
import type { ConfirmLabels } from '@gladoffice/platform'
import { afterEach, expect, it, vi } from 'vitest'
import { createText } from '../utils/factory'
import { confirmReplacedFonts } from '../components/overlays.svelte'
import type { ArtboardDocument } from '../types'

const confirm = vi.fn(async (_message: string, _labels?: ConfirmLabels) => true)

afterEach(() => {
  confirm.mockClear()
  vi.unstubAllGlobals()
  resetDeviceFonts()
})

/** No device font is installed: every `local()` probe fails. */
function nothingInstalled() {
  vi.stubGlobal(
    'FontFace',
    class {
      load() {
        return Promise.reject(new Error('not installed'))
      }
    },
  )
}

const doc = (...families: string[]) =>
  ({
    pages: [
      {
        id: 'p',
        background: '#fff',
        elements: families.map((fontFamily) => createText({ text: 'Hi', fontFamily })),
      },
    ],
  }) as unknown as ArtboardDocument

it('Export asks before writing when fonts will be replaced', async () => {
  nothingInstalled()
  confirm.mockResolvedValueOnce(false)
  const mixed = doc('Inter', 'Calibri', 'Nowhere Sans')
  expect(await confirmReplacedFonts(mixed, 'pdf', confirm)).toBe(false)
  const [message, labels] = confirm.mock.calls[0]!
  expect(message).toContain('Nowhere Sans → a similar font')
  expect(message).not.toContain('Calibri')
  expect(message).not.toContain('Inter')
  // the shell remembers the answer by these names
  expect(labels).toEqual({ title: 'Export', confirm: 'Export', fonts: ['Nowhere Sans'] })
  expect(await confirmReplacedFonts(doc('Nowhere Sans'), 'pdf', confirm)).toBe(true)
  expect(confirm).toHaveBeenCalledTimes(2)
  // every font available: no question
  expect(await confirmReplacedFonts(doc('Inter', 'Calibri'), 'pdf', confirm)).toBe(true)
  expect(confirm).toHaveBeenCalledTimes(2)
})

it('Export to a format that keeps font names asks nothing, and a failing check never stops it', async () => {
  nothingInstalled()
  expect(await confirmReplacedFonts(doc('Nowhere Sans'), 'pptx', confirm)).toBe(true)
  expect(await confirmReplacedFonts(doc('Nowhere Sans'), 'gladoffice', confirm)).toBe(true)
  expect(confirm).not.toHaveBeenCalled()
  const broken = { pages: null } as unknown as ArtboardDocument
  expect(await confirmReplacedFonts(broken, 'pdf', confirm)).toBe(true)
  expect(confirm).not.toHaveBeenCalled()
})
