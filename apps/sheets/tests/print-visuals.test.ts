// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
// @vitest-environment jsdom
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { describe, expect, it, vi } from 'vitest'
import { ChartVisual, type ChartMetadata } from '../src/renderer/workbook-visuals/chart-visual'

import {
  collectPrintCss,
  settleVisualNodes,
  snapshotPrintVisuals,
} from '../src/renderer/print-visuals'
import type { InstalledVisualFrame } from '../src/renderer/visual-state'
import type { WorkbookVisualObject } from '../src/shared/desktop-api'

function mount(css: string, body: string): void {
  document.head.innerHTML = `<style>${css}</style>`
  document.body.innerHTML = body
}

const frame = (id: string, kind = 'chart'): InstalledVisualFrame => ({
  visual: { id, sheetId: 's1', kind } as WorkbookVisualObject,
  fromRow: 1,
  fromColumn: 3,
  toRow: 12,
  toColumn: 8,
  marginX: 6,
  marginY: 2,
  width: 480,
  height: 288,
})

describe('collectPrintCss', () => {
  it('keeps the rules that reach the visuals, resolves :root variables, drops hover and strangers', () => {
    mount(
      `:root { --label: #555; --dim: #888; }
       .xlsx-chart { border: 1px solid var(--edge, #ccc); }
       .chart-svg text { fill: var(--label); }
       .chart-svg .axis-label { fill: var(--dim); }
       .xlsx-chart:hover { outline: 1px solid red; }
       .ribbon-button { color: blue; }
       @media (min-width: 10px) { .xlsx-chart figcaption { font-size: 9px; } .elsewhere { color: red; } }`,
      `<div data-print-visual="v1"><figure class="xlsx-chart"><svg class="chart-svg"><text>1</text></svg><figcaption>t</figcaption></figure></div>`,
    )
    const root = document.querySelector('[data-print-visual="v1"]')!
    const css = collectPrintCss(document, [root])
    expect(css).toContain('.xlsx-chart {')
    expect(css).toContain('border: 1px solid #ccc')
    expect(css).toContain('fill: #555')
    expect(css).not.toContain('.axis-label')
    expect(css).not.toContain('hover')
    expect(css).not.toContain('ribbon-button')
    expect(css).toMatch(/@media \(min-width: 10px\) \{\s*\.xlsx-chart figcaption/)
    expect(css).not.toContain('.elsewhere')
    expect(css).not.toContain('var(')
  })

  it('the chart legend keeps its layout rules after a selector list with :where(a, b)', () => {
    mount(
      `:where(button, [role="button"]):not(:disabled) { cursor: pointer; }
       .chart-legend span { display: flex; gap: 5px; }
       .chart-legend i { width: 9px; height: 9px; }`,
      `<div data-print-visual="v1"><div class="chart-legend"><span><i></i>Planned</span><span><i></i>Actual</span><button>x</button></div></div>`,
    )
    const css = collectPrintCss(document, [document.querySelector('[data-print-visual="v1"]')!])
    expect(css).toContain(':where(button, [role="button"]):not(:disabled) {')
    const sheet = new CSSStyleSheet()
    sheet.replaceSync(css)
    expect(Array.from(sheet.cssRules, (rule) => (rule as CSSStyleRule).selectorText)).toEqual([
      ':where(button, [role="button"]):not(:disabled)',
      '.chart-legend span',
      '.chart-legend i',
    ])
  })
})

it("a print waits for a chart's data past two seconds", async () => {
  mount('', '<div data-print-visual="v1"></div>')
  const root = createRoot(document.body.firstElementChild!)
  const frames = [frame('v1')]
  const chart = {
    chartTypes: ['barChart'],
    series: [{ values: [], valuesRef: 'A1:A2', categories: ['Jan', 'Feb'] }],
  } as unknown as ChartMetadata
  let load!: () => void
  const data = new Promise<void>((resolve) => (load = resolve))
  vi.useFakeTimers()
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  const box = vi
    .spyOn(Element.prototype, 'getBoundingClientRect')
    .mockReturnValue(new DOMRect(0, 0, 480, 288))
  try {
    const readVector = () => data.then(() => ({ ref: 'A1:A2', vector: [1, 2] }))
    const chartEditing = { edits: new Map(), onEdit: vi.fn(), readVector }
    const printed = settleVisualNodes(document, frames).then(() =>
      snapshotPrintVisuals(document, frames),
    )
    await vi.advanceTimersByTimeAsync(3000)
    act(() => root.render(createElement(ChartVisual, { chart, visualId: 'v1', chartEditing })))
    await vi.advanceTimersToNextTimerAsync()
    await act(async () => load())
    await vi.advanceTimersToNextTimerAsync()
    expect((await printed).visuals[0]!.html).toContain('chart-svg')
  } finally {
    act(() => root.unmount())
    box.mockRestore()
    vi.unstubAllGlobals()
    vi.useRealTimers()
  }
})

it('a ready chart gives a hairline no extra time', async ({ onTestFinished }) => {
  mount(
    '',
    '<div data-print-visual="line"><div></div></div><div data-print-visual="chart"><figure></figure></div>',
  )
  document.querySelector('figure')!.getBoundingClientRect = () => new DOMRect(0, 0, 480, 288)
  vi.useFakeTimers({ now: 0 })
  onTestFinished(() => void vi.useRealTimers())
  const printed = settleVisualNodes(document, [frame('line', 'shape'), frame('chart')])
  await vi.runAllTimersAsync()
  await printed
  expect(Date.now()).toBeGreaterThanOrEqual(2000)
  expect(Date.now()).toBeLessThan(2100)
})

it('a print waits for a picture that is still loading, but not for ever', async () => {
  const loading = '<div class="xlsx-visual-loading">Loading image…</div>'
  mount('', `<div data-print-visual="v1">${loading}</div>`)
  const box = vi
    .spyOn(Element.prototype, 'getBoundingClientRect')
    .mockReturnValue({ width: 1 } as DOMRect)
  try {
    const node = document.querySelector('[data-print-visual="v1"]')!
    // longer than a node that is missing gets
    setTimeout(() => (node.innerHTML = '<img src="data:,x">'), 150)
    await settleVisualNodes(document, [frame('v1', 'image')], 20)
    expect(snapshotPrintVisuals(document, [frame('v1')]).visuals[0]!.html).toContain('<img')
    node.innerHTML = loading
    await settleVisualNodes(document, [frame('v1', 'image')], 20, 100)
  } finally {
    box.mockRestore()
  }
})

describe('snapshotPrintVisuals', () => {
  it('clones each installed frame without its controls and carries the anchor geometry', () => {
    mount(
      `.xlsx-chart { color: black; }`,
      `<div data-print-visual="v1" class="xlsx-print-visual"><figure class="xlsx-chart" tabindex="0"><svg></svg><button>x</button><div contenteditable="true">label</div></figure></div>
       <div data-print-visual="gone"></div>`,
    )
    const snap = snapshotPrintVisuals(document, [frame('v1'), frame('missing'), frame('gone')])
    expect(snap.visuals).toHaveLength(1)
    const [v] = snap.visuals
    expect(v).toMatchObject({
      id: 'v1',
      fromRow: 1,
      fromColumn: 3,
      toRow: 12,
      toColumn: 8,
      offsetXPx: 6,
      offsetYPx: 2,
      widthPx: 480,
      heightPx: 288,
    })
    expect(v!.html).toContain('data-print-visual="v1"')
    expect(v!.html).not.toContain('<button')
    expect(v!.html).not.toContain('contenteditable')
    expect(v!.html).not.toContain('tabindex')
    expect(snap.css).toContain('.xlsx-chart')
  })

  it('returns nothing (and no css) when no visual is in the document', () => {
    mount('.xlsx-chart { color: black; }', '<p>no floats</p>')
    expect(snapshotPrintVisuals(document, [frame('v1')])).toEqual({ visuals: [], css: '' })
  })
})
