// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import { createSlidesSkill, type DeckAccess } from '../../src/renderer/ai/slides-skill'

function access(available: boolean): DeckAccess {
  return {
    getSlides: () => [],
    getCurrent: () => 0,
    getSelectedIds: () => [],
    applySlide: () => {},
    applyDeck: () => {},
    fitWidthPx: 1280,
    imageGenAvailable: () => available,
    mediaAnalysisAvailable: () => available,
  }
}

describe('browser skill provider guidance', () => {
  it('keeps unsupported media tools hidden and gives no hosted-login workaround', () => {
    const skill = createSlidesSkill(access(false))
    expect(skill.tools.map((tool) => tool.name)).not.toContain('generate_image')
    expect(skill.tools.map((tool) => tool.name)).not.toContain('analyze_media')
    expect(skill.systemPrompt).toContain('GladOffice AI settings')
    expect(skill.systemPrompt).toContain('does not enable tools unsupported by this editor')
    expect(skill.systemPrompt).not.toMatch(/genspark|legacycloud|gsk login|signed out/i)
  })

  it('describes configured providers without claiming arbitrary browser filesystem access', () => {
    const skill = createSlidesSkill(access(true))
    const tools = skill.tools.filter((tool) =>
      ['generate_image', 'analyze_media'].includes(tool.name),
    )
    expect(tools).toHaveLength(2)
    const definitions = JSON.stringify(tools)
    expect(definitions).toContain('GladOffice AI settings')
    expect(definitions).toContain('Browser tools cannot read arbitrary local filesystem paths')
    expect(definitions).not.toMatch(/genspark|legacycloud|gsk login/i)
  })
})
