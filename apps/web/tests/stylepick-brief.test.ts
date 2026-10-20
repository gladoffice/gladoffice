// SPDX-License-Identifier: Apache-2.0
// The brief adapter (docs/spec/agent-editors.md, Visual styles and the AI): a style's brief
// from its language bucket in stylepick's static data, the files the build writes
// (tools/engine/build-static.ts).
import { describe, expect, it, vi } from 'vitest'
import { staticFiles } from '../../../packages/stylepick/tools/engine/build-static'
import { briefPath, createBriefs } from '../src/stylepick-brief'

const files = staticFiles()
const read = vi.fn(async (path: string) => {
  const content = files.get(path)
  if (content === undefined) throw new Error(`${path}: HTTP 404`)
  return JSON.parse(content) as unknown
})
const briefs = createBriefs(read)

describe('the brief adapter', () => {
  it("the brief adapter reads a style's brief from its language bucket", async () => {
    const zh = await briefs({ id: 'woodcut' }, 'zh')
    expect(zh).toMatch(/\p{Script=Han}/u)
    expect(read).toHaveBeenCalledWith(briefPath('woodcut', 'zh'))
    // each bucket is read once
    await briefs({ id: 'woodcut' }, 'zh')
    expect(read.mock.calls.filter(([p]) => p === briefPath('woodcut', 'zh'))).toHaveLength(1)
    // tuned items do not change the brief
    const en = await briefs({ id: 'woodcut' }, 'en')
    expect(await briefs({ id: 'woodcut', items: { fonts: 'x' } }, 'en')).toBe(en)
    expect(en.length).toBeGreaterThan(40)
    // a style without a brief rejects
    await expect(briefs({ id: 'no-such-style' }, 'en')).rejects.toThrow(/no brief/)
  })

  it("a language without its own briefs reads English and is told to answer in the user's language", async () => {
    expect(briefPath('woodcut', 'de')).toBe(briefPath('woodcut', 'en'))
    expect(briefPath('woodcut', 'zh-TW')).toBe(briefPath('woodcut', 'en'))
    const en = await briefs({ id: 'woodcut' }, 'en')
    const de = await briefs({ id: 'woodcut' }, 'de')
    expect(de.startsWith(en)).toBe(true)
    expect(de).toMatch(/Answer in the user's language\.$/)
    expect(en).not.toMatch(/Answer in the user's language/)
  })
})
