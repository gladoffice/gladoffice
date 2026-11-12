// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest'
import { scrollIntoViewGently } from '../src/scroll-into-view'

afterEach(() => vi.unstubAllGlobals())

function reduced(matches: boolean) {
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: query === '(prefers-reduced-motion: reduce)' && matches,
  }))
}

it('a smooth scroll into view jumps instead when the reader asks for reduced motion', () => {
  const node = document.createElement('div')
  node.scrollIntoView = vi.fn()
  reduced(false)
  scrollIntoViewGently(node, { block: 'center' })
  expect(node.scrollIntoView).toHaveBeenLastCalledWith({ block: 'center', behavior: 'smooth' })
  reduced(true)
  scrollIntoViewGently(node, { block: 'center' })
  expect(node.scrollIntoView).toHaveBeenLastCalledWith({ block: 'center', behavior: 'auto' })
  // nothing to scroll: no error
  scrollIntoViewGently(null)
  scrollIntoViewGently(undefined)
})
