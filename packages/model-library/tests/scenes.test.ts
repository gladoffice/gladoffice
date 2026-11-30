// SPDX-License-Identifier: Apache-2.0
// The sample scenes' list (docs/spec/scene3d.md, New from template). These read only files
// in git: the GLBs and thumbnails travel in the models pack and may be absent.
import { existsSync, readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { provideSearchLexicon, queryPositions } from '@gladoffice/platform/search-lexicon'
import {
  loadScenes,
  searchScenes,
  localiseScenes,
  SCENE_CATEGORIES,
  type ModelCatalogue,
  type SceneEntry,
  type SceneList,
} from '../src/index'

// the template lexicon's concepts for these words, as `@gladoffice/templates/lexicon` gives them
// (its own test, src/lexicon.test.ts); this package does not reach templates
const LEXICON: Record<string, string[]> = { 马克杯: ['mug', 'mugs', 'coffee mug', 'tea mug'] }
const lexicon = async () => ({
  expandQuery: async (query: string) =>
    query.split(/\s+/).map((word) => ({ concepts: [word, ...(LEXICON[word] ?? [])] })),
})

const packageFile = (path: string) => new URL(`../${path}`, import.meta.url)
const read = <T>(path: string) => JSON.parse(readFileSync(packageFile(path), 'utf8')) as T
const catalogue = read<ModelCatalogue>('catalogue.json')
const real = read<SceneList>('scenes.json')

const MAX_BYTES = 3_000_000
const MAX_TRIANGLES = 300_000

/** What is wrong with a scene list; empty when every entry keeps the contract. */
function problems(list: SceneList, models = new Set(catalogue.models.map((m) => m.id))): string[] {
  const out: string[] = []
  if (list.version !== 1) out.push('version is not 1')
  if (list.categories.join() !== SCENE_CATEGORIES.join()) out.push('categories differ')
  const ids = new Set<string>()
  for (const entry of list.scenes) {
    const id = entry.id
    const wrong = (what: string) => out.push(`${id}: ${what}`)
    if (!/^scene-[a-z0-9]+(?:-[a-z0-9]+)*$/.test(id)) wrong('id is not scene-<kebab-case>')
    if (ids.has(id)) wrong('id twice')
    ids.add(id)
    if (typeof entry.name !== 'string' || !entry.name.trim()) wrong('no name')
    if (!entry.tags.length || entry.tags.some((tag) => !tag || tag !== tag.toLowerCase()))
      wrong('tags missing or not lower case')
    if (!SCENE_CATEGORIES.includes(entry.category)) wrong(`category ${entry.category}`)
    if (!entry.author?.trim()) wrong('no author')
    if (entry.licence !== 'CC0-1.0') wrong(`licence ${entry.licence}`)
    if (entry.file !== `scenes/${id}.glb`) wrong(`file ${entry.file}`)
    if (entry.thumb !== `scene-thumbs/${id}.webp`) wrong(`thumb ${entry.thumb}`)
    if (!Number.isInteger(entry.bytes) || entry.bytes <= 0 || entry.bytes > MAX_BYTES)
      wrong(`bytes ${entry.bytes}`)
    if (
      !Number.isInteger(entry.triangles) ||
      entry.triangles < 0 ||
      entry.triangles > MAX_TRIANGLES
    )
      wrong(`triangles ${entry.triangles}`)
    if (typeof entry.animated !== 'boolean') wrong('animated is not a boolean')
    if (entry.thumbTime !== undefined) {
      const t = entry.thumbTime
      if (typeof t !== 'number' || !Number.isFinite(t) || t < 0 || t > 600)
        wrong(`thumbTime ${String(t)} is not 0 to 600 seconds`)
      else if (!entry.animated) wrong('thumbTime on a scene that does not move')
    }
    if (!Array.isArray(entry.sources)) wrong('no sources')
    for (const source of entry.sources ?? []) {
      if (source.licence !== 'CC0-1.0') wrong(`embeds a model under ${source.licence}`)
      if ('model' in source) {
        if (!models.has(source.model)) wrong(`embeds ${source.model}, not in the catalogue`)
      } else if (!('url' in source) || !/^https:\/\/\S+$/.test(source.url))
        wrong('a source without a library id or an https URL')
    }
  }
  return out
}

const scene = (id: string, extra: Partial<SceneEntry> = {}): SceneEntry => ({
  id,
  name: 'Desk lamp',
  tags: ['lamp', 'product'],
  category: 'product',
  author: 'Claude Opus 5.5 medium',
  licence: 'CC0-1.0',
  file: `scenes/${id}.glb`,
  bytes: 120_000,
  triangles: 4_000,
  animated: false,
  sources: [],
  thumb: `scene-thumbs/${id}.webp`,
  ...extra,
})
const list = (...scenes: SceneEntry[]): SceneList => ({
  version: 1,
  categories: [...SCENE_CATEGORIES],
  scenes,
})

describe('sample scenes', () => {
  it('every sample scene entry is CC0 with a well formed file, thumbnail and category', () => {
    expect(problems(real)).toEqual([])
    // the files, when the models pack is fetched, have the sizes the list says
    for (const entry of real.scenes) {
      const glb = packageFile(`files/${entry.file}`)
      if (existsSync(glb)) expect(readFileSync(glb).length, entry.id).toBe(entry.bytes)
    }
    // and the check refuses what breaks the contract
    const library = catalogue.models[0]!.id
    expect(
      problems(
        list(scene('scene-desk-lamp', { sources: [{ model: library, licence: 'CC0-1.0' }] })),
      ),
    ).toEqual([])
    // a walking character's thumbnail mid-stride
    expect(problems(list(scene('scene-walk', { animated: true, thumbTime: 1.25 })))).toEqual([])
    expect(
      problems(
        list(
          scene('scene-a', { licence: 'CC-BY-4.0' as 'CC0-1.0' }),
          scene('scene-b', {
            sources: [
              { model: 'kenney-nothing-here', licence: 'CC0-1.0' },
              { url: 'https://example.org/robot.glb', licence: 'CC-BY-4.0' as 'CC0-1.0' },
            ],
          }),
          scene('scene-c', { file: 'scenes/other.glb', thumb: 'thumbs/scene-c.webp' }),
          scene('scene-d', { category: 'furniture' as 'product' }),
          scene('Scene E'),
          scene('scene-f', { thumbTime: 2 }),
          scene('scene-g', { animated: true, thumbTime: -1 }),
        ),
      ),
    ).toEqual([
      'scene-a: licence CC-BY-4.0',
      'scene-b: embeds kenney-nothing-here, not in the catalogue',
      'scene-b: embeds a model under CC-BY-4.0',
      'scene-c: file scenes/other.glb',
      'scene-c: thumb thumbs/scene-c.webp',
      'scene-d: category furniture',
      'Scene E: id is not scene-<kebab-case>',
      'scene-f: thumbTime on a scene that does not move',
      'scene-g: thumbTime -1 is not 0 to 600 seconds',
    ])
  })

  it('the list loads once and its names and tags follow the language', async () => {
    const english = await loadScenes()
    expect(english).toEqual(real)
    expect(await loadScenes()).toBe(english)
    const sample = list(scene('scene-desk-lamp'))
    const fr = localiseScenes(sample, {
      names: { 'scene-desk-lamp': 'Lampe de bureau' },
      tags: { lamp: 'lampe' },
    })
    expect(fr.scenes[0]).toMatchObject({
      name: 'Lampe de bureau',
      tags: ['lampe', 'product'],
      en: { name: 'Desk lamp', tags: ['lamp', 'product'] },
    })
    expect(localiseScenes(sample, null)).toBe(sample)
  })
})

describe('searching the sample scenes', () => {
  it('with a French interface the scene list finds scenes for a Chinese word', async () => {
    provideSearchLexicon(lexicon)
    // a French list keeps its English names and tags for matching
    const french = real.scenes.map((entry) => ({
      ...entry,
      name: `fr ${entry.id}`,
      tags: [],
      en: { name: entry.name, tags: entry.tags },
    }))
    expect(searchScenes(french, '马克杯')).toEqual([])
    const found = searchScenes(french, '马克杯', await queryPositions('马克杯', 'fr'))
    expect(found.map((entry) => entry.id)).toContain('scene-mug-rim-light')
    // the list's own words: every word starts a word of a name or a tag, in the list's order
    expect(searchScenes(french, 'mug').map((entry) => entry.id)).toEqual(
      real.scenes
        .filter((entry) => /(^|\s)mug/i.test([entry.name, ...entry.tags].join(' ')))
        .map((entry) => entry.id),
    )
    expect(searchScenes(french, '  ')).toEqual(french)
  })
})
