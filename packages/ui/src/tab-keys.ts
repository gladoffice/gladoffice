// SPDX-License-Identifier: Apache-2.0
import { isComposing } from './composing'

/**
 * A `role="tablist"` whose tabs say `aria-selected` (`{@attach tabList}`): the arrow keys, and
 * one Tab stop, the picked tab, else the first one on. Returns the teardown.
 */
export function tabList(list: HTMLElement): () => void {
  const tabs = () => [...list.querySelectorAll<HTMLElement>('[role="tab"]:not(:disabled)')]
  const oneStop = () => {
    const all = tabs()
    const stop = all.find((tab) => tab.getAttribute('aria-selected') === 'true') ?? all[0]
    for (const tab of all) tab.tabIndex = tab === stop ? 0 : -1
  }
  const onKey = (event: KeyboardEvent) =>
    void tabListKeydown(event, tabs(), getComputedStyle(list).direction === 'rtl')
  oneStop()
  const observer = new MutationObserver(oneStop)
  observer.observe(list, {
    childList: true,
    subtree: true,
    attributeFilter: ['aria-selected', 'disabled'],
  })
  list.addEventListener('keydown', onKey)
  return () => {
    observer.disconnect()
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
