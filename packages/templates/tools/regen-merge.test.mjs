// SPDX-License-Identifier: MIT
// docs/spec/svg-asset-library.md, 14. Videos after a redraw.
import { test } from 'vitest'
import assert from 'node:assert/strict'
import { regenMerge, writeMerge } from './regen-merge-core.mjs'

/** a template as its generator wrote it: one figure group and a sound track */
const base = () => ({
  id: 'video-fox',
  name: 'Fox',
  i18n: { fr: { name: 'EN: Fox' } },
  pages: [
    {
      elements: [
        {
          id: 'f',
          type: 'group',
          assetId: 'fox',
          assetPack: 'p-07',
          children: [{ id: 'f0', path: 'M0 0Z' }],
        },
        { id: 't', type: 'text', text: 'Hello' },
      ],
    },
  ],
  audio: [{ id: 'music', src: '' }],
})

test('a regenerated template keeps the edits made after its generation', () => {
  const next = base()
  next.pages[0].elements[0].assetPack = 'p-21'
  next.pages[0].elements[0].children[0].path = 'M1 1Z'
  const current = base()
  current.i18n = { fr: { name: 'Renard' } }
  current.audio[0].src = 'asset:fox.mp3'
  current.pages[0].elements[1].text = 'Bonjour'
  const { merged, edits, conflicts } = regenMerge(base(), next, current)
  assert.deepEqual(conflicts, [])
  // the highest value the repository left as generated is taken whole
  assert.deepEqual(edits, [{ path: ['pages', 0, 'elements', 0], value: next.pages[0].elements[0] }])
  assert.equal(merged.i18n.fr.name, 'Renard')
  assert.equal(merged.audio[0].src, 'asset:fox.mp3')
  assert.equal(merged.pages[0].elements[1].text, 'Bonjour')
  assert.equal(merged.pages[0].elements[0].children[0].path, 'M1 1Z')
  // nothing edited after the generation: the regeneration as it is
  assert.deepEqual(regenMerge(base(), next, base()).merged, next)
})

test('a value both sides changed is taken from the regeneration and reported', () => {
  const next = base()
  next.pages[0].elements[0].children[0].path = 'M2 2Z'
  const current = base()
  // a winding repair of the old drawing
  current.pages[0].elements[0].children[0].path = 'M0 0 Z'
  const { merged, conflicts } = regenMerge(base(), next, current)
  assert.deepEqual(conflicts, [
    { path: ['pages', 0, 'elements', 0, 'children', 0, 'path'], current: 'M0 0 Z' },
  ])
  assert.equal(merged.pages[0].elements[0].children[0].path, 'M2 2Z')
})

test('arrays of different lengths are replaced whole', () => {
  // keyframes carry no ids: one value
  const keys = (n) => Array.from({ length: n }, (_, i) => ({ at: i * 100, x: i }))
  const b = base()
  b.pages[0].elements[0].keyframes = keys(2)
  const next = structuredClone(b)
  next.pages[0].elements[0].keyframes = keys(3)
  next.pages[0].elements[1].bold = true
  delete next.pages[0].elements[0].assetPack
  const current = structuredClone(b)
  current.pages[0].elements[0].keyframes[0].x = 9
  current.pages[0].elements[1].x = 5
  const { merged, edits, conflicts } = regenMerge(b, next, current)
  assert.deepEqual(
    edits.map((e) => [e.path.join('/'), e.value]),
    [
      ['pages/0/elements/0/assetPack', undefined],
      ['pages/0/elements/0/keyframes', keys(3)],
      ['pages/0/elements/1/bold', true],
    ],
  )
  assert.deepEqual(conflicts, [
    {
      path: ['pages', 0, 'elements', 0, 'keyframes'],
      current: current.pages[0].elements[0].keyframes,
    },
  ])
  assert.equal('assetPack' in merged.pages[0].elements[0], false)
  assert.equal(merged.pages[0].elements[1].x, 5)
})

test('elements are matched by id, so the elements the repository added or removed stay so', () => {
  const b = base()
  b.pages[0].elements.push({ id: 'u', type: 'text', text: 'Old' })
  b.pages[0].elements[0].children.push({ id: 'f1', path: 'M1 1Z' }, { id: 'f2', path: 'M2 2Z' })
  // the regeneration: f2 changed and painted first
  const next = structuredClone(b)
  next.pages[0].elements[0].children = [
    { id: 'f2', path: 'M2 3Z' },
    { id: 'f0', path: 'M0 0Z' },
    { id: 'f1', path: 'M1 1Z' },
  ]
  // the repository: a contact shadow before the figure, the old text removed, f0 repaired
  const current = structuredClone(b)
  current.pages[0].elements.splice(0, 0, { id: 'shadow', type: 'shape' })
  current.pages[0].elements.splice(3, 1)
  current.pages[0].elements[1].children[0].path = 'M0 0 Z'
  const { merged, conflicts } = regenMerge(b, next, current)
  assert.deepEqual(conflicts, [])
  assert.deepEqual(
    merged.pages[0].elements.map((e) => e.id),
    ['shadow', 'f', 't'],
  )
  assert.deepEqual(merged.pages[0].elements[1].children, [
    { id: 'f2', path: 'M2 3Z' },
    { id: 'f0', path: 'M0 0 Z' },
    { id: 'f1', path: 'M1 1Z' },
  ])
  // the same ids in the same order: only the changed values are edited
  const plain = structuredClone(b)
  plain.pages[0].elements[0].children[0].path = 'M0 0 Z'
  const again = structuredClone(b)
  again.pages[0].elements[0].children[2].path = 'M9 9Z'
  assert.deepEqual(
    regenMerge(b, again, plain).edits.map((e) => e.path.join('/')),
    ['pages/0/elements/0/children/2'],
  )
  // a redrawn figure with other pieces is one value, taken from the regeneration
  const pieces = [{ id: 'g0', path: 'M7 7Z' }, { id: 'g1' }, { id: 'g2' }]
  const redrawn = structuredClone(b)
  redrawn.pages[0].elements[0].children = pieces
  const r = regenMerge(b, redrawn, plain)
  assert.deepEqual(
    r.conflicts.map((c) => c.path.join('/')),
    ['pages/0/elements/0/children'],
  )
  assert.deepEqual(r.merged.pages[0].elements[0].children, pieces)
})

test('writing changes only the regenerated values in the template text', () => {
  const current = base()
  current.i18n = { fr: { name: 'Renard' } }
  // the repository's own layout of the text: i18n on one line
  const layout = (t) =>
    JSON.stringify(t, null, 2).replace(
      /"i18n": \{[\s\S]*?\n {2}\},/,
      '"i18n": {"fr": {"name": "Renard"}},',
    ) + '\n'
  const text = layout(current)
  const next = base()
  next.pages[0].elements[0].children[0].path = 'M1 1Z'
  next.pages[0].elements[1].bold = true
  delete next.pages[0].elements[0].assetPack
  const { edits } = regenMerge(base(), next, JSON.parse(text))
  const out = writeMerge(text, edits)
  assert.equal(out, layout({ ...next, i18n: current.i18n }))
})
