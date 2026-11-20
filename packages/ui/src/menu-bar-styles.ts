// SPDX-License-Identifier: Apache-2.0
// The SVG family's stylesheet, put into a document only when one of its pieces is drawn there
// (docs/spec/shell.md, Editor families › Loading): the pieces' code rides the File menu's chunk,
// which the Office and Artboard editors load too, but they draw none of them and so load none
// of this CSS.
import css from './menu-bar.css?inline'
import { stylesOnce } from './styles-once'

/** An attachment for the root of a family piece (the menu bar, a toolbar, the library button). */
export function menuBarStyles(node: Element): void {
  stylesOnce(node, 'data-gladoffice-menu-bar', css)
}
