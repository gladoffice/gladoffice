// SPDX-License-Identifier: Apache-2.0
// The top bar's hover menus in Svelte markup (the language menu, the Information menu): the
// shared behaviour of hover-menu.ts with `open` as reactive state.
import { HoverMenu as Menu } from './hover-menu'

export class HoverMenu extends Menu {
  #shown = $state(false)
  override get open(): boolean {
    return this.#shown
  }
  override set open(open: boolean) {
    this.#shown = open
  }
}
