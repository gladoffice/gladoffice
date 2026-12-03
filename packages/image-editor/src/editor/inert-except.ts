// SPDX-License-Identifier: Apache-2.0
/**
 * While the editor is busy (docs/spec/image-editor.md, Busy), every part of it takes no input
 * but the parts that hold `keep` (the long job's notice with its Cancel, Smart Upscale &
 * Enhance's dialog): each branch without one is made inert, and so is a control mounted later
 * (a frame strip an agent's batch makes). Returns the undo.
 */
export function inertExcept(root: Element, keep: string): () => void {
  const made: Element[] = []
  const walk = (node: Element) => {
    for (const child of node.children) {
      if (child.matches(keep) || child.hasAttribute('inert')) continue
      if (child.querySelector(keep)) walk(child)
      else {
        child.setAttribute('inert', '')
        made.push(child)
      }
    }
  }
  walk(root)
  const later = new MutationObserver(() => walk(root))
  later.observe(root, { childList: true, subtree: true })
  return () => {
    later.disconnect()
    for (const element of made) element.removeAttribute('inert')
  }
}
