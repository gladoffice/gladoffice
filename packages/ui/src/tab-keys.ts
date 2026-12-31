// SPDX-License-Identifier: Apache-2.0
import { isComposing } from './composing'

/**
 * A `role="tablist"` whose tabs say `aria-selected` (`{@attach tabList}`): the arrow keys, and
 * one Tab stop, the picked tab, else the first one on. Returns the teardown.
 */
export function tabList(list: HTMLElement): () => void {
  return oneTabStop(list, '[role="tab"]:not(:disabled)', (event, tabs) => {
    tabListKeydown(event, tabs, getComputedStyle(list).direction === 'rtl')
  })
}

/**
 * A one-column `role="listbox"` whose options are buttons that say `aria-selected`
 * (`{@attach optionList}`): ArrowUp, ArrowDown, Home and End move the focus and stop at the ends;
 * Enter or Space presses the option. One Tab stop: the option with the focus, else the selected
 * one, else the first one on. Returns the teardown.
 */
export function optionList(list: HTMLElement): () => void {
  const move = (event: KeyboardEvent, options: HTMLElement[]) => {
    if (isComposing(event) || event.altKey || event.ctrlKey || event.metaKey) return
    const at = options.findIndex((option) => option.contains(event.target as Node))
    const last = options.length - 1
    const next = { ArrowDown: at + 1, ArrowUp: at - 1, Home: 0, End: last }[event.key]
    if (at < 0 || next === undefined) return
    event.preventDefault()
    options[Math.max(0, Math.min(last, next))]!.focus()
  }
  return oneTabStop(list, '[role="option"]:not(:disabled)', move, true)
}

function oneTabStop(
  list: HTMLElement,
  selector: string,
  keydown: (event: KeyboardEvent, items: HTMLElement[]) => void,
  followFocus = false,
): () => void {
  const items = () => [...list.querySelectorAll<HTMLElement>(selector)]
  const oneStop = () => {
    const all = items()
    const stop =
      (followFocus && all.find((item) => item.matches(':focus'))) ||
      all.find((item) => item.getAttribute('aria-selected') === 'true') ||
      all[0]
    for (const item of all) item.tabIndex = item === stop ? 0 : -1
  }
  const onKey = (event: KeyboardEvent) => keydown(event, items())
  oneStop()
  const observer = new MutationObserver(oneStop)
  observer.observe(list, {
    childList: true,
    subtree: true,
    attributeFilter: ['aria-selected', 'disabled'],
  })
  list.addEventListener('focusin', oneStop)
  list.addEventListener('focusout', oneStop)
  list.addEventListener('keydown', onKey)
  return () => {
    observer.disconnect()
    list.removeEventListener('focusin', oneStop)
    list.removeEventListener('focusout', oneStop)
    list.removeEventListener('keydown', onKey)
  }
}

/**
 * The ARIA tab pattern's keys in a tab list (docs/spec/accessibility.md, Keyboard › Composite
 * widgets): ArrowRight and ArrowLeft move the focus to the next and previous tab (mirrored in
 * right-to-left text, wrapping at the ends), Home and End to the first and last. The focus
 * moves; Enter or Space then picks the tab (manual activation, as the Docs ribbon does). The
 * tab list gives the picked tab `tabindex="0"` and the others `-1`, so Tab enters the list
 * once and leaves it. Returns whether it handled the key.
 */
export function tabListKeydown(
  event: KeyboardEvent,
  tabs: readonly HTMLElement[],
  rtl = false,
): boolean {
  if (isComposing(event) || event.altKey || event.ctrlKey || event.metaKey) return false
  if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return false
  const at = tabs.findIndex((tab) => tab.contains(event.target as Node))
  if (at < 0 || !tabs.length) return false
  const step = (event.key === 'ArrowRight') !== rtl ? 1 : -1
  const next =
    event.key === 'Home'
      ? 0
      : event.key === 'End'
        ? tabs.length - 1
        : (at + step + tabs.length) % tabs.length
  event.preventDefault()
  tabs[next]!.focus()
  return true
}
