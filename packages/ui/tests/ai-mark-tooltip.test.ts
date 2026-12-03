// SPDX-License-Identifier: Apache-2.0
// docs/spec/ai.md, The AI mark: its tooltip is English until the language's dictionary
// arrives, stays English when that dictionary cannot load, and a failed dictionary is
// remembered for the page.
import { expect, it, vi } from 'vitest'

const loads = vi.hoisted(() => ({ fr: 0 }))
vi.mock('../src/ai-mark-locales/fr.ts', () => {
  loads.fr++
  throw new Error('offline')
})

it('the AI mark keeps its English tooltip when the French dictionary cannot load', async () => {
  const { aiMarkTip, loadAiMarkStrings } = await import('../src/ai-mark')
  expect((await loadAiMarkStrings('fr')).tip).toBe('Uses your AI provider')
  expect((await loadAiMarkStrings('fr')).tip).toBe('Uses your AI provider')
  expect(aiMarkTip('fr')).toBe('Uses your AI provider')
  await vi.dynamicImportSettled()
  expect(aiMarkTip('fr')).toBe('Uses your AI provider')
  // fetched once for the page, never again after it failed
  expect(loads.fr).toBe(1)
})

it('the one AI mark loader gives the Svelte mark and its React parts from one load', async () => {
  const { loadAiMark } = await import('../src/ai-mark-load')
  const mark = await loadAiMark()
  expect(mark.default).toBeTypeOf('function')
  expect(mark.AI_MARK_PATH).toMatch(/^M12/)
  expect(mark.AI_MARK_STYLE).toContain('--color-brand-secondary')
  expect(await loadAiMark()).toBe(mark)
})
