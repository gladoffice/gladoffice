// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice: the formula bar's Go To arrow (from ExcelShell.tsx) as a plain function.

/**
 * Univer's Name Box (the defined-name selector) is the only cell-reference box;
 * the Go To ▾ arrow rides in the formula bar beside it. The bar is Univer DOM
 * that can remount with the workbench, so the button is (re)inserted on every
 * mutation. Its tip follows the language through `tip`. Returns the teardown.
 */
export function installGotoButton(tip: () => string, open: () => void): () => void {
  const ensure = (): void => {
    // The Name Box sits in a fixed-width wrapper; the flex row is the bar itself,
    // so the button goes in as the wrapper's sibling.
    const wrapper = document.querySelector('[data-u-comp="defined-name"]')?.parentElement
    const bar = wrapper?.parentElement
    if (!wrapper || !bar) return
    let button = bar.querySelector<HTMLButtonElement>('.goto-in-bar')
    if (!button) {
      button = document.createElement('button')
      button.type = 'button'
      button.className = 'goto-in-bar'
      button.textContent = '▾'
      button.addEventListener('click', open)
      wrapper.after(button)
    }
    const label = tip()
    if (button.dataset['tip'] !== label) button.dataset['tip'] = label
    if (button.getAttribute('aria-label') !== label) button.setAttribute('aria-label', label)
  }
  ensure()
  const container = document.getElementById('univer-container')
  const observer = new MutationObserver(ensure)
  if (container) observer.observe(container, { childList: true, subtree: true })
  return () => {
    observer.disconnect()
    document.querySelector('.goto-in-bar')?.remove()
  }
}
