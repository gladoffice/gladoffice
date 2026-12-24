// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// Fonts that will be replaced (docs/spec/font-embedding.md, 10): Export names them first.
import { resetDeviceFonts } from '@gladoffice/fonts'
import { afterEach, expect, it, vi } from 'vitest'
import { createText } from '../utils/factory'
import {
  closeOverlays,
  confirmReplacedFonts,
  finishDialog,
  overlays,
} from '../components/overlays.svelte'
import type { ArtboardDocument } from '../types'

afterEach(() => {
  closeOverlays()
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
  const cancelled = confirmReplacedFonts(doc('Inter', 'Calibri', 'Nowhere Sans'), 'pdf')
  await vi.waitFor(() => expect(overlays.dialog).not.toBeNull())
  expect(overlays.dialog?.message).toContain('Nowhere Sans → a similar font')
  expect(overlays.dialog?.message).not.toContain('Calibri')
  expect(overlays.dialog?.message).not.toContain('Inter')
  finishDialog('cancel')
  expect(await cancelled).toBe(false)
  const accepted = confirmReplacedFonts(doc('Nowhere Sans'), 'pdf')
  await vi.waitFor(() => expect(overlays.dialog).not.toBeNull())
  finishDialog('export')
  expect(await accepted).toBe(true)
  // every font available: no question
  expect(await confirmReplacedFonts(doc('Inter', 'Calibri'), 'pdf')).toBe(true)
  expect(overlays.dialog).toBeNull()
})

it('Export to a format that keeps font names asks nothing, and a failing check never stops it', async () => {
  nothingInstalled()
  expect(await confirmReplacedFonts(doc('Nowhere Sans'), 'pptx')).toBe(true)
  expect(await confirmReplacedFonts(doc('Nowhere Sans'), 'gladoffice')).toBe(true)
  expect(overlays.dialog).toBeNull()
  const broken = { pages: null } as unknown as ArtboardDocument
  expect(await confirmReplacedFonts(broken, 'pdf')).toBe(true)
  expect(overlays.dialog).toBeNull()
})
