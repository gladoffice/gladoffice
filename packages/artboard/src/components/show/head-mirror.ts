// SPDX-License-Identifier: Apache-2.0
// The presenter pop-up's styles follow the page's (docs/spec/editors/presentation.md,
// Presenter view). Only what changed is copied: re-importing every stylesheet on each new
// font rule could flash the pop-up unstyled.

const STYLES = 'style, link[rel="stylesheet"]'

/** Keep `target`'s head holding copies of `source`'s styles; returns the stop. */
export function mirrorHead(source: Document, target: Document): () => void {
  const copies = new Map<Element, { copy: Element; text: string | null }>()
  const sync = () => {
    const now = [...source.querySelectorAll(STYLES)]
    const kept = new Set(now)
    for (const [node, { copy }] of copies)
      if (!kept.has(node)) {
        copy.remove()
        copies.delete(node)
      }
    // in page order: each copy goes after the one before it
    let previous: Element | null = null
    for (const node of now) {
      let entry = copies.get(node)
      if (!entry) {
        entry = { copy: target.importNode(node, true), text: node.textContent }
        copies.set(node, entry)
      } else if (node.tagName === 'STYLE' && node.textContent !== entry.text) {
        entry.copy.textContent = entry.text = node.textContent
      }
      const at: Element | null = previous
        ? previous.nextElementSibling
        : target.head.firstElementChild
      if (at !== entry.copy) target.head.insertBefore(entry.copy, at)
      previous = entry.copy
    }
  }
  // a window drawn into before (presenter view opened again) starts from no copies
  for (const old of target.head.querySelectorAll(STYLES)) old.remove()
  sync()
  const watch = new MutationObserver(sync)
  watch.observe(source.head, { childList: true, subtree: true, characterData: true })
  return () => watch.disconnect()
}
