// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it, vi } from 'vitest'
import { promptPath, stylePrompt } from '@gladoffice/stylepick/prompt'
import { staticFiles } from '../../../packages/stylepick/tools/engine/build-static'
import { createPrompts } from '../src/stylepick-prompt'

const files = staticFiles()
const bucket = (path: string) => JSON.parse(files.get(path)!)

describe('the prompt adapter', () => {
  it('the prompt adapter reads the requested language, purpose and kind', async () => {
    const read = vi.fn(async (path: string) => bucket(path))
    const prompt = createPrompts(read)
    expect(read).not.toHaveBeenCalled()
    for (const purpose of ['user', 'ai'] as const) {
      const options = { lang: 'fr', purpose, kind: 'poster' as const }
      const result = await prompt('woodcut', options)
      expect(result).toBe(
        await stylePrompt(bucket(promptPath('woodcut', 'fr')), 'woodcut', options),
      )
      expect(result).toMatch(/^# /)
      expect(result.includes('{subject}')).toBe(purpose === 'user')
    }
    expect(read).toHaveBeenCalledWith(promptPath('woodcut', 'fr'))
  })

  it('the prompt adapter composes a German prompt from the German data bucket', async () => {
    const read = vi.fn(async (path: string) => bucket(path))
    const result = await createPrompts(read)('woodcut', { lang: 'de', purpose: 'user' })
    expect(read).toHaveBeenCalledWith(promptPath('woodcut', 'de'))
    expect(read).not.toHaveBeenCalledWith(promptPath('woodcut', 'en'))
    expect(result).toContain('Linol- und Holzschnitt')
    expect(result).not.toContain("Answer in the user's language.")
    expect(result).toBe(
      await stylePrompt(bucket(promptPath('woodcut', 'de')), 'woodcut', {
        lang: 'de',
        purpose: 'user',
      }),
    )
  })

  it('the prompt adapter uses English with a language note and rejects missing prompts', async () => {
    const read = vi.fn(async (path: string) => bucket(path))
    const prompt = createPrompts(read)
    expect(await prompt('woodcut', { lang: 'xx', purpose: 'user' })).toContain(
      "Answer in the user's language.",
    )
    expect(read).toHaveBeenCalledWith(promptPath('woodcut', 'en'))
    await expect(
      createPrompts(async () => ({}))('missing', { lang: 'en', purpose: 'ai' }),
    ).rejects.toThrow(/no prompt for missing/)
    const retry = createPrompts(
      vi.fn().mockRejectedValueOnce(new Error('offline')).mockImplementation(read),
    )
    await expect(retry('woodcut', { lang: 'en', purpose: 'user' })).rejects.toThrow('offline')
    expect(await retry('woodcut', { lang: 'en', purpose: 'user' })).toContain(
      '# Linocut and woodcut',
    )
  })
})
