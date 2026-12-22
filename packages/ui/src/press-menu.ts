// SPDX-License-Identifier: Apache-2.0
// A button with a menu of choices under a long press (docs/spec/image-editor.md, Tool rail;
// docs/spec/editors.md, View tools): the image editor's rail groups and the view tools'
// Zoom. `pressStep` is the pure state machine; `startPress` runs it for one press of a
// mouse, a pen or a finger.

/** how long a press is held before its menu opens (owner decision, 2026-11-23) */
export const LONG_PRESS_MS = 350

/** where the press ended: on one of the menu's choices, on the button, or anywhere else */
export type PressOver = 'item' | 'trigger' | 'elsewhere'

export interface PressState {
  /** pressing: down, the menu not open yet; open: the menu opened during this press */
  readonly phase: 'idle' | 'pressing' | 'open'
  /** the press began on the current choice's button (its menu opens at once) */
  readonly current: boolean
}

export type PressEvent =
  | { readonly type: 'down'; readonly current: boolean }
  | { readonly type: 'timer' }
  | { readonly type: 'up'; readonly over: PressOver }
  | { readonly type: 'cancel' }

/** what to do now: open the menu, choose the button's own (shown) choice, the item under the release, or nothing */
export type PressAction = 'open' | 'chooseTrigger' | 'chooseItem' | null

export const PRESS_IDLE: PressState = { phase: 'idle', current: false }

/**
 * One step of a press. Not on the current button: a short press chooses its shown choice;
 * held `LONG_PRESS_MS`, the menu opens, and the release chooses the item under it, the
 * button's choice (the menu stays open) or nothing. On the current button the menu opens
 * at once and a release on the button changes nothing. An item chosen closes the menu (the
 * caller's part); the other releases leave it open.
 */
export function pressStep(
  state: PressState,
  event: PressEvent,
): { state: PressState; action: PressAction } {
  switch (event.type) {
    case 'down':
      return event.current
        ? { state: { phase: 'open', current: true }, action: 'open' }
        : { state: { phase: 'pressing', current: false }, action: null }
    case 'timer':
      return state.phase === 'pressing'
        ? { state: { ...state, phase: 'open' }, action: 'open' }
        : { state, action: null }
    case 'up': {
      const action: PressAction =
        state.phase === 'pressing'
          ? event.over === 'trigger'
            ? 'chooseTrigger'
            : null
          : state.phase === 'open'
            ? event.over === 'item'
              ? 'chooseItem'
              : event.over === 'trigger' && !state.current
                ? 'chooseTrigger'
                : null
            : null
      return { state: PRESS_IDLE, action }
    }
    case 'cancel':
      return { state: PRESS_IDLE, action: null }
  }
}

export interface PressHandlers {
  /** the press began on the current choice's button */
  current?: boolean
  open: () => void
  chooseTrigger: () => void
  chooseItem: (item: Element) => void
  /** the menu item an element under the release is in, or null */
  itemOf: (element: Element) => Element | null
}

/**
 * Runs one press from the button's primary `pointerdown`. The release is read from the point
 * under the pointer, not from the event's target, so a finger (whose pointer the button
 * captures) can slide onto a menu item; the click that follows the release is swallowed, so
 * a button's own `onclick` acts only for the keyboard. A caller that starts the press after the
 * event is over names the button: the event has forgotten it.
 */
export function startPress(
  event: PointerEvent,
  handlers: PressHandlers,
  trigger = event.currentTarget as Element,
): void {
  let state = PRESS_IDLE
  const run = (next: PressEvent, item?: Element | null): void => {
    const step = pressStep(state, next)
    state = step.state
    if (step.action === 'open') handlers.open()
    else if (step.action === 'chooseTrigger') handlers.chooseTrigger()
    else if (step.action === 'chooseItem' && item) handlers.chooseItem(item)
  }
  const timer = setTimeout(() => run({ type: 'timer' }), LONG_PRESS_MS)
  const done = (): void => {
    clearTimeout(timer)
    window.removeEventListener('pointerup', up, true)
    window.removeEventListener('pointercancel', cancel, true)
  }
  const up = (e: PointerEvent): void => {
    if (e.pointerId !== event.pointerId) return
    done()
    const at =
      (typeof document.elementFromPoint === 'function'
        ? document.elementFromPoint(e.clientX, e.clientY)
        : null) ?? (e.target instanceof Element ? e.target : null)
    const item = at && handlers.itemOf(at)
    run(
      { type: 'up', over: item ? 'item' : at && trigger.contains(at) ? 'trigger' : 'elsewhere' },
      item,
    )
    // the click this release makes on the button is the press's, not a second choice (a
    // release elsewhere clicks a common ancestor, which chooses nothing)
    const swallow = (c: Event): void => {
      c.preventDefault()
      c.stopImmediatePropagation()
    }
    trigger.addEventListener('click', swallow, { capture: true, once: true })
    setTimeout(() => trigger.removeEventListener('click', swallow, true))
  }
  const cancel = (e: PointerEvent): void => {
    if (e.pointerId !== event.pointerId) return
    done()
    run({ type: 'cancel' })
  }
  window.addEventListener('pointerup', up, true)
  window.addEventListener('pointercancel', cancel, true)
  run({ type: 'down', current: handlers.current ?? false })
}
