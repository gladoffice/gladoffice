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
let pick: (x: number, y: number) => object
const cells = { oKey: '__SpreadsheetRender__' }
const executeCommand = vi.fn(async (_id: string, _params: object) => true)
let selections: object[]
const setSelections = vi.fn()
const range = (startRow: number, endRow: number, startColumn = 0, endColumn = 0) => ({
  range: { startRow, endRow, startColumn, endColumn },
})
let dispose: () => void

beforeEach(() => {
  vi.useFakeTimers()
  host = document.body.appendChild(document.createElement('div'))
  host.setPointerCapture = vi.fn()
  canvas = host.appendChild(document.createElement('canvas'))
  got = []
  for (const type of ['pointerdown', 'pointermove', 'pointerup', 'pointercancel'])
    canvas.addEventListener(type, (e) =>
      got.push(
        `${type}${(e as PointerEvent).button === 2 ? ' right' : ''} ${(e as PointerEvent).clientX},${(e as PointerEvent).clientY}`,
      ),
    )
  selections = [range(1, 1)]
  under = cells
  pick = () => under
  const render = {
    engine: { getCanvasElement: () => canvas },
    mainComponent: cells,
    scene: { pick: ({ x, y }: { x: number; y: number }) => pick(x, y), scaleX: 2, scaleY: 2 },
  }
  dispose = installTouchScroll(
    {
      univerAPI: { getActiveWorkbook: () => ({ getId: () => 'book' }), executeCommand },
      univer: {
        __getInjector: () => ({
          get: () => ({
            getRenderById: () => render,
            getCurrentSelections: () => selections,
            setSelections,
          }),
        }),
      },
    } as unknown as UniverRuntime,
    host,
  )
})
afterEach(() => {
  dispose()
  host.remove()
  executeCommand.mockClear()
  setSelections.mockClear()
  vi.useRealTimers()
})

const send = (
  type: string,
  clientX: number,
  clientY: number,
  init: PointerEventInit = {},
  target: Element = canvas,
) =>
  target.dispatchEvent(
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

  it('the fill handle, the scroll bars, a mouse and a pen keep their drags', () => {
    const drag = (init?: PointerEventInit) => {
      got = []
      send('pointerdown', 100, 300, init)
      send('pointermove', 100, 400, init)
      send('pointerup', 100, 400, init)
      return got.length
    }
    expect(drag({ pointerType: 'mouse' })).toBe(3)
    expect(drag({ pointerType: 'pen' })).toBe(3)
    for (const oKey of ['__SpreadsheetSelectionFillControl__1', '__verticalThumbRect__']) {
      under = { oKey }
      expect(drag(), oKey).toBe(3)
    }
    // the selection's border lies over the cells: a finger there scrolls too
    under = { oKey: '__SpreadsheetSelectionTopControl__1' }
    expect(drag()).toBe(0)
    expect(executeCommand).toHaveBeenCalledTimes(1)
  })

  it('a finger held still and lifted opens the menu, and a range it was on stays selected', () => {
    const press = (y = 300) => {
      got = []
      send('pointerdown', 100, 300)
      vi.advanceTimersByTime(500)
      selections = [range(3, 3)]
      send('pointerup', 100, y)
      vi.advanceTimersByTime(0)
      return got.filter((event) => event.includes('right'))
    }
    selections = [range(8, 9)]
    expect(press()).toEqual(['pointerdown right 100,300', 'pointerup right 100,300'])
    expect(setSelections).not.toHaveBeenCalled()
    const kept = (selections = [range(1, 5)])
    press()
    expect(setSelections).toHaveBeenCalledWith(kept)
    expect(press(400), 'moved on, it selected').toEqual([])
    under = { oKey: '__SpreadsheetColumnHeader__' }
    expect(press()).toHaveLength(2)
  })

  it('a finger held still on a sheet tab opens its menu, which an iPhone does not ask for', () => {
    const tab = host.appendChild(document.createElement('div'))
    tab.dataset['uComp'] = 'slide-tab-item'
    const menu = vi.fn()
    tab.addEventListener('contextmenu', menu)
    send('pointerdown', 10, 10, {}, tab)
    vi.advanceTimersByTime(500)
    send('pointerup', 10, 10, {}, tab)
    vi.advanceTimersByTime(0)
    expect(menu).toHaveBeenCalledTimes(1)
  })

  it('a swipe over the sheet tabs opens no sheet; a tap and a held finger do', () => {
    const tab = host.appendChild(document.createElement('div'))
    tab.dataset['uComp'] = 'slide-tab-item'
    tab.setAttribute('aria-selected', 'false')
    const opened = vi.fn()
    tab.addEventListener('pointerdown', opened)
    // the browser takes the swipe where the tabs scroll
    send('pointerdown', 100, 10, {}, tab)
    send('pointermove', 80, 10, {}, tab)
    send('pointercancel', 80, 10, {}, tab)
    send('pointerdown', 100, 10, {}, tab)
    send('pointermove', 60, 10, {}, tab)
    send('pointerup', 60, 10, {}, tab)
    vi.advanceTimersByTime(1000)
    expect(opened).not.toHaveBeenCalled()
    send('pointerdown', 100, 10, {}, tab)
    send('pointerup', 102, 10, {}, tab)
    expect(opened).toHaveBeenCalledTimes(1)
    send('pointerdown', 100, 10, {}, tab)
    vi.advanceTimersByTime(500)
    expect(opened).toHaveBeenCalledTimes(2)
    send('pointerup', 100, 10, {}, tab)
    expect(opened).toHaveBeenCalledTimes(2)
    // Android's own long press
    send('pointerdown', 100, 10, {}, tab)
    tab.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true }))
    send('pointercancel', 100, 10, {}, tab)
    expect(opened).toHaveBeenCalledTimes(3)
    // the open sheet's tab follows a held finger, which is Univer's to see
    tab.setAttribute('aria-selected', 'true')
    send('pointerdown', 100, 10, {}, tab)
    expect(opened).toHaveBeenCalledTimes(4)
    send('pointerup', 100, 10, {}, tab)
    expect(opened).toHaveBeenCalledTimes(4)
  })

  it('a finger on a header hovers first, which is when Univer shows the grip of an edge', () => {
    under = { oKey: '__SpreadsheetColumnHeader__' }
    send('pointerdown', 100, 10)
    send('pointermove', 140, 10)
    send('pointerup', 140, 10)
    expect(got).toEqual([
      'pointermove 100,10',
      'pointerdown 100,10',
      'pointermove 140,10',
      'pointerup 140,10',
    ])
  })

  it("a drag from beside the fill handle fills, and a tap there is the cell's", () => {
    pick = (x, y) =>
      Math.hypot(x - 108, y - 292) < 3 ? { oKey: '__SpreadsheetSelectionFillControl__1' } : cells
    send('pointerdown', 100, 300)
    send('pointermove', 100, 340)
    send('pointerup', 100, 340)
    expect(got[0]).toBe('pointerdown 108,292')
    expect(got.at(-1)).toBe('pointerup 100,340')
    expect(executeCommand).not.toHaveBeenCalled()
    got = []
    send('pointerdown', 100, 300)
    send('pointerup', 100, 300)
    expect(got).toEqual(['pointerdown 100,300', 'pointerup 100,300'])
  })

  it('a finger passing over a picture scrolls, a tap selects it, and it hears of neither', () => {
    const picture = host.appendChild(document.createElement('div'))
    picture.className = 'shape-editable'
    picture.tabIndex = 0
    const heard = vi.fn()
    for (const type of ['pointerdown', 'pointermove', 'pointerup'])
      picture.addEventListener(type, heard)
    // the grid has captured the finger: what follows the press comes to it
    send('pointerdown', 100, 300, {}, picture)
    expect(host.setPointerCapture).toHaveBeenCalledWith(1)
    vi.advanceTimersByTime(600)
    send('pointermove', 100, 200, {}, host)
    send('pointerup', 100, 200, {}, host)
    expect(executeCommand).toHaveBeenCalledTimes(1)
    expect(document.activeElement).not.toBe(picture)
    send('pointerdown', 100, 300, {}, picture)
    send('pointerup', 100, 300, {}, host)
    expect(document.activeElement).toBe(picture)
    expect(heard).not.toHaveBeenCalled()
  })

  it('a selected picture has its fingers to itself', () => {
    const picture = host.appendChild(document.createElement('div'))
    picture.className = 'shape-editable selected'
    const heard = vi.fn()
    for (const type of ['pointerdown', 'pointermove', 'pointerup'])
      picture.addEventListener(type, heard)
    send('pointerdown', 100, 300, {}, picture)
    send('pointermove', 100, 200, {}, picture)
    send('pointerup', 100, 200, {}, picture)
    expect(heard).toHaveBeenCalledTimes(3)
    expect(host.setPointerCapture).not.toHaveBeenCalled()
    expect(executeCommand).not.toHaveBeenCalled()
  })

  it('a picture drawn anew under a finger keeps no finger: the scroll and the next tap go on', () => {
    const picture = host.appendChild(document.createElement('div'))
    picture.className = 'shape-editable'
    send('pointerdown', 100, 300, {}, picture)
    expect(host.setPointerCapture).toHaveBeenCalledWith(1)
    picture.remove()
    send('pointermove', 100, 200, {}, host)
    expect(executeCommand).toHaveBeenCalledTimes(1)
    // the lift may never be heard of
    send('pointerdown', 50, 60)
    send('pointerup', 50, 60)
    expect(got).toEqual(['pointerdown 50,60', 'pointerup 50,60'])
  })

  it('a press on a picture never means the fill handle, wherever in the picture it is', () => {
    pick = () => ({ oKey: '__SpreadsheetSelectionFillControl__1' })
    const picture = host.appendChild(document.createElement('div'))
    picture.className = 'shape-editable'
    const down = vi.fn()
    picture.addEventListener('pointerdown', down)
    send('pointerdown', 100, 300, {}, picture)
    send('pointermove', 100, 200, {}, picture)
    expect(down).not.toHaveBeenCalled()
    expect(executeCommand).toHaveBeenCalledTimes(1)
  })
})
