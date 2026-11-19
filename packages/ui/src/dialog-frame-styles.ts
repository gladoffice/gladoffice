// SPDX-License-Identifier: Apache-2.0
// The shared dialog frame and form controls (dialog-frame.css, form-controls.css) for a dialog
// that may be drawn in a document that loads neither: the artboard editor's island does not
// (its first-open CSS has a byte budget), and a dialog loaded on use there, such as the speech
// dialog, brings them along. In the shell, which loads both, the copies change nothing.
import frame from './dialog-frame.css?inline'
import form from './form-controls.css?inline'
import { stylesOnce } from './styles-once'

/** An attachment for a dialog that uses the `gladoffice-dialog` and `gladoffice-form` classes. */
export function dialogFrameStyles(node: Element): void {
  stylesOnce(node, 'data-gladoffice-form-controls', form)
  stylesOnce(node, 'data-gladoffice-dialog-frame', frame)
}
