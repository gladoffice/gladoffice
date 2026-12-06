// SPDX-License-Identifier: Apache-2.0
// Loaded template content, shared by every card (templateCache.ts).
import { expect, it, vi } from 'vitest'
import type { Template } from '../types'
import { cachedTemplate, fetchTemplate } from './templateCache'

const shipped = (id: string): Template => ({
  id,
  name: 'Deck',
  category: 'presentation',
  tags: [],
  width: 1920,
  height: 1080,
  palette: ['#fff'],
  // the shipped template says no language: it is in English
  pages: [{ id: 'p', background: '#fff', elements: [] }],
})

it('a French request answered in English fails and is never cached, so a later try loads French', async () => {
  const id = 'cache-no-lang'
  const load = vi
    .fn<(id: string, lang?: string) => Promise<Template>>()
    // the French text did not load: the loader leaves the template in its own language
    .mockResolvedValueOnce(shipped(id))
    .mockResolvedValue({ ...shipped(id), name: 'Diaporama', lang: 'fr' })
  await expect(fetchTemplate(id, 'fr', load)).rejects.toThrow(/fr/)
  expect(cachedTemplate(id, 'fr')).toBeNull()
  expect((await fetchTemplate(id, 'fr', load)).name).toBe('Diaporama')
  expect(cachedTemplate(id, 'fr')?.lang).toBe('fr')
  // the template's own language ('') takes it as it comes
  expect((await fetchTemplate(id, '', async () => shipped(id))).lang).toBeUndefined()
})
