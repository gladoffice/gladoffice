// SPDX-License-Identifier: Apache-2.0
// The Draw tab (docs/spec/editors.md).
import { expect, it } from 'vitest'
import { ui } from '../uiState.svelte'
import { READY_PENS } from '../../utils/ink'
import { viewportCursor } from './cursor'

const cursor = () =>
  viewportCursor({
    panning: false,
    spaceDown: false,
    painter: ui.painter,
    drawShape: ui.drawShape,
    pen: ui.pen,
  })

it('the canvas cursor is the default once the pen is down', () => {
  ui.pen = READY_PENS[0]!
  expect(cursor()).toBe('crosshair')
  ui.putToolsDown()
  expect(cursor()).toBeUndefined()
  ui.pen = 'eraser'
  expect(cursor()).toBe('crosshair')
  ui.putToolsDown()
  expect(cursor()).toBeUndefined()
})
