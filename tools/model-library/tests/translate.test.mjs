// SPDX-License-Identifier: Apache-2.0
// The model library's translation tool (docs/spec/scene3d.md, Model library): batches,
// merging finished batches, and the check.
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import {
  checkProblems,
  entryProblems,
  exportTo,
  MAX_LENGTH,
  mergeBatch,
  mergeFrom,
  readSamples,
  SAMPLE_RULES,
  sourceHash,
  TARGETS,
} from '../translate.mjs'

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
      license: 'SPDX-License-Identifier: MIT',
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
