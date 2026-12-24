// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// A finger on the grid (docs/spec/editors/spreadsheet.md, Touch): what Univer's canvas gets
// of a finger's press, and the scroll command a drag sends. Univer itself is stood in for;
// e2e/web/phone-touch.spec.ts has the real grid.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { installTouchScroll } from '../src/renderer/touch-scroll'
import type { UniverRuntime } from '../src/renderer/univer-state'

let host: HTMLElement
let canvas: HTMLCanvasElement
/** the events Univer's canvas got */
let got: string[]
let under: object
const cells = { oKey: '__SpreadsheetRender__' }
const executeCommand = vi.fn(async (_id: string, _params: object) => true)
let dispose: () => void

beforeEach(() => {
  vi.useFakeTimers()
  host = document.body.appendChild(document.createElement('div'))
  canvas = host.appendChild(document.createElement('canvas'))
  got = []
  for (const type of ['pointerdown', 'pointermove', 'pointerup', 'pointercancel'])
    canvas.addEventListener(type, (e) =>
      got.push(`${type} ${(e as PointerEvent).clientX},${(e as PointerEvent).clientY}`),
    )
  under = cells
  const render = {
    engine: { getCanvasElement: () => canvas },
    mainComponent: cells,
    scene: { pick: () => under, scaleX: 2, scaleY: 2 },
  }
  dispose = installTouchScroll(
    {
      univerAPI: { getActiveWorkbook: () => ({ getId: () => 'book' }), executeCommand },
      univer: { __getInjector: () => ({ get: () => ({ getRenderById: () => render }) }) },
    } as unknown as UniverRuntime,
    host,
  )
})
afterEach(() => {
  dispose()
  host.remove()
  executeCommand.mockClear()
  vi.useRealTimers()
})

const send = (type: string, clientX: number, clientY: number, init: PointerEventInit = {}) =>
  canvas.dispatchEvent(
    new PointerEvent(type, {
      bubbles: true,
      pointerId: 1,
      pointerType: 'touch',
      isPrimary: (init.pointerId ?? 1) === 1,
      clientX,
      clientY,
      ...init,
    }),
  )

describe('a finger on the grid', () => {
  it('a one-finger drag scrolls the grid and selects nothing', () => {
    send('pointerdown', 100, 300)
    send('pointermove', 100, 294)
    expect(executeCommand).not.toHaveBeenCalled()
    send('pointermove', 90, 200)
    send('pointermove', 90, 220)
    send('pointerup', 90, 220)
    expect(executeCommand.mock.calls).toEqual([
      ['sheet.command.set-scroll-relative', { offsetX: 5, offsetY: 50 }],
      ['sheet.command.set-scroll-relative', { offsetX: 0, offsetY: -10 }],
    ])
    expect(got).toEqual([])
    // and the next press is a new one
    send('pointerdown', 10, 10)
    send('pointerup', 10, 10)
    expect(got).toEqual(['pointerdown 10,10', 'pointerup 10,10'])
  })

  it('a tap reaches Univer as one press where the finger came down', () => {
    send('pointerdown', 100, 300)
    expect(got).toEqual([])
    send('pointermove', 103, 302)
    send('pointerup', 103, 302)
    expect(got).toEqual(['pointerdown 100,300', 'pointerup 103,302'])
    expect(executeCommand).not.toHaveBeenCalled()
  })

  it('a finger held still selects as it moves on', () => {
    send('pointerdown', 100, 300)
    vi.advanceTimersByTime(500)
    send('pointermove', 100, 400)
    send('pointerup', 100, 400)
    expect(got).toEqual(['pointerdown 100,300', 'pointermove 100,400', 'pointerup 100,400'])
    expect(executeCommand).not.toHaveBeenCalled()
  })

  it("Android's own long press, which may come first, selects too", () => {
    send('pointerdown', 100, 300)
    canvas.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true }))
    send('pointermove', 100, 400)
    vi.advanceTimersByTime(1000)
    send('pointerup', 100, 400)
    expect(got).toEqual(['pointerdown 100,300', 'pointermove 100,400', 'pointerup 100,400'])
    expect(executeCommand).not.toHaveBeenCalled()
  })

  it('a second finger while the first one selects leaves the first its release', () => {
    send('pointerdown', 100, 300)
    vi.advanceTimersByTime(500)
    send('pointerdown', 200, 300, { pointerId: 2 })
    send('pointermove', 100, 400)
    send('pointerup', 100, 400)
    expect(got.slice(-2)).toEqual(['pointermove 100,400', 'pointerup 100,400'])
    expect(executeCommand).not.toHaveBeenCalled()
  })

  it('a second finger, or a press the system takes, changes nothing', () => {
    send('pointerdown', 100, 300)
    send('pointerdown', 200, 300, { pointerId: 2 })
    send('pointerup', 200, 300, { pointerId: 2 })
    send('pointercancel', 100, 300)
    vi.advanceTimersByTime(1000)
    expect(got).toEqual([])
    expect(executeCommand).not.toHaveBeenCalled()
  })

  it('the fill handle, the scroll bars, the headers, a mouse and a pen keep their drags', () => {
    const drag = (init?: PointerEventInit) => {
      got = []
      send('pointerdown', 100, 300, init)
      send('pointermove', 100, 400, init)
      send('pointerup', 100, 400, init)
      return got.length
    }
    expect(drag({ pointerType: 'mouse' })).toBe(3)
    expect(drag({ pointerType: 'pen' })).toBe(3)
    for (const oKey of [
      '__SpreadsheetSelectionFillControl__1',
      '__verticalThumbRect__',
      '__SpreadsheetColumnHeader__',
    ]) {
      under = { oKey }
      expect(drag(), oKey).toBe(3)
    }
    // the selection's border lies over the cells: a finger there scrolls too
    under = { oKey: '__SpreadsheetSelectionTopControl__1' }
    expect(drag()).toBe(0)
    expect(executeCommand).toHaveBeenCalledTimes(1)
  })
})
