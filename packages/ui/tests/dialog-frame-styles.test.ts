// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// A dialog loaded on use brings the shared frame and form styles into a document without them.
import { expect, it } from 'vitest'
import { dialogFrameStyles } from '../src/dialog-frame-styles'

it('puts the dialog frame and form styles into the dialog document once', () => {
  const doc = document.implementation.createHTMLDocument('island')
  const dialog = doc.createElement('dialog')
  doc.body.append(dialog)
  dialogFrameStyles(dialog)
  dialogFrameStyles(dialog)
  const styles = [...doc.head.querySelectorAll('style')]
  expect(styles).toHaveLength(2)
  // the stylesheets' text is empty under vitest (no CSS processing); the marks tell them apart
  expect(
    styles
      .map((s) => [...s.attributes].map((a) => a.name))
      .flat()
      .sort(),
  ).toEqual(['data-gladoffice-dialog-frame', 'data-gladoffice-form-controls'])
})
