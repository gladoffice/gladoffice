// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import { hasOfficeFace, officeFaceRules } from './office'

describe('Office fonts', () => {
  it('Calibri, Cambria, Arial, Times New Roman and Courier New have metric-compatible faces', () => {
    for (const family of [
      'Calibri',
      'calibri light',
      'Cambria',
      'Arial',
      'Times New Roman',
      'Courier New',
    ])
      expect(hasOfficeFace(family), family).toBe(true)
    // no metric-compatible face: left to the system (and listed on import)
    expect(hasOfficeFace('Aptos')).toBe(false)
    expect(hasOfficeFace('Segoe UI')).toBe(false)
  })

  it('declares four faces under the Office name, from our own files', async () => {
    const rules = await officeFaceRules('Calibri')
    expect(rules.match(/@font-face/g)).toHaveLength(4)
    expect(rules).toContain('font-family:"Calibri"')
    expect(rules).toMatch(/Carlito-BoldItalic[^"]*\.woff2/)
    expect(rules).toContain('format("woff2")')
    expect(rules).not.toMatch(/\.ttf|truetype/)
    expect(rules).not.toMatch(/https?:\/\//)
    expect(await officeFaceRules('Aptos')).toBe('')
  })
})
