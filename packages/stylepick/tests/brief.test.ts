// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import { BRIEF_LANGS, briefPath, styleBrief } from '../src/picker'
import { staticFiles } from '../tools/engine/build-static'
import { briefText } from '../tools/brief/brief'

describe('style briefs', () => {
  it('say the style, its copy voice, its layout tendency and what to avoid', () => {
    const t = briefText('bauhaus', 'en')
    expect(t).toMatch(/Bauhaus/i)
    expect(t).toMatch(/Copy voice/)
    expect(t).toMatch(/Layout/)
    expect(t).toMatch(/Avoid/)
    expect(t.length).toBeLessThan(1600)
  })

  it('come in the six fragment languages, English plus a note for the others', () => {
    expect(BRIEF_LANGS).toEqual(['en', 'zh', 'fr', 'es', 'ja', 'ko'])
    expect(briefText('bauhaus', 'zh')).toMatch(/[一-鿿]/)
    const files = staticFiles()
    const de = JSON.parse(files.get(briefPath('bauhaus', 'de'))!)
    expect(briefPath('bauhaus', 'de')).toBe(briefPath('bauhaus', 'en'))
    expect(styleBrief(de, 'bauhaus', 'de')).toBe(`${briefText('bauhaus', 'en')}\n\nAnswer in the user's language.`)
    const zh = JSON.parse(files.get(briefPath('bauhaus', 'zh'))!)
    expect(styleBrief(zh, 'bauhaus', 'zh')).toBe(briefText('bauhaus', 'zh'))
  })

  it('cover every style in a few hundred files', () => {
    const files = [...staticFiles().keys()].filter((p) => p.includes('/brief/'))
    expect(files.length).toBe(6 * 64)
  })
})
