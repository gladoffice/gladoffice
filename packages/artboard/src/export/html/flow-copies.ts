// SPDX-License-Identifier: Apache-2.0
// The copies of an element a phone shows in a second place: a folding list, the call-to-action
// bar (docs/spec/auto-layout.md, Mobile patterns).

/**
 * A copy of an element node for a second place: no id, in the flow, as wide as it can be. The
 * schemes still write its colours as the element's own (schemeMarkup).
 */
export function strip(n: HTMLElement): HTMLElement {
  for (const e of [n, ...Array.from(n.querySelectorAll<HTMLElement>('[data-el-id],[id]'))]) {
    const id = e.getAttribute('data-el-id')
    if (id && !e.hasAttribute('data-scheme-owner')) e.setAttribute('data-scheme-owner', id)
    e.removeAttribute('data-el-id')
    e.removeAttribute('id')
  }
  n.style.position = 'relative'
  n.style.left = 'auto'
  n.style.top = 'auto'
  n.style.margin = '0'
  n.style.width = 'auto'
  n.style.maxWidth = '100%'
  return n
}
