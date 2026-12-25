// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
import { expect, it, vi } from 'vitest'
import { ScrollTimer, type Scene, type Viewport } from '@univerjs/engine-render'
import { installEdgeScroll } from '../src/renderer/edge-scroll'

it('a range drawn in the last column in view does not scroll the grid; at the edge it does', () => {
  installEdgeScroll()
  const scrollByViewportDeltaVal = vi.fn()
  const view = {
    left: 46,
    top: 20,
    width: 344,
    height: 560,
    scrollByViewportDeltaVal,
    transScroll2ViewportScrollValue: () => ({ x: 0, y: 0 }),
  } as unknown as Viewport
  const timer = ScrollTimer.create({} as Scene)
  timer.startScroll(344, 60, view)
  timer.stopScroll()
  expect(scrollByViewportDeltaVal).not.toHaveBeenCalled()
  timer.startScroll(385, 60, view)
  timer.dispose()
  expect(scrollByViewportDeltaVal).toHaveBeenCalledWith({ viewportScrollX: 10, viewportScrollY: 0 })
})
