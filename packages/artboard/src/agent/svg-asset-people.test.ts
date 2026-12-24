// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// svg_asset_search and the people sets (docs/spec/svg-asset-library.md, 4. The AI and the people
// sets; owner decision, 2026-11-21).
import { describe, expect, it, vi } from 'vitest'
import type { Reply, ToolExecution } from '@gladoffice/platform'
import { editor } from '../store/editorStore.svelte'
import { createDocument } from '../utils/factory'
import { createArtboardAgentSurface } from './surface'

const person = (id: string, style: string) => ({
  id,
  name: 'Walking woman',
  tags: ['woman', 'person'],
  width: 1000,
  height: 1000,
  animated: false,
  url: `https://tmpl0.gladoffice.com/svg/library/bundles/people--${style}.json#${id}`,
  thumb: '',
  words: 'walking woman woman person',
  category: 'people',
  style,
  library: true,
})
// the library as the index lists it: by category, then style, then id
const LIBRARY = [
  person('people-walker-flat-cut', 'flat-cut'),
  person('people-ponytail-woman-humaaans', 'humaaans'),
  person('people-walker-mono-line', 'mono-line'),
  person('people-bun-woman-open-peeps', 'open-peeps'),
]
vi.mock('@gladoffice/svg/samples', async (original) => ({
  ...(await original<typeof import('@gladoffice/svg/samples')>()),
  loadSvgAssets: async () => LIBRARY,
}))

describe('svg_asset_search and the people sets', () => {
  it("svg_asset_search puts the set styles' people first, names each hit's style and gives the rule for people", async () => {
    editor.loadDoc(createDocument({ name: 'Poster', width: 1080, height: 1350 }))
    const agent = createArtboardAgentSurface({})
    const value = <T>(reply: Reply<T>): T => {
      if (!reply.ok) throw new Error(`${reply.code}: ${reply.message}`)
      return reply.value
    }
    const tool = value(await agent.inspect({})).manifest.tools.find(
      (t) => t.name === 'svg_asset_search',
    )!
    expect(tool.description).toContain(
      'For people, use the four new sets first (humaaans, open-peeps, kenney-toon, kenney-shape).',
    )
    expect(tool.description).toContain(
      'use one only when no new set has a fitting character, profession or style AND the old one matches both',
    )
    await agent.inspect({})
    value(await agent.beginRun({ runId: 'r', attachmentIds: [] }))
    const result: ToolExecution = value(
      await agent.execute({
        runId: 'r',
        call: { id: 'c1', name: 'svg_asset_search', input: { query: 'woman' } },
      }),
    )
    const hits = JSON.parse(result.output).assets as { id: string; style?: string }[]
    expect(hits.map((hit) => [hit.id, hit.style])).toEqual([
      ['people-ponytail-woman-humaaans', 'humaaans'],
      ['people-bun-woman-open-peeps', 'open-peeps'],
      ['people-walker-flat-cut', 'flat-cut'],
      ['people-walker-mono-line', 'mono-line'],
    ])
  })
})
