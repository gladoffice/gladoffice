// SPDX-License-Identifier: Apache-2.0
// The picker adapter (docs/spec/editors.md, Style panel and picker): stylepick's picker entry
// over its static data, the files the build writes (tools/engine/build-static.ts).
import { describe, expect, it, vi } from 'vitest'
import { browsePath, searchPath } from '@gladoffice/stylepick/picker'
import { staticFiles } from '../../../packages/stylepick/tools/engine/build-static'
import { createPicker } from '../src/stylepick-picker'

const files = staticFiles()
const read = vi.fn(async (path: string) => {
  const content = files.get(path)
  if (content === undefined) throw new Error(`${path}: HTTP 404`)
  return JSON.parse(content) as unknown
})

describe('the picker adapter', () => {
  it('the picker reads its language and falls back to English', async () => {
    const picker = createPicker(read)
    const fr = await picker.browse('fr')
    expect(read).toHaveBeenCalledWith(browsePath('fr'))
    const woodcut = fr.listStyles().find((s) => s.id === 'woodcut')
    expect(woodcut?.pictures).toContain('woodcut--still')
    expect(fr.optionName('colour', 'from-style:woodcut')).not.toBe('from-style:woodcut')
    expect(fr.optionsFor('colour', { id: 'woodcut' })[0]).toBe('from-style:woodcut')
    const round = fr.startSession(7).round()
    expect(round.a).toMatch(/--still$/)
    expect(fr.facetDefs().regions.every((r) => r.codes?.length)).toBe(true)
    // a language without its own file reads English
    const other = await picker.browse('xx')
    expect(read).toHaveBeenCalledWith(browsePath('en'))
    expect(other.listStyles().length).toBe(fr.listStyles().length)
    // search on demand
    const docs = await picker.searchDocs('ja')
    expect(read).toHaveBeenCalledWith(searchPath('ja'))
    expect(docs.find((d) => d.id === 'woodcut')?.terms.length).toBeGreaterThan(0)
  })
})
