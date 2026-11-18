// SPDX-License-Identifier: Apache-2.0
// The SVG family's stylesheet, put into a document only when one of its pieces is drawn there
// (docs/spec/shell.md, Editor families › Loading): the pieces' code rides the File menu's chunk,
// which the Office and Artboard editors load too, but they draw none of them and so load none
// of this CSS.
import css from './menu-bar.css?inline'

const MARK = 'data-gladoffice-menu-bar'

/**
 * An attachment for the root of a family piece (the menu bar, a toolbar, the library button):
 * the stylesheet goes into the node's document once, first in its head, so an editor's own rule
 * of the same weight still wins as it did with a stylesheet file.
 */
export function menuBarStyles(node: Element): void {
  const head = node.ownerDocument.head
  if (head.querySelector(`style[${MARK}]`)) return
  const style = node.ownerDocument.createElement('style')
  style.setAttribute(MARK, '')
  style.textContent = css
  head.prepend(style)
}
