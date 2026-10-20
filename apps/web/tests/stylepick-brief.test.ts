// SPDX-License-Identifier: Apache-2.0
// The brief adapter (docs/spec/agent-editors.md, Visual styles and the AI): a style's brief
// from its language bucket in stylepick's static data.
import { describe, expect, it, vi } from 'vitest'
import { briefPath, createBriefs } from '../src/stylepick-brief'

const buckets: Record<string, Record<string, string>> = {
  [briefPath('woodcut', 'en')]: { woodcut: 'Plain, carved copy.' },
  [briefPath('woodcut', 'zh')]: { woodcut: '朴素的文字。' },
}
const read = vi.fn(async (path: string) => {
  const file = buckets[path]
  if (!file) throw new Error(`${path}: HTTP 404`)
  return file as unknown
})
const briefs = createBriefs(read)

describe('the brief adapter', () => {
  it("the brief adapter reads a style's brief from its language bucket", async () => {
    expect(await briefs({ id: 'woodcut' }, 'zh')).toBe('朴素的文字。')
    expect(read).toHaveBeenCalledWith(briefPath('woodcut', 'zh'))
    // each bucket is read once
    await briefs({ id: 'woodcut' }, 'zh')
    expect(read.mock.calls.filter(([p]) => p === briefPath('woodcut', 'zh'))).toHaveLength(1)
    // tuned items do not change the brief
    expect(await briefs({ id: 'woodcut', items: { fonts: 'x' } }, 'en')).toBe('Plain, carved copy.')
    // a style without a brief, or a missing bucket, rejects
    await expect(briefs({ id: 'swiss' }, 'en')).rejects.toThrow(/no brief/)
    await expect(briefs({ id: 'woodcut' }, 'fr')).rejects.toThrow(/404/)
  })

  it("a language without its own briefs reads English and is told to answer in the user's language", async () => {
    expect(briefPath('woodcut', 'de')).toBe(briefPath('woodcut', 'en'))
    expect(briefPath('woodcut', 'zh-TW')).toBe(briefPath('woodcut', 'en'))
    expect(await briefs({ id: 'woodcut' }, 'de')).toBe(
      "Plain, carved copy.\nAnswer in the user's language.",
    )
  })
})
