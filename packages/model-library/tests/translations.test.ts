// SPDX-License-Identifier: Apache-2.0
// Names and tags in the interface language (docs/spec/scene3d.md, Model library): the
// localised catalogue, search in both languages, and the translation files.
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import {
  checkProblems,
  readCatalogue,
  readPending,
  readTranslations,
  sourceHash,
  TARGETS,
  todo,
} from '../../../tools/model-library/translate.mjs'
import {
  loadCatalogue,
  localise,
  search,
  searchCatalogueForAgent,
  type ModelCatalogue,
  type ModelEntry,
  type SceneList,
} from '../src/index'

const packageFile = (path: string) => new URL(`../${path}`, import.meta.url)
const real = JSON.parse(readFileSync(packageFile('catalogue.json'), 'utf8')) as ModelCatalogue
const scenes = JSON.parse(readFileSync(packageFile('scenes.json'), 'utf8')) as SceneList

function model(id: string, name: string, tags: string[]): ModelEntry {
  return {
    id,
    name,
    tags,
    category: 'furniture',
    source: 'kenney',
    pack: 'kenney-furniture-kit',
    sourceId: id,
    sourceUrl: 'https://kenney.nl/assets/furniture-kit',
    author: 'Kenney',
    licence: 'CC0-1.0',
    file: `models/${id}.glb`,
    bytes: 1,
    triangles: 1,
    size: [1, 1, 1],
    thumb: `thumbs/${id}.webp`,
  }
}

const catalogue: ModelCatalogue = {
  version: 1,
  categories: ['furniture'],
  packs: [],
  models: [
    model('kenney-furniture-armchair', 'Armchair', ['seat', 'living room']),
    model('kenney-furniture-bookcase', 'Bookcase', ['shelf', 'living room']),
    model('kenney-furniture-lamp', 'Floor lamp', ['light']),
  ],
}
const french = {
  names: { 'kenney-furniture-armchair': 'Fauteuil', 'kenney-furniture-lamp': 'Lampadaire' },
  tags: { seat: 'siège', 'living room': 'salon' },
}
const chinese = {
  names: { 'kenney-furniture-armchair': '扶手椅', 'kenney-furniture-bookcase': '书柜' },
  tags: { 'living room': '客厅' },
}
const ids = (list: ModelEntry[]) => list.map((entry) => entry.id)

describe('localised catalogue', () => {
  it('a localised catalogue falls back to English where a name is missing', () => {
    const fr = localise(catalogue, french)
    expect(fr.models.map((entry) => entry.name)).toEqual(['Fauteuil', 'Bookcase', 'Lampadaire'])
    expect(fr.models.map((entry) => entry.tags)).toEqual([
      ['siège', 'salon'],
      ['shelf', 'salon'],
      ['light'],
    ])
    // the English is kept for matching; the catalogue itself is untouched
    expect(fr.models[1]!.en).toEqual({ name: 'Bookcase', tags: ['shelf', 'living room'] })
    expect(catalogue.models[0]!.name).toBe('Armchair')
    expect(localise(catalogue, null)).toBe(catalogue)
    // a key of Object's prototype is no translation
    const odd = localise(
      { ...catalogue, models: [model('kenney-x', 'X', ['constructor'])] },
      { names: {}, tags: {} },
    )
    expect(odd.models[0]!.tags).toEqual(['constructor'])
  })

  it('search finds a model by its localised name and by its English name', () => {
    const fr = localise(catalogue, french)
    expect(ids(search(fr, { query: 'fauteuil' }))).toEqual(['kenney-furniture-armchair'])
    expect(ids(search(fr, { query: 'ARMCHAIR' }))).toEqual(['kenney-furniture-armchair'])
    // accents and case do not matter; tags match in both languages
    expect(ids(search(fr, { query: 'SIEGE' }))).toEqual(['kenney-furniture-armchair'])
    expect(ids(search(fr, { query: 'seat' }))).toEqual(['kenney-furniture-armchair'])
    expect(ids(search(fr, { query: 'salon' }))).toEqual([
      'kenney-furniture-armchair',
      'kenney-furniture-bookcase',
    ])
    // a name ranks above a tag in either language
    expect(ids(search(fr, { query: 'lamp' }))).toEqual(['kenney-furniture-lamp'])
    // a script without spaces matches anywhere in the word
    const zh = localise(catalogue, chinese)
    expect(ids(search(zh, { query: '柜' }))).toEqual(['kenney-furniture-bookcase'])
    expect(ids(search(zh, { query: '客厅' }))).toEqual([
      'kenney-furniture-armchair',
      'kenney-furniture-bookcase',
    ])
    expect(ids(search(zh, { query: 'bookcase' }))).toEqual(['kenney-furniture-bookcase'])
    // agents get the names of the catalogue they search
    expect(searchCatalogueForAgent(zh, '扶手')[0]!.name).toBe('扶手椅')
  })

  it('loads a language once, and English where it has no translations', async () => {
    const first = loadCatalogue('xx')
    expect(loadCatalogue('xx')).toBe(first)
    const loaded = await first
    expect(loaded.models.map((entry) => entry.name)).toEqual(real.models.map((e) => e.name))
    expect(await loadCatalogue('en')).toBe(await loadCatalogue())
  })
})

describe('translation files', () => {
  const dir = packageFile('translations')
  const files = readdirSync(dir).filter((file) => file.endsWith('.json') && file !== 'pending.json')

  it('the translation files hold only catalogue ids and tags', () => {
    // the sample scenes' names and tags are translated with the models' (scene3d.md)
    const entries = [...real.models, ...scenes.scenes]
    const allIds = new Set(entries.map((entry) => entry.id))
    const allTags = new Set(entries.flatMap((entry) => entry.tags))
    const sorted = (keys: string[]) => [...keys].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0))
    for (const file of files) {
      expect(TARGETS.includes(file.slice(0, -5)) || file === 'zh-TW.json', file).toBe(true)
      const data = JSON.parse(readFileSync(new URL(file, `${dir.href}/`), 'utf8'))
      expect(Object.keys(data).sort(), file).toEqual(['license', 'names', 'source', 'tags'])
      for (const id of Object.keys(data.names)) expect(allIds.has(id), `${file} ${id}`).toBe(true)
      for (const tag of Object.keys(data.tags))
        expect(allTags.has(tag), `${file} ${tag}`).toBe(true)
      expect(Object.keys(data.source), file).toEqual(Object.keys(data.names))
      for (const part of ['names', 'source', 'tags'])
        expect(Object.keys(data[part]), `${file} ${part} sorted`).toEqual(
          sorted(Object.keys(data[part])),
        )
      for (const text of [...Object.values(data.names), ...Object.values(data.tags)])
        expect(String(text).trim(), file).not.toBe('')
    }
    expect(existsSync(new URL('translations/en.json', packageFile('')))).toBe(false)
  })

  it('a stale translation is exported again', () => {
    const translations = {
      names: { 'kenney-furniture-armchair': 'Fauteuil', 'kenney-furniture-bookcase': 'Étagère' },
      source: {
        'kenney-furniture-armchair': sourceHash('Armchair'),
        // translated when the model was called otherwise
        'kenney-furniture-bookcase': sourceHash('Shelf'),
      },
      tags: { seat: 'siège', 'living room': 'salon', shelf: 'étagère', light: 'lumière' },
    }
    expect(todo(catalogue, translations)).toEqual([
      {
        kind: 'name',
        id: 'kenney-furniture-bookcase',
        en: 'Bookcase',
        category: 'furniture',
        previous: 'Étagère',
        translation: null,
      },
      {
        kind: 'name',
        id: 'kenney-furniture-lamp',
        en: 'Floor lamp',
        category: 'furniture',
        translation: null,
      },
    ])
  })
})

describe('every catalogue id and tag is translated in every language not pending', () => {
  const pending: string[] = readPending()
  const all = readTranslations()
  // the sample scenes' names and tags are translated with the models' (scene3d.md)
  const withScenes = readCatalogue()
  it('the per-language check counts the sample scenes as catalogue entries', () => {
    const ids = new Set(withScenes.models.map((entry: { id: string }) => entry.id))
    for (const scene of scenes.scenes) expect(ids.has(scene.id), scene.id).toBe(true)
    // a translated scene name is no problem once the scenes are in the catalogue
    const scene = { id: 'scene-probe', name: 'Probe', tags: ['probe'], category: 'abstract' }
    const catalogue = { ...real, models: [...real.models, scene as unknown as ModelEntry] }
    const names = { names: { 'scene-probe': 'Sonde' }, tags: { probe: 'sonde' } }
    const flagged = (c: typeof real) =>
      checkProblems(c, { fr: names }, []).filter((p: string) => p.includes('not in the catalogue'))
    expect(flagged(real).length).toBeGreaterThan(0)
    expect(flagged(catalogue)).toEqual([])
  })
  it('the pending list is sorted and names only languages not complete yet', () => {
    const problems = checkProblems(withScenes, all, pending).filter(
      (p: string) => p.startsWith('pending.json') || / complete, take it off/.test(p),
    )
    expect(problems).toEqual([])
  })
  for (const lang of TARGETS as string[])
    it.skipIf(pending.includes(lang))(lang, () => {
      const problems = checkProblems(withScenes, { [lang]: all[lang] }, []).filter(
        (p: string) => p.startsWith(`${lang} `) || p.startsWith(`${lang}:`),
      )
      expect(problems).toEqual([])
    })
})
