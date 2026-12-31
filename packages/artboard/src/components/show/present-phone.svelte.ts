// SPDX-License-Identifier: Apache-2.0
/**
 * The phone remote in Present (docs/spec/phone-remote.md): its panel lies on the audience's
 * screen, so it goes out of sight once a phone is connected, and the remote goes on.
 */
export class PresentPhone {
  /** the panel is there, and with it the server */
  running = $state(false)
  shown = $state(false)
  #connected = false
  /** the Esc that closed the panel is still held: its repeats must not end the show */
  #escapeHeld = false

  /** `leave`: the panel gives the focus back to the show */
  constructor(private readonly leave: () => void) {}

  toggle = () => {
    if (!this.shown) this.running = this.shown = true
    else if (this.#connected) this.#hide()
    else this.close()
  }
  close = () => {
    this.running = false
    this.#connected = false
    this.#hide()
  }
  onphone = (connected: boolean) => {
    this.#connected = connected
    if (connected && this.shown) this.#hide()
  }
  #hide() {
    this.shown = false
    this.leave()
  }

  /** true for a key that is the panel's, not the show's */
  key(e: KeyboardEvent): boolean {
    this.#escapeHeld &&= e.key === 'Escape' && e.repeat
    const inside = !!(e.target as Element).closest?.('[data-phone-remote]')
    if (inside && e.key === 'Escape') {
      this.#escapeHeld = true
      this.close()
    }
    if (this.#escapeHeld) e.preventDefault()
    return inside || this.#escapeHeld
  }
}
