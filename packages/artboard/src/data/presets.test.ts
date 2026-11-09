// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import { canResize, resizePresets } from './presets'

describe('Resize by kind (docs/spec/editors.md)', () => {
  it('resize offers every size in a design, slide sizes in a deck and nothing on a website or app', () => {
    const design = resizePresets('design').map((p) => p.category)
    expect(design).toContain('social')
    expect(design).toContain('presentation')
    expect(resizePresets('deck').map((p) => p.name)).toEqual([
      'Presentation 16:9',
      'Presentation 4:3',
    ])
    expect(resizePresets('site')).toEqual([])
    expect(resizePresets('app')).toEqual([])
    expect([canResize('design'), canResize('deck'), canResize('site'), canResize('app')]).toEqual([
      true,
      true,
      false,
      false,
    ])
  })
})
