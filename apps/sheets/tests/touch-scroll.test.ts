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
const view = { viewportScrollX: 0, viewportScrollY: 0 }
const executeCommand = vi.fn(async (_id: string, { offsetX, offsetY }) => {
  view.viewportScrollX = Math.max(0, view.viewportScrollX + offsetX)
  view.viewportScrollY = Math.max(0, view.viewportScrollY + offsetY)
  return true
})
const scene = {
  pick: ({ x, y }: { x: number; y: number }) => pick(x, y),
  getMainViewport: () => view,
  scaleX: 2,
  scaleY: 2,
}
const sheet = { zoom: (ratio: number) => (scene.scaleX = scene.scaleY = ratio) }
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
  sheet.zoom(2)
  view.viewportScrollX = view.viewportScrollY = 0
  const render = {
    engine: { getCanvasElement: () => canvas },
    mainComponent: cells,
    scene,
  }
  dispose = installTouchScroll(
    {
      univerAPI: {
        getActiveWorkbook: () => ({ getId: () => 'book', getActiveSheet: () => sheet }),
        executeCommand,
      },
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
  vi.unstubAllGlobals()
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

  function swipe() {
    send('pointerdown', 100, 300)
    vi.advanceTimersByTime(16)
    send('pointermove', 100, 268)
    send('pointerup', 100, 268)
  }

  it('a swipe glides more slowly to a stop', () => {
    swipe()
    expect(view.viewportScrollY).toBe(16)
    vi.advanceTimersToNextFrame()
    const first = view.viewportScrollY - 16
    expect(first).toBeCloseTo(15.48)
    vi.advanceTimersToNextFrame()
    const second = view.viewportScrollY - 16 - first
    expect(second).toBeGreaterThan(0)
    expect(second).toBeLessThan(first)
    vi.runAllTimers()
    expect(view.viewportScrollY).toBeCloseTo(256, -1)
  })

  it('a touch stops the glide', () => {
    swipe()
    vi.advanceTimersToNextFrame()
    const y = view.viewportScrollY
    send('pointerdown', 100, 100, {}, document.body)
    vi.advanceTimersToNextFrame()
    expect(view.viewportScrollY).toBe(y)
  })

  it('a swipe the system cancels does not glide', () => {
    send('pointerdown', 100, 300)
    send('pointermove', 100, 200)
    send('pointercancel', 100, 200)
    vi.runAllTimers()
    expect(view.viewportScrollY).toBe(50)
    expect(got).toEqual([])
  })

  it('the grid edge stops the glide', () => {
    view.viewportScrollY = 20
    send('pointerdown', 100, 100)
    vi.advanceTimersByTime(16)
    send('pointermove', 100, 132)
    send('pointerup', 100, 132)
    vi.runAllTimers()
    expect(view.viewportScrollY).toBe(0)
    expect(executeCommand.mock.calls.length).toBeLessThanOrEqual(3)
  })

  it('reduced motion stops the glide', () => {
    vi.stubGlobal('matchMedia', () => ({ matches: true }))
    swipe()
    vi.runAllTimers()
    expect(view.viewportScrollY).toBe(16)
  })

  it('closing the workbook stops the glide', () => {
    swipe()
    dispose()
    vi.runAllTimers()
    expect(view.viewportScrollY).toBe(16)
  })

  it('a pinch keeps the sheet point between the fingers within the zoom limits', () => {
    canvas.getBoundingClientRect = () => new DOMRect(20, 40, 600, 500)
    view.viewportScrollX = 1000
    view.viewportScrollY = 3000
    send('pointerdown', 100, 300)
    send('pointerdown', 200, 300, { pointerId: 2 })
    send('pointermove', 250, 300, { pointerId: 2 })
    expect(scene.scaleX).toBe(3)
    expect(view.viewportScrollX + 155 / scene.scaleX).toBeCloseTo(1065)
    expect(view.viewportScrollY + 260 / scene.scaleY).toBeCloseTo(3130)
    send('pointermove', 30, 300)
    expect(scene.scaleX).toBe(4)
    send('pointermove', 249, 300)
    expect(scene.scaleX).toBe(0.1)
    expect(view.viewportScrollY + 260 / scene.scaleY).toBeCloseTo(3130)
  })

  it('lifting either finger ends the pinch without a tap or glide', () => {
    send('pointerdown', 100, 300)
    send('pointerdown', 200, 300, { pointerId: 2 })
    send('pointerup', 200, 300, { pointerId: 2 })
    send('pointermove', 100, 200)
    send('pointerup', 100, 200)
    vi.runAllTimers()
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
    vi.runAllTimers()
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
