// SPDX-License-Identifier: Apache-2.0
// The model library's translation tool (docs/spec/scene3d.md, Model library): batches,
// merging finished batches, and the check.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import {
  chmodSync,
  cpSync,
  linkSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import {
  checkProblems,
  entryProblems,
  exportTo,
  MAX_LENGTH,
  mergeBatch,
  mergeFrom,
  readSamples,
  readSvgLibrary,
  SAMPLE_RULES,
  sourceHash,
  SVG_LIBRARY,
  SVG_LIBRARY_RULES,
  TARGETS,
} from '../translate.mjs'

const HERE = dirname(fileURLToPath(import.meta.url))
const TOOL = join(HERE, '..', 'translate.mjs')

const model = (id, name, tags) => ({ id, name, tags, category: 'furniture' })
const catalogue = {
  models: [
    model('kenney-furniture-armchair', 'Armchair', ['seat', 'living room']),
    model('kenney-furniture-lamp', 'Floor lamp', ['light']),
  ],
}

/** a translations folder with a pending list, and a batches folder */
function folders(pending) {
  const root = mkdtempSync(join(tmpdir(), 'gladoffice-model-tr-'))
  const dir = join(root, 'translations')
  const out = join(root, 'batches')
  mkdirSync(dir)
  writeFileSync(join(dir, 'pending.json'), JSON.stringify({ $comment: 'x', pending }))
  return { root, dir, out }
}

/** every entry of a batch translated by `translate` */
const fill = (batch, translate) => ({
  ...batch,
  entries: batch.entries.map((entry) => ({ ...entry, translation: translate(entry) })),
})

test('export writes a batch per language of only what is missing, with rules and glossary', () => {
  const { root, dir, out } = folders([...TARGETS])
  try {
    writeFileSync(
      join(dir, 'fr.json'),
      JSON.stringify({
        names: { 'kenney-furniture-armchair': 'Fauteuil' },
        source: { 'kenney-furniture-armchair': sourceHash('Armchair') },
        tags: { seat: 'siège', 'living room': 'salon' },
      }),
    )
    const counts = exportTo(out, { catalogue, dir })
    assert.equal(Object.keys(counts).length, TARGETS.length)
    assert.equal(counts.de, 5)
    assert.equal(counts.fr, 2)
    const fr = JSON.parse(readFileSync(join(out, 'fr.json'), 'utf8'))
    assert.equal(fr.language, 'French')
    assert.ok(fr.rules.some((rule) => /U\+00A0/.test(rule)))
    assert.ok(fr.glossary.some((row) => row.english === 'GladOffice'))
    assert.deepEqual(fr.entries, [
      {
        kind: 'name',
        id: 'kenney-furniture-lamp',
        en: 'Floor lamp',
        category: 'furniture',
        translation: null,
      },
      { kind: 'tag', id: 'light', en: 'light', models: ['Floor lamp'], translation: null },
    ])
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('merge refuses an untranslated, empty or overlong entry', () => {
  const entry = { kind: 'name', id: 'kenney-furniture-lamp', en: 'Floor lamp' }
  assert.match(entryProblems('fr', { ...entry, translation: null })[0], /not translated/)
  assert.match(entryProblems('fr', { ...entry, translation: '  ' })[0], /empty/)
  assert.match(entryProblems('fr', { ...entry, translation: ' Lampe' })[0], /spaces/)
  const long = 'x'.repeat(MAX_LENGTH + 1)
  assert.match(entryProblems('fr', { ...entry, translation: long })[0], /longer/)
  // English left over: wrong in a language without Latin letters, plausible as a borrowed word
  assert.match(entryProblems('ja', { ...entry, translation: 'Floor lamp' })[0], /English/)
  assert.deepEqual(entryProblems('nl', { ...entry, translation: 'Floor lamp' }), [])
  assert.deepEqual(entryProblems('ja', { ...entry, en: 'SUV', translation: 'SUV' }), [])
  assert.deepEqual(entryProblems('fr', { ...entry, translation: 'Lampadaire' }), [])
  // a longer name the language keeps is taken once a reviewer marks it
  const bridge = { ...entry, en: 'Golden Gate Bridge', translation: 'Golden Gate Bridge' }
  assert.match(entryProblems('it', bridge)[0], /English/)
  assert.deepEqual(entryProblems('it', { ...bridge, same: true }), [])
  // one bad entry keeps the whole batch out
  const batch = {
    lang: 'fr',
    entries: [
      { ...entry, translation: 'Lampadaire' },
      { kind: 'tag', id: 'light', en: 'light', translation: '' },
    ],
  }
  const result = mergeBatch(catalogue, { names: {}, tags: {} }, batch)
  assert.equal(result.problems.length, 1)
  assert.deepEqual(result.translations, { names: {}, tags: {} })
  // an entry the catalogue does not have (renamed since the export) is refused too
  const renamed = { lang: 'fr', entries: [{ ...entry, en: 'Lamp', translation: 'Lampe' }] }
  assert.match(mergeBatch(catalogue, { names: {}, tags: {} }, renamed).problems[0], /catalogue/)
})

test('merge writes sorted files and takes a complete language off the pending list', () => {
  const { root, dir, out } = folders(['de', 'fr', 'ja'])
  try {
    exportTo(out, { catalogue, dir })
    const words = { Armchair: 'Fauteuil', 'Floor lamp': 'Lampadaire', seat: 'siège' }
    const fr = JSON.parse(readFileSync(join(out, 'fr.json'), 'utf8'))
    writeFileSync(join(out, 'fr.json'), JSON.stringify(fill(fr, (e) => words[e.en] ?? e.en)))
    // ja only half done: refused, and it stays pending
    const ja = JSON.parse(readFileSync(join(out, 'ja.json'), 'utf8'))
    writeFileSync(join(out, 'ja.json'), JSON.stringify(fill(ja, () => null)))
    for (const lang of TARGETS)
      if (lang !== 'fr' && lang !== 'ja') rmSync(join(out, `${lang}.json`))
    const { merged, problems } = mergeFrom(out, { catalogue, dir })
    assert.deepEqual(merged, ['fr'])
    assert.equal(problems.length, 5)
    const text = readFileSync(join(dir, 'fr.json'), 'utf8')
    assert.deepEqual(JSON.parse(text), {
      license: 'SPDX-License-Identifier: Apache-2.0',
      names: { 'kenney-furniture-armchair': 'Fauteuil', 'kenney-furniture-lamp': 'Lampadaire' },
      source: {
        'kenney-furniture-armchair': sourceHash('Armchair'),
        'kenney-furniture-lamp': sourceHash('Floor lamp'),
      },
      tags: { light: 'light', 'living room': 'living room', seat: 'siège' },
    })
    assert.ok(text.endsWith('}\n') && text.includes('\n  "names": {\n'))
    const pending = JSON.parse(readFileSync(join(dir, 'pending.json'), 'utf8'))
    assert.deepEqual(pending, { $comment: 'x', pending: ['de', 'ja'] })
    // nothing left to export for French
    assert.equal(exportTo(join(root, 'again'), { catalogue, dir }).fr, undefined)
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('merge replaces the hard links of a fetched translations folder and leaves their store as it was', () => {
  const { root, dir, out } = folders(['de', 'fr'])
  try {
    const words = { Armchair: 'x', 'Floor lamp': 'y', seat: 'z' }
    const finish = (lang) => {
      exportTo(out, { catalogue, dir })
      const batch = JSON.parse(readFileSync(join(out, `${lang}.json`), 'utf8'))
      writeFileSync(
        join(out, `${lang}.json`),
        JSON.stringify(fill(batch, (e) => words[e.en] ?? e.en)),
      )
      for (const other of TARGETS)
        if (other !== lang) rmSync(join(out, `${other}.json`), { force: true })
      return mergeFrom(out, { catalogue, dir })
    }
    assert.deepEqual(finish('fr').merged, ['fr'])
    // what `assets:fetch` makes: read-only hard links to the machine's store
    const store = join(root, 'store')
    mkdirSync(store)
    for (const name of ['fr.json', 'pending.json']) {
      linkSync(join(dir, name), join(store, name))
      chmodSync(join(store, name), 0o444)
    }
    const stored = {
      fr: readFileSync(join(store, 'fr.json'), 'utf8'),
      pending: readFileSync(join(store, 'pending.json'), 'utf8'),
    }
    assert.deepEqual(finish('de').merged, ['de'])
    assert.deepEqual(JSON.parse(readFileSync(join(dir, 'pending.json'), 'utf8')).pending, [])
    assert.ok(readFileSync(join(dir, 'de.json'), 'utf8').includes('"names"'))
    assert.equal(readFileSync(join(store, 'fr.json'), 'utf8'), stored.fr)
    assert.equal(readFileSync(join(store, 'pending.json'), 'utf8'), stored.pending)
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('check fails on a missing translation outside the pending list', () => {
  const full = {
    names: { 'kenney-furniture-armchair': 'Fauteuil', 'kenney-furniture-lamp': 'Lampadaire' },
    source: {
      'kenney-furniture-armchair': sourceHash('Armchair'),
      'kenney-furniture-lamp': sourceHash('Floor lamp'),
    },
    tags: { seat: 'siège', 'living room': 'salon', light: 'lumière' },
  }
  const others = TARGETS.filter((lang) => lang !== 'fr').sort()
  assert.deepEqual(checkProblems(catalogue, { fr: full }, others), [])
  // a missing tag and a stale name in a language not pending
  const partial = {
    ...full,
    source: { ...full.source, 'kenney-furniture-lamp': sourceHash('Lamp') },
    tags: { seat: 'siège', 'living room': 'salon' },
  }
  assert.deepEqual(checkProblems(catalogue, { fr: partial }, others), [
    'fr name kenney-furniture-lamp: stale',
    'fr tag light: missing',
  ])
  // pending: nothing missing is reported, but a complete language must leave the list
  assert.deepEqual(checkProblems(catalogue, { fr: partial }, [...TARGETS].sort()), [])
  assert.deepEqual(checkProblems(catalogue, { fr: full }, [...TARGETS].sort()), [
    'fr: complete, take it off pending.json',
  ])
  // an id or tag the catalogue lacks, and an unsorted list
  const extra = {
    ...full,
    names: { ...full.names, 'kenney-gone': 'Parti' },
    tags: { ...full.tags, gone: 'parti' },
  }
  assert.equal(checkProblems(catalogue, { fr: extra }, others).length, 2)
  assert.match(checkProblems(catalogue, { fr: full }, ['ja', 'de'])[0], /sorted/)
})

test('--samples exports the SVG samples with their own rules (svg-editor.md, Samples)', () => {
  assert.ok(Array.isArray(readSamples().models))
  assert.match(SAMPLE_RULES[0], /SVG drawing or animation/)
  assert.ok(SAMPLE_RULES.every((rule) => !/3D model|Kenney/.test(rule)))
  const out = mkdtempSync(join(tmpdir(), 'gladoffice-samples-batches-'))
  const dir = mkdtempSync(join(tmpdir(), 'gladoffice-samples-translations-'))
  writeFileSync(join(dir, 'pending.json'), '{ "pending": [] }')
  const catalogue = {
    models: [{ id: 'svg-ball', name: 'Bouncing ball', tags: ['ball'], category: 'svg' }],
  }
  try {
    const counts = exportTo(out, { catalogue, dir, rules: SAMPLE_RULES })
    assert.equal(counts.de, 2)
    const batch = JSON.parse(readFileSync(join(out, 'de.json'), 'utf8'))
    assert.deepEqual(batch.rules, SAMPLE_RULES)
  } finally {
    rmSync(out, { recursive: true, force: true })
    rmSync(dir, { recursive: true, force: true })
  }
})

test("--svg-library exports, merges and checks the library's names and tags like the samples'", () => {
  assert.ok(SVG_LIBRARY.replaceAll('\\', '/').endsWith('apps/svg/library'))
  assert.match(SVG_LIBRARY_RULES[0], /SVG asset/)
  assert.ok(
    SVG_LIBRARY_RULES.every((rule) => !/3D model|Kenney|SVG drawing or animation/.test(rule)),
  )
  assert.match(SVG_LIBRARY_RULES.at(-1), /merge --svg-library /)
  const root = mkdtempSync(join(tmpdir(), 'gladoffice-svg-library-'))
  const library = join(root, 'library')
  const out = join(root, 'batches')
  cpSync(join(HERE, 'fixtures', 'svg-library'), library, { recursive: true })
  const dir = join(library, 'translations')
  const run = (...args) => spawnSync(process.execPath, [TOOL, ...args], { encoding: 'utf8' })
  try {
    const catalogue = readSvgLibrary(library)
    assert.deepEqual(
      catalogue.models.map((asset) => [asset.id, asset.name, asset.category]),
      [
        ['cat-sitting', 'Sitting cat', 'animals'],
        ['teacher-pointing', 'Teacher', 'people'],
      ],
    )
    // every language pending and nothing translated: check passes, export writes all of it
    assert.equal(run('check', `--svg-library=${library}`).status, 0)
    assert.equal(run('export', out, `--svg-library=${library}`).status, 0)
    const fr = JSON.parse(readFileSync(join(out, 'fr.json'), 'utf8'))
    assert.deepEqual(fr.rules, SVG_LIBRARY_RULES)
    assert.deepEqual(fr.entries.slice(0, 2), [
      {
        kind: 'name',
        id: 'cat-sitting',
        en: 'Sitting cat',
        category: 'animals',
        translation: null,
      },
      {
        kind: 'name',
        id: 'teacher-pointing',
        en: 'Teacher',
        category: 'people',
        translation: null,
      },
    ])
    assert.deepEqual(
      fr.entries.slice(2).map((entry) => [entry.id, entry.models]),
      [
        ['cat', ['Sitting cat']],
        ['pet', ['Sitting cat']],
        ['person', ['Teacher']],
        ['school', ['Teacher']],
      ],
    )
    // French merged: the samples' shape, sorted, and off the pending list
    const words = {
      'Sitting cat': 'Chat assis',
      Teacher: 'Enseignante',
      cat: 'chat',
      pet: 'animal de compagnie',
      person: 'personne',
      school: 'école',
    }
    writeFileSync(join(out, 'fr.json'), JSON.stringify(fill(fr, (e) => words[e.en])))
    for (const lang of TARGETS) if (lang !== 'fr') rmSync(join(out, `${lang}.json`))
    assert.deepEqual(mergeFrom(out, { catalogue, dir }), { merged: ['fr'], problems: [] })
    const text = readFileSync(join(dir, 'fr.json'), 'utf8')
    assert.deepEqual(JSON.parse(text), {
      // the library's own licence, from its index (svg-asset-library.md, 1)
      license: 'SPDX-License-Identifier: CC0-1.0',
      names: { 'cat-sitting': 'Chat assis', 'teacher-pointing': 'Enseignante' },
      source: {
        'cat-sitting': sourceHash('Sitting cat'),
        'teacher-pointing': sourceHash('Teacher'),
      },
      tags: { cat: 'chat', person: 'personne', pet: 'animal de compagnie', school: 'école' },
    })
    assert.ok(!JSON.parse(readFileSync(join(dir, 'pending.json'), 'utf8')).pending.includes('fr'))
    assert.equal(run('check', `--svg-library=${library}`).status, 0)
    // a renamed asset makes French stale; check names it
    const index = JSON.parse(readFileSync(join(library, 'index.json'), 'utf8'))
    index.assets[1].name = 'Teacher pointing'
    writeFileSync(join(library, 'index.json'), JSON.stringify(index))
    const stale = run('check', `--svg-library=${library}`)
    assert.equal(stale.status, 1)
    assert.match(stale.stderr, /fr name teacher-pointing: stale/)
    // no index (the pack not fetched): check fails and says so
    const none = run('check', `--svg-library=${join(root, 'none')}`)
    assert.equal(none.status, 1)
    assert.match(none.stderr, /index\.json/)
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})
