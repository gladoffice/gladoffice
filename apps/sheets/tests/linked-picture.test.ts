// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
import { createElement, act } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, it, vi } from 'vitest'
import { ImageVisual } from '../src/renderer/WorkbookVisuals'
import { remotePicturePlaceholder } from '../src/renderer/remote-image'
import { setModuleLang } from '../src/renderer/i18n/locale'

it('a linked workbook picture renders the remote placeholder without reading media', async () => {
  setModuleLang('en')
  const readWorkbookMedia = vi.fn()
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.stubGlobal('desktopApi', { readWorkbookMedia })
  const container = document.createElement('div')
  const root = createRoot(container)
  try {
    await act(async () => {
      root.render(
        createElement(ImageVisual, {
          file: { sessionId: 'session', visuals: [] },
          visual: {
            id: 'visual-1',
            sheetId: 'sheet-1',
            kind: 'image',
            name: 'Linked picture',
            anchor: {
              fromRow: 1,
              fromColumn: 2,
              toRow: 3,
              toColumn: 4,
              fromRowOffset: 0,
              fromColumnOffset: 0,
              toRowOffset: 0,
              toColumnOffset: 0,
            },
            opacity: 0,
            crop: { left: 0.8, right: 0, top: 0, bottom: 0 },
          },
        }),
      )
    })
    const picture = container.querySelector('img')!
    expect(picture).not.toBeNull()
    expect(picture.src).toBe(remotePicturePlaceholder('Remote picture not loaded'))
    expect(picture.alt).toBe('Remote picture not loaded')
    expect(picture.style.opacity).toBe('')
    expect(container.querySelector('.xlsx-image-crop')).toBeNull()
    expect(readWorkbookMedia).not.toHaveBeenCalled()
  } finally {
    await act(async () => root.unmount())
    vi.unstubAllGlobals()
  }
})
