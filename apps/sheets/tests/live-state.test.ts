// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// docs/spec/editors/spreadsheet-screen.md, A new PivotTable: the assistant's Edit PivotTable
// reaches the slicers there are now, not those of the App's first render.
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, it } from 'vitest'
import { useLiveState } from '../src/renderer/app/live-state'

it('a function kept from the first render reads and changes the panels there are now', () => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
  let first: { read: () => readonly string[]; set: (to: string[]) => void } | undefined
  let shown: readonly string[] = []
  function App() {
    const [panels, setPanels, live] = useLiveState<readonly string[]>([])
    shown = panels
    first ??= { read: () => live.current, set: (to) => setPanels((now) => [...now, ...to]) }
    return null
  }
  const root = createRoot(document.createElement('div'))
  act(() => root.render(createElement(App)))
  act(() => first!.set(['Region']))
  expect(first!.read()).toEqual(['Region'])
  act(() => {
    first!.set(['Rep'])
    expect(first!.read(), 'before the next render').toEqual(['Region', 'Rep'])
  })
  expect(shown).toEqual(['Region', 'Rep'])
  act(() => root.unmount())
})
