// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import { hostedAccountUiAllowed } from '../src/shared/web-capabilities'

describe('web BYOK account boundary', () => {
  it('never enables hosted login controls in a web editor, including failed AI runs', () => {
    expect(hostedAccountUiAllowed({ gladofficeWeb: { serializing: false } })).toBe(false)
  })
  it('cannot re-enable hosted controls with a falsy web marker', () => {
    expect(hostedAccountUiAllowed({ gladofficeWeb: undefined })).toBe(false)
  })
  it('preserves the separate upstream desktop capability', () => {
    expect(hostedAccountUiAllowed({})).toBe(true)
  })
})
