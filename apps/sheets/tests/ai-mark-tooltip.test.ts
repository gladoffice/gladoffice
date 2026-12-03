// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// docs/spec/ai.md, The AI mark: its tooltip is English until the language's dictionary
// arrives, and stays English when that dictionary cannot load.
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, it, vi } from 'vitest'

vi.mock('../src/renderer/i18n/locale', () => ({
  useI18n: () => ({ t: (key: string) => key, lang: 'fr' }),
}))
vi.mock('../../../packages/ui/src/ai-mark-locales/fr.ts', () => {
  throw new Error('offline')
})

it('Sheets Ask AI keeps the English mark tooltip when the French dictionary cannot load', async () => {
  const { AiSelectionAsk } = await import('../src/renderer/ai/AiSelectionAsk')
  const host = document.body.appendChild(document.createElement('div'))
  const root = createRoot(host)
  const anchor = {
    pointer: { x: 120, y: 80 },
    bounds: { left: 0, top: 0, right: 800, bottom: 600 },
  }
  await act(async () => {
    root.render(
      createElement(AiSelectionAsk, { anchor, range: 'A1:B4', onSend() {}, onDismiss() {} }),
    )
  })
  await vi.waitFor(async () => {
    await act(async () => {})
    expect(host.querySelector('.gladoffice-ai-mark')).not.toBeNull()
  })
  await vi.dynamicImportSettled()
  await act(async () => {})
  expect(host.querySelector('.gladoffice-ai-mark')!.getAttribute('title')).toBe(
    'Uses your AI provider',
  )
  act(() => root.unmount())
})
