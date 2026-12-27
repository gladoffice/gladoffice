// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// The History panel under Layers (docs/spec/image-editor.md, History panel and Acceptance).
import panel from '../src/HistoryPanel.svelte?raw'
import { fireEvent, waitFor } from '@testing-library/svelte'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { PictureDoc } from '../src/doc'
import { adjust } from '../src/packs/adjust'
import { at, mountEditor, solid, stubBrowser } from './harness'

beforeEach(stubBrowser)
afterEach(() => {
  document.body.innerHTML = ''
  vi.restoreAllMocks()
})

function setup() {
  const doc = new PictureDoc(4, 4, solid(4, 4, [0, 0, 0, 255]))
  const mounted = mountEditor({ doc, packs: [adjust] })
  const paint = (label: 'brush' | 'stepFill' | 'curves', value: number) =>
    mounted.edit(() => doc.edit(label, (p) => p.data.fill(value)))
  const rows = () => [
    ...mounted.$('[data-pe-panel="history"]')!.querySelectorAll<HTMLButtonElement>('button'),
  ]
  const state = () =>
    rows().map(
      (row) =>
        `${row.textContent!.trim()}${row.getAttribute('aria-current') ? '*' : ''}${row.classList.contains('pe-undone') ? '-' : ''}`,
    )
  return { paint, rows, state, ...mounted }
}

describe('history panel', () => {
  it('the history panel lists every step and a click jumps back and forward', async () => {
    const { doc, paint, rows, state, $ } = setup()
    await waitFor(() => expect($('[data-pe-panel="history"] h3')).toBeTruthy())
    expect($('[data-pe-panel="history"] h3')!.textContent).toBe('History')
    // the panel's list loads right after the first paint (Budgets)
    await waitFor(() => expect(state()).toEqual(['Open*']))
    paint('brush', 10)
    paint('stepFill', 20)
    paint('curves', 30)
    await waitFor(() => expect(state()).toEqual(['Open', 'Brush', 'Fill', 'Curves*']))
    // back to the opening state: every step dimmed
    await fireEvent.click(rows()[0]!)
    expect(doc.history.position).toBe(0)
    expect(at(doc.layer.pixels, 1, 1)).toEqual([0, 0, 0, 255])
    await waitFor(() => expect(state()).toEqual(['Open*', 'Brush-', 'Fill-', 'Curves-']))
    // forward to the second step
    await fireEvent.click(rows()[2]!)
    expect(doc.history.position).toBe(2)
    expect(at(doc.layer.pixels, 1, 1)).toEqual([20, 20, 20, 20])
    await waitFor(() => expect(state()).toEqual(['Open', 'Brush', 'Fill*', 'Curves-']))
    // back one
    await fireEvent.click(rows()[1]!)
    expect(at(doc.layer.pixels, 1, 1)).toEqual([10, 10, 10, 10])
    await waitFor(() => expect(state()).toEqual(['Open', 'Brush*', 'Fill-', 'Curves-']))
  })

  it('a change after jumping back drops the undone steps', async () => {
    const { paint, rows, state } = setup()
    paint('brush', 10)
    paint('stepFill', 20)
    paint('curves', 30)
    await waitFor(() => expect(rows().length).toBe(4))
    await fireEvent.click(rows()[1]!)
    await waitFor(() => expect(state()).toEqual(['Open', 'Brush*', 'Fill-', 'Curves-']))
    paint('curves', 40)
    await waitFor(() => expect(state()).toEqual(['Open', 'Brush', 'Curves*']))
  })
})

describe('history rows', () => {
  it("history rows are left-aligned, above the editor's centred buttons", () => {
    // the editor centres its buttons with `.pe-root :where(…) button`; the row rule must be
    // more specific than that (an attribute on top of the scoped class)
    const rule = /\.pe-history button\[data-pe-history-step\] \{([^}]*)\}/.exec(panel)
    expect(rule?.[1]).toMatch(/justify-content: flex-start/)
  })
})

describe('History panel icons', () => {
  it("a step named after a tool shows the tool's icon, a command's step none", async () => {
    const { toolIcon } = await import('../src/tools/registry')
    const { Brush } = await import('../src/vendor/lucide/icons')
    expect(toolIcon('brush')).toBe(Brush)
    expect(toolIcon('selectRect')).toBeDefined()
    expect(toolIcon('mergeDown')).toBeUndefined()
    expect(toolIcon('toString')).toBeUndefined()
  })
})
