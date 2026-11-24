// SPDX-License-Identifier: Apache-2.0
// Save as type of a .glad document (docs/spec/editors/design.md, The folder form, In the app).
import { describe, expect, it } from 'vitest'
import { GLAD_SAVE_FORMATS, GLADOFFICE_MIME } from './formats'

describe('.glad Save as type', () => {
  it("a .glad document's Save as type lists the ZIP and the folder", () => {
    expect(GLAD_SAVE_FORMATS).toEqual([
      { id: 'glad', extensions: ['glad'], mimeType: GLADOFFICE_MIME },
      { id: 'glad_folder', extensions: ['glad'], mimeType: GLADOFFICE_MIME, folder: true },
    ])
  })
})
