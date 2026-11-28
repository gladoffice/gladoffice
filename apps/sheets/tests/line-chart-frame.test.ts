// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
import { createElement } from 'react'
import { flushSync } from 'react-dom'
import { createRoot } from 'react-dom/client'
import { expect, it, vi } from 'vitest'
import { AreaChart, LineChart } from '../src/renderer/workbook-visuals/line-charts'

it.each([
  ['Line', LineChart],
  ['Area', AreaChart],
] as const)('%s paints the plot behind a selectable value axis', (_name, Chart) => {
  const parent = document.createElement('div')
  const host = parent.appendChild(document.createElement('div'))
  const root = createRoot(host)
  const select = vi.fn()
  const parentClick = vi.fn()
  parent.addEventListener('click', parentClick)
  try {
    flushSync(() =>
      root.render(
        createElement(Chart, {
          seriesList: [{ name: 'Sales', categories: ['A', 'B'], values: [0, 20] }],
          plotAreaFill: '#dedede',
          valueAxis: { min: 0, max: 20, majorUnit: 10 },
          onElement: select,
        }),
      ),
    )
    const svg = host.querySelector('svg.chart-svg[role="img"]')!
    expect(svg.firstElementChild?.getAttribute('fill')).toBe('#dedede')
    const labels = [...svg.querySelectorAll('.axis-label')]
    expect(labels.map((label) => label.textContent)).toEqual(['0', '10', '20'])
    labels[1]!.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    expect(select).toHaveBeenCalledExactlyOnceWith({ kind: 'value-axis' })
    expect(parentClick).not.toHaveBeenCalled()
  } finally {
    root.unmount()
  }
})
