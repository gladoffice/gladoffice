// SPDX-License-Identifier: Apache-2.0
// docs/spec/fonts.md, Font substitution notice: once per file.
import { describe, expect, it } from 'vitest'
import { dismissFontNotice, fontNoticeDismissed } from '../src/font-notice'

function memorySettings() {
  const values = new Map<string, unknown>()
  return {
    values,
    get: async <T>(key: string, fallback: T) => (values.has(key) ? (values.get(key) as T) : fallback),
    set: async <T>(key: string, value: T) => void values.set(key, structuredClone(value)),
  }
}

describe('the font notice', () => {
  it('a dismissed notice stays dismissed for that file until its substitutions change', async () => {
    const settings = memorySettings()
    expect(await fontNoticeDismissed('file-1', 'foo sans', settings)).toBe(false)
    await dismissFontNotice('file-1', 'foo sans', settings)
    expect(await fontNoticeDismissed('file-1', 'foo sans', settings)).toBe(true)
    // another file, or the same file with a new substituted font, shows it again
    expect(await fontNoticeDismissed('file-2', 'foo sans', settings)).toBe(false)
    expect(await fontNoticeDismissed('file-1', 'bar serif\nfoo sans', settings)).toBe(false)
    // dismissing it again remembers the new set
    await dismissFontNotice('file-1', 'bar serif\nfoo sans', settings)
    expect(await fontNoticeDismissed('file-1', 'bar serif\nfoo sans', settings)).toBe(true)
    expect(await fontNoticeDismissed('file-1', 'foo sans', settings)).toBe(false)
    // a document without an identity is never remembered
    await dismissFontNotice(undefined, 'foo sans', settings)
    expect(await fontNoticeDismissed(undefined, 'foo sans', settings)).toBe(false)
  })

  it('keeps the 200 most recent dismissals', async () => {
    const settings = memorySettings()
    for (let i = 0; i < 205; i++) await dismissFontNotice(`file-${i}`, 'x', settings)
    expect(await fontNoticeDismissed('file-0', 'x', settings)).toBe(false)
    expect(await fontNoticeDismissed('file-5', 'x', settings)).toBe(true)
    expect(await fontNoticeDismissed('file-204', 'x', settings)).toBe(true)
    expect(Object.keys(settings.values.get('shell.fontNotices') as object)).toHaveLength(200)
  })

  it('a failing or damaged store only means the notice shows again', async () => {
    const broken = {
      get: async () => {
        throw new Error('storage unavailable')
      },
      set: async () => {
        throw new Error('storage unavailable')
      },
    }
    expect(await fontNoticeDismissed('file-1', 'x', broken)).toBe(false)
    await expect(dismissFontNotice('file-1', 'x', broken)).resolves.toBeUndefined()
    const damaged = memorySettings()
    damaged.values.set('shell.fontNotices', 'not a record')
    expect(await fontNoticeDismissed('file-1', 'x', damaged)).toBe(false)
    await dismissFontNotice('file-1', 'x', damaged)
    expect(await fontNoticeDismissed('file-1', 'x', damaged)).toBe(true)
  })
})
