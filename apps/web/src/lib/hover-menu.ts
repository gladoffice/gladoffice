// SPDX-License-Identifier: Apache-2.0
/**
 * The top bar's menu buttons, the language menu, the Information menu and the narrow bar's
 * Menu with its submenus (docs/spec/shell.md, Header): open on mouse hover, on a tap or click and on keyboard focus; a mouse leaving
 * closes it after a short delay, so crossing the gap to the menu never flickers; arrow keys,
 * Home and End move between the items, Escape closes it and gives the focus back to its
 * button, and a press outside closes it. Framework-free, so the static pages' script runs it
 * too; `changed` hears every opening and closing (hover-menu.svelte.ts makes it reactive).
 */
export class HoverMenu {
  #open = false
  get open(): boolean {
    return this.#open
  }
  set open(open: boolean) {
    if (open === this.#open) return
    this.#open = open
    this.changed(open)
  }
  /** the `<details>` around the button and its list */
  root: HTMLElement | undefined
  /** the list of items */
  list: HTMLElement | undefined
  /** the last input: a pointer type, or 'keyboard' */
  #pointer = 'mouse'
  /** set while the menu hands focus back to its button, which must not reopen it */
  #returning = false
  #closeTimer: ReturnType<typeof setTimeout> | undefined

  /**
   * `items` selects the menu's items, `button` its button inside `root`, `first` the item
   * that takes the focus when the keyboard opens the menu: the first selector that matches
   * one wins (the checked language before the first language).
   */
  readonly items: string
  readonly button: string
  readonly first: readonly string[]
  readonly changed: (open: boolean) => void
  constructor(
    items: string,
    button: string,
    first: readonly string[] = [items],
    changed = (_open: boolean) => {},
  ) {
    this.items = items
    this.button = button
    this.first = first
    this.changed = changed
  }

  show(focusFirst = false): void {
    clearTimeout(this.#closeTimer)
    this.open = true
    if (focusFirst)
      queueMicrotask(() => {
        for (const selector of this.first) {
          const item = this.list?.querySelector<HTMLElement>(selector)
          if (item) return item.focus()
        }
      })
  }
  hide = (): void => {
    clearTimeout(this.#closeTimer)
    this.open = false
  }
  enter = (event: PointerEvent): void => {
    this.#pointer = event.pointerType
    if (this.#pointer === 'mouse') this.show()
  }
  leave = (event: PointerEvent): void => {
    if (event.pointerType !== 'mouse') return
    // Firefox sends a leave towards nothing when the page changes under a resting pointer
    // (opening this very menu does it); the point it names is still on the menu. It then
    // takes the pointer for gone, so the next pointerover says where it really is.
    const doc = this.root?.ownerDocument ?? document
    if (
      !event.relatedTarget &&
      this.root?.contains(doc.elementFromPoint?.(event.clientX, event.clientY) ?? null)
    ) {
      const next = (over: PointerEvent) => {
        if (!this.root?.contains(over.target as Node)) this.leave(over)
      }
      doc.addEventListener('pointerover', next, { capture: true, once: true })
      return
    }
    clearTimeout(this.#closeTimer)
    this.#closeTimer = setTimeout(this.hide, 250)
  }
  press = (event: MouseEvent): void => {
    // Enter and Space click with detail 0
    const keyboard = event.detail === 0
    // A mouse already opened the menu by hovering; a tap or a key toggles it.
    if (!keyboard && this.#pointer === 'mouse' && this.open) return
    if (this.open) this.hide()
    else this.show(keyboard || (this.#pointer !== 'mouse' && this.#pointer !== 'touch'))
  }
  focused = (): void => {
    if (this.#pointer === 'keyboard' && !this.#returning) this.show()
  }
  returnFocus = (): void => {
    this.#returning = true
    this.root?.querySelector<HTMLElement>(this.button)?.focus()
    this.#returning = false
  }
  keydown = (event: KeyboardEvent): void => {
    if (event.key === 'Escape' && this.open) {
      event.preventDefault()
      this.hide()
      this.returnFocus()
      return
    }
    if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return
    event.preventDefault()
    if (!this.open) return this.show(true)
    const items = [...(this.list?.querySelectorAll<HTMLElement>(this.items) ?? [])]
    const index = items.indexOf(document.activeElement as HTMLElement)
    const next =
      event.key === 'Home'
        ? 0
        : event.key === 'End'
          ? items.length - 1
          : (index + (event.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length
    items[next]?.focus()
  }
  /** a press anywhere: outside the menu it closes it */
  outside = (event: PointerEvent): void => {
    this.#pointer = event.pointerType
    if (this.open && !this.root?.contains(event.target as Node)) this.hide()
  }
  keyboard = (): void => {
    this.#pointer = 'keyboard'
  }
  focusout = (event: FocusEvent): void => {
    // Safari focuses no item on a press: focus moving to nothing must not close the menu
    // before the click lands (docs/spec/shell.md, Language menu); `outside` closes it
    if (event.relatedTarget) {
      if (!this.root?.contains(event.relatedTarget as Node)) this.hide()
      return
    }
    // focus into an editor's frame also reads as "nothing" here, and presses inside the frame
    // never reach the shell: once the move is done, the frame is the active element
    setTimeout(() => {
      if (this.open && document.activeElement instanceof HTMLIFrameElement) this.hide()
    })
  }
}
