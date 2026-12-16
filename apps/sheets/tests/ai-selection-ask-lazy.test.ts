// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// The selection Ask loads on first use: a failed load never unmounts the workbook's
// controller (docs/spec/ai.md, The AI mark; docs/spec/editors.md, Sheets chrome, First open).
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { act, createElement, useEffect } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, expect, it, vi } from 'vitest'
import { lazyOnUse } from '../src/renderer/lazy-on-use'
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const roots: (() => void)[] = []
afterEach(() => {
  for (const unmount of roots.splice(0)) act(unmount)
  document.body.replaceChildren()
})

function render(element: ReturnType<typeof createElement>) {
  const host = document.body.appendChild(document.createElement('div'))
  const root = createRoot(host)
  act(() => root.render(element))
  roots.push(() => root.unmount())
  return { host, root }
}

it('a part whose load fails renders nothing, keeps the tree mounted and loads on its next use', async () => {
  let attempt = 0
  const Part = lazyOnUse<{ name: string }>(async () => {
    attempt++
    if (attempt === 1) throw new Error('Failed to fetch dynamically imported module')
    return ({ name }) => createElement('b', null, name)
  })
  const disposed = vi.fn()
  function Controller({ show }: { show: number }) {
    // the controller's cleanup disposes the workbook (univer-mount.ts)
    useEffect(() => disposed, [])
    return createElement(
      'div',
      null,
      createElement('i', null, 'grid'),
      show ? createElement(Part, { key: show, name: 'ask' }) : null,
    )
  }
  const { host, root } = render(createElement(Controller, { show: 1 }))
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0))
  })
  expect(host.innerHTML).toBe('<div><i>grid</i></div>')
  expect(disposed).not.toHaveBeenCalled()
  // the next selection mounts it again: loaded this time
  act(() => root.render(createElement(Controller, { show: 0 })))
  act(() => root.render(createElement(Controller, { show: 2 })))
  await vi.waitFor(() => expect(host.innerHTML).toBe('<div><i>grid</i><b>ask</b></div>'))
  expect(attempt).toBe(2)
  expect(disposed).not.toHaveBeenCalled()
})

it('the controller loads the selection Ask with lazyOnUse, never React.lazy', () => {
  const app = readFileSync(join(__dirname, '../src/renderer/App.tsx'), 'utf8')
  expect(app).toMatch(/lazyOnUse\(\s*\(\) =>\s*import\('\.\/ai\/AiSelectionAsk'\)/)
  expect(app).not.toMatch(/\blazy\(\s*\(\) =>\s*import\('\.\/ai\/AiSelectionAsk'\)/)
})
