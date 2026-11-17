// SPDX-License-Identifier: Apache-2.0
// An editor frame never takes focus from the shell on its own. Inside its frame
// an editor moves focus freely while the frame has focus, while it handles a key
// or pointer press of the user, or while the shell hands focus over (every
// editor's EditorHandle.focus focuses synchronously). Any other programmatic
// focus() is ignored: a library refocusing its hidden input after a selection
// update (Univer does, ~150 ms after a ribbon press) would otherwise pull focus
// out of the shell's menus, palette and dialogs.
// A focus the shell hands over shows no focus ring (docs/spec/shell.md, Focus).

/** `focusVisible` is in every engine but not yet in TypeScript's DOM types */
type RinglessFocusOptions = FocusOptions & { focusVisible?: boolean }

/**
 * Runs `run`, in which every focus() in `win` shows no focus ring: the shell handing an editor
 * the focus, in its frame or in the page, is not the user's keyboard focus. A browser shows a
 * script's focus as keyboard focus when no pointer press came first (a new frame, a dropped
 * file, an opened link); a Tab press later shows the ring as usual.
 */
export function focusWithoutRing(win: Window & typeof globalThis, run: () => void): void {
  const proto = win.HTMLElement.prototype
  const focus = proto.focus
  proto.focus = function (this: HTMLElement, options?: FocusOptions) {
    focus.call(this, { ...options, focusVisible: false } as RinglessFocusOptions)
  }
  try {
    run()
  } finally {
    proto.focus = focus
  }
}

export function installFocusGuard(
  win: Window & typeof globalThis,
  frameHasFocus: () => boolean = () => win.document.hasFocus(),
): { handOver(run: () => void): void; uninstall(): void } {
  let handingOver = false
  let pressing = false
  let release: ReturnType<typeof setTimeout> | undefined
  // A press allows focus while its own handlers run, not a moment later.
  const press = () => {
    pressing = true
    clearTimeout(release)
    release = setTimeout(() => (pressing = false), 0)
  }
  const proto = win.HTMLElement.prototype
  const native = proto.focus
  proto.focus = function (this: HTMLElement, options?: FocusOptions) {
    if (handingOver) native.call(this, options)
    else if (frameHasFocus() || pressing) native.call(this, options)
  }
  win.addEventListener('pointerdown', press, true)
  win.addEventListener('keydown', press, true)
  return {
    handOver(run) {
      handingOver = true
      try {
        focusWithoutRing(win, run)
      } finally {
        handingOver = false
      }
    },
    uninstall() {
      proto.focus = native
      clearTimeout(release)
      win.removeEventListener('pointerdown', press, true)
      win.removeEventListener('keydown', press, true)
    },
  }
}
