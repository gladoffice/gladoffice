// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// docs/spec/ai.md, The AI mark: the mark is decorative, so a failed load of it never hides
// Sheets' Ask AI on a selection and never takes the editor down.
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, expect, it, vi } from 'vitest'

vi.mock('@gladoffice/ui/ai-mark', () => {
  throw new Error('offline')
})

afterEach(() => document.body.replaceChildren())

it('Sheets Ask AI on a selection appears without the AI mark when the mark cannot load', async () => {
  // App.tsx loads the control on first use, as here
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
  await vi.dynamicImportSettled()
  await act(async () => {})
  const trigger = host.querySelector<HTMLButtonElement>('.ai-ask-trigger')!
  expect(trigger).not.toBeNull()
  // no mark and no held space for it once the load has failed
  expect(trigger.querySelector('.gladoffice-ai-mark')).toBeNull()
  expect(trigger.querySelector('[aria-hidden="true"]')).toBeNull()
  await act(async () => trigger.click())
  expect(host.querySelector('.ai-ask-pop')).not.toBeNull()
  act(() => root.unmount())
})

it('Sheets Ask AI keeps the instruction while an input method commits it, and sends it on Enter', async () => {
  const { AiSelectionAsk } = await import('../src/renderer/ai/AiSelectionAsk')
  const host = document.body.appendChild(document.createElement('div'))
  const root = createRoot(host)
  const anchor = {
    pointer: { x: 120, y: 80 },
    bounds: { left: 0, top: 0, right: 800, bottom: 600 },
  }
  const onSend = vi.fn()
  await act(async () => {
    root.render(createElement(AiSelectionAsk, { anchor, range: 'A1:B4', onSend, onDismiss() {} }))
  })
  await act(async () => host.querySelector<HTMLButtonElement>('.ai-ask-trigger')!.click())
  const field = host.querySelector<HTMLInputElement>('.ai-ask-pop input')!
  await act(async () => {
    // React listens for a value set past its own setter
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(field, '合計')
    field.dispatchEvent(new Event('input', { bubbles: true }))
  })
  const enter = (init: KeyboardEventInit) =>
    act(async () => {
      field.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, ...init }))
    })
  await enter({ isComposing: true })
  // Safari's commit key comes after the composition
  await enter({ keyCode: 229 })
  expect(onSend).not.toHaveBeenCalled()
  await enter({ keyCode: 13 })
  expect(onSend).toHaveBeenCalledOnce()
  act(() => root.unmount())
})

it('Sheets Ask AI is placed for its width without the mark once the mark has failed', async () => {
  // the label is 80 px; the held space for the mark adds 19 px
  const width = vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockImplementation(function (
    this: HTMLElement,
  ) {
    return this.matches('.ai-ask-trigger') ? 80 + (this.querySelector('span') ? 19 : 0) : 0
  })
  const { AiSelectionAsk } = await import('../src/renderer/ai/AiSelectionAsk')
  const host = document.body.appendChild(document.createElement('div'))
  const root = createRoot(host)
  // 80 px fit to the right of the drag's end, 99 px would not
  const anchor = {
    pointer: { x: 705, y: 80 },
    bounds: { left: 0, top: 0, right: 800, bottom: 600 },
  }
  await act(async () => {
    root.render(
      createElement(AiSelectionAsk, { anchor, range: 'A1:B4', onSend() {}, onDismiss() {} }),
    )
  })
  await vi.dynamicImportSettled()
  await act(async () => {})
  const trigger = host.querySelector<HTMLButtonElement>('.ai-ask-trigger')!
  expect(trigger.style.left).toBe('713px')
  act(() => root.unmount())
  width.mockRestore()
})
