// SPDX-License-Identifier: Apache-2.0
// Search in any language (docs/spec/libraries.md, 9): the libraries' views ask for a
// query's positions over the lexicon the shell provides.
import { afterEach, describe, expect, it, vi } from 'vitest'

type Module = typeof import('../src/search-lexicon')
const fresh = async (): Promise<Module> => {
  vi.resetModules()
  return import('../src/search-lexicon')
}

const lexicon = {
  expandQuery: async (query: string) =>
    query === '猫 rouge' ? [{ concepts: ['猫', 'cat'] }, { concepts: ['rouge', 'red'] }] : [],
}

afterEach(() => vi.restoreAllMocks())

describe('search lexicon', () => {
  it('a query without words or without a provider has no positions', async () => {
    const { queryPositions, provideSearchLexicon } = await fresh()
    expect(await queryPositions('猫', 'fr')).toEqual([])
    const load = vi.fn(async () => lexicon)
    provideSearchLexicon(load)
    expect(await queryPositions('  ', 'fr')).toEqual([])
    expect(load).not.toHaveBeenCalled()
  })

  it("a query's positions are its words and their English concepts", async () => {
    const { queryPositions, provideSearchLexicon } = await fresh()
    provideSearchLexicon(async () => lexicon)
    expect(await queryPositions('猫 rouge', 'fr')).toEqual([
      ['猫', 'cat'],
      ['rouge', 'red'],
    ])
  })

  it("a failed lexicon load leaves the library's own search", async () => {
    const { queryPositions, provideSearchLexicon } = await fresh()
    provideSearchLexicon(() => Promise.reject(new Error('offline')))
    expect(await queryPositions('猫', 'fr')).toEqual([])
  })

  it('the lexicon loads only for a query with words', async () => {
    const { watchQueryPositions, provideSearchLexicon } = await fresh()
    const load = vi.fn(async () => lexicon)
    provideSearchLexicon(load)
    const seen: unknown[] = []
    watchQueryPositions('', 'fr', (found) => seen.push(found))
    await Promise.resolve()
    expect(load).not.toHaveBeenCalled()
    // a query replaced before its positions arrive reports nothing
    const stop = watchQueryPositions('猫', 'fr', (found) => seen.push(found))
    stop()
    watchQueryPositions('猫 rouge', 'fr', (found) => seen.push(found))
    await vi.waitFor(() => expect(seen).toHaveLength(1))
    expect(load).toHaveBeenCalled()
    expect(seen).toEqual([
      {
        query: '猫 rouge',
        positions: [
          ['猫', 'cat'],
          ['rouge', 'red'],
        ],
      },
    ])
  })

  it('a search before the shell provides the lexicon gets its positions once it does', async () => {
    const { watchQueryPositions, provideSearchLexicon } = await fresh()
    const seen: unknown[] = []
    watchQueryPositions('猫 rouge', 'fr', (found) => seen.push(found))
    await new Promise((done) => setTimeout(done, 0))
    expect(seen).toEqual([])
    provideSearchLexicon(async () => lexicon)
    await vi.waitFor(() => expect(seen).toHaveLength(1))
  })
})
