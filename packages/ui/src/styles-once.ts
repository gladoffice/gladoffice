// SPDX-License-Identifier: Apache-2.0
// A shared stylesheet put into a document only when a piece that needs it is drawn there, once,
// first in its head, so a page's own rule of the same weight still wins as it would with a
// stylesheet file (docs/spec/shell.md, Editor families › Loading). Inside a shadow root (the
// AI settings panel) it goes first into that root, which the page's styles do not reach.

/** puts `css` into `node`'s document (or shadow root) once, marked with the `mark` attribute */
export function stylesOnce(node: Element, mark: string, css: string): void {
  const root = node.getRootNode()
  const place: ParentNode =
    typeof ShadowRoot !== 'undefined' && root instanceof ShadowRoot ? root : node.ownerDocument.head
  if (place.querySelector(`style[${mark}]`)) return
  const style = node.ownerDocument.createElement('style')
  style.setAttribute(mark, '')
  style.textContent = css
  place.prepend(style)
}
