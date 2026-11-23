// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// The long press that opens a button's menu (docs/spec/image-editor.md, Tool rail;
// docs/spec/editors.md, View tools).
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  LONG_PRESS_MS,
  PRESS_IDLE,
  pressStep,
  startPress,
  type PressEvent,
  type PressState,
} from '../src/press-menu'

/** the actions a run of events gives */
function actions(events: PressEvent[]) {
  let state: PressState = PRESS_IDLE
  return events.map((event) => {
    const step = pressStep(state, event)
    state = step.state
    return step.action
  })
}

describe('press menu state machine', () => {
  it('a press that is not on the current group chooses on a short release and opens the menu at the threshold', () => {
    expect(actions([{ type: 'down', current: false }, { type: 'up', over: 'trigger' }])).toEqual([
      null,
      'chooseTrigger',
    ])
    // a short press let go elsewhere is no click
    expect(actions([{ type: 'down', current: false }, { type: 'up', over: 'elsewhere' }])).toEqual([
      null,
      null,
    ])
    expect(actions([{ type: 'down', current: false }, { type: 'timer' }])).toEqual([null, 'open'])
  })

  it("a release after the menu opened chooses the item under it, the trigger's default or nothing", () => {
    const held = [{ type: 'down', current: false }, { type: 'timer' }] as const
    expect(actions([...held, { type: 'up', over: 'item' }])).toEqual([null, 'open', 'chooseItem'])
    expect(actions([...held, { type: 'up', over: 'trigger' }])).toEqual([
      null,
      'open',
      'chooseTrigger',
    ])
    expect(actions([...held, { type: 'up', over: 'elsewhere' }])).toEqual([null, 'open', null])
    expect(actions([...held, { type: 'cancel' }])).toEqual([null, 'open', null])
  })

  it('a press on the current group opens the menu at once and a release on the trigger changes nothing', () => {
    expect(actions([{ type: 'down', current: true }, { type: 'up', over: 'trigger' }])).toEqual([
      'open',
      null,
    ])
    expect(actions([{ type: 'down', current: true }, { type: 'up', over: 'item' }])).toEqual([
      'open',
      'chooseItem',
    ])
    // the timer after an open does nothing more
    expect(actions([{ type: 'down', current: true }, { type: 'timer' }])).toEqual(['open', null])
  })
})

describe('startPress', () => {
  afterEach(() => {
    // a fake timer left would keep a press's click swallow on the window
    if (vi.isFakeTimers()) vi.runOnlyPendingTimers()
    vi.useRealTimers()
    document.body.replaceChildren()
  })

  function setup(current = false) {
    document.body.innerHTML =
      '<button id="t">T</button><div id="menu"><button data-item="a">A</button></div><p id="out">x</p>'
    const trigger = document.getElementById('t')!
    const calls: string[] = []
    trigger.addEventListener('pointerdown', (e) =>
      startPress(e, {
        current,
        open: () => calls.push('open'),
        chooseTrigger: () => calls.push('trigger'),
        chooseItem: (item) => calls.push(`item:${(item as HTMLElement).dataset.item}`),
        itemOf: (el) => el.closest('[data-item]'),
      }),
    )
    const pointer = (type: string, target: Element) =>
      target.dispatchEvent(
        new PointerEvent(type, { bubbles: true, button: 0, pointerId: 1, isPrimary: true }),
      )
    return { trigger, calls, pointer }
  }

  it('opens at the threshold, not on release, and a release on an item chooses it', () => {
    vi.useFakeTimers()
    const { trigger, calls, pointer } = setup()
    pointer('pointerdown', trigger)
    vi.advanceTimersByTime(LONG_PRESS_MS - 1)
    expect(calls).toEqual([])
    vi.advanceTimersByTime(1)
    expect(calls).toEqual(['open'])
    pointer('pointerup', document.querySelector('[data-item]')!)
    expect(calls).toEqual(['open', 'item:a'])
  })

  it('a short press chooses the trigger and swallows the click that follows', () => {
    vi.useFakeTimers()
    const { trigger, calls, pointer } = setup()
    const clicked = vi.fn()
    trigger.addEventListener('click', clicked)
    pointer('pointerdown', trigger)
    pointer('pointerup', trigger)
    trigger.click()
    expect(calls).toEqual(['trigger'])
    expect(clicked).not.toHaveBeenCalled()
    // a later click (the keyboard's) reaches the button
    vi.runAllTimers()
    trigger.click()
    expect(clicked).toHaveBeenCalledOnce()
  })

  it('on the current trigger the menu opens on pointer down and a release elsewhere keeps it', () => {
    const { trigger, calls, pointer } = setup(true)
    pointer('pointerdown', trigger)
    expect(calls).toEqual(['open'])
    pointer('pointerup', document.getElementById('out')!)
    expect(calls).toEqual(['open'])
  })
})
