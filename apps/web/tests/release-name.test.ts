// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import { releaseName } from '../src/brand'

describe('releaseName', () => {
  it('the Install dialog title names the release from the prerelease tag', () => {
    expect(releaseName('1.0.0-alpha.1 (abc1234)')).toBe('Alpha')
    expect(releaseName('1.0.0-beta.3')).toBe('Beta')
    expect(releaseName('1.0.0 (abc1234)')).toBe('')
    expect(releaseName('')).toBe('')
  })
})
