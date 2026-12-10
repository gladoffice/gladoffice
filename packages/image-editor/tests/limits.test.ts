// SPDX-License-Identifier: Apache-2.0
// The editor's largest picture by engine (docs/spec/image-editor.md, Document).
import { describe, expect, it } from 'vitest'
import { editorLimits, fitScale } from '../src/doc'

describe('editor limits', () => {
  it('a Chromium engine edits 8192 px a side and 50 MP; WebKit, Firefox and the command line 4096 px', () => {
    const chromium = editorLimits({
      userAgentData: { brands: [{ brand: 'Chromium' }, { brand: 'Microsoft Edge WebView2' }] },
    })
    expect(chromium).toEqual({ side: 8192, area: 50_000_000 })
    expect(editorLimits({})).toEqual({ side: 4096, area: 4096 * 4096 })
    expect(editorLimits(undefined)).toEqual({ side: 4096, area: 4096 * 4096 })
    // a 48 MP photo opens whole; a 8192 px square is held to 50 MP; 4096 px elsewhere
    expect(fitScale(8000, 6000, chromium)).toBe(1)
    expect(8192 * 8192 * fitScale(8192, 8192, chromium) ** 2).toBeCloseTo(50_000_000, -3)
    expect(fitScale(9000, 7000, editorLimits({}))).toBeCloseTo(4096 / 9000, 6)
  })
})
