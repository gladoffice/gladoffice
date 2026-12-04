// SPDX-License-Identifier: Apache-2.0
// packages/templates/IMPORT.md, Package T: the import of Dot's T1 and T2 deliveries.
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test, after } from 'node:test'
import { strToU8, zipSync } from 'fflate'
import { plan } from '../compare.mjs'
import { decideRedo, decisionFile, signalsOf, subjectKept } from '../lib/decide.mjs'
import { readDelivery, readZip, sha256 } from '../lib/delivery.mjs'
import { blocking } from '../lib/gates.mjs'
import { choosePicture, mergeQueue, wireSlots, withStandIns } from '../lib/slots.mjs'

const tempDirs = []
after(() => {
  for (const dir of tempDirs) rmSync(dir, { recursive: true, force: true })
})

/** a new folder in the OS temp dir, removed after this file's tests */
function tempDir(prefix) {
  const dir = mkdtempSync(join(tmpdir(), prefix))
  tempDirs.push(dir)
  return dir
}

const ID = 'poster-quiet-harbour-t002'
const BRIEF =
  'Gouache picture book look. Subject: one small harbour at dawn with three boats. Landscape 3:2, calm sky across the top third. ' +
  'Soft light, colours #bf4518, #f7f5f0 and #202d34, matte paper. No text, letters, numbers, signatures, watermarks, logos or brand marks anywhere. Not in the style of any specific living artist.'

function template(over = {}) {
  const meta = {
    name: 'Quiet Harbour Days',
    description: 'A gouache poster for a harbour festival weekend.',
    tags: ['poster', 'harbour'],
  }
  const en = (t) => ({
    name: `EN: ${t.name}`,
    description: `EN: ${t.description}`,
    tags: t.tags.map((x) => `EN: ${x}`),
  })
  return {
    id: ID,
    ...meta,
    category: 'poster',
    author: 'GPT 6.2 Astra xhigh',
    width: 1296,
    height: 1728,
    styles: ['gouache-flat'],
    i18n: { zh: en(meta), fr: en(meta) },
    pages: [
      {
        id: 'p1',
        elements: [
          {
            id: 'hero',
            type: 'image',
            src: 'asset:t002-hero.png',
            width: 900,
            height: 600,
            naturalAspect: 1.5,
          },
          {
            id: 'boat',
            type: 'image',
            src: 'asset:t002-boat.png',
            width: 300,
            height: 300,
            naturalAspect: 1,
          },
          { id: 'title', type: 'text', text: 'Quiet Harbour Days' },
        ],
      },
    ],
    ...over,
  }
}

const slots = [
  {
    asset: 't002-boat.png',
    page: 1,
    element: 'boat',
    holder: 'image',
    frame: [300, 300],
    kind: 'illustration',
    cutout: true,
    fill: 'generate',
    query: 'small fishing boat',
    brief: BRIEF,
    palette: ['#bf4518', '#f7f5f0', '#202d34'],
    textSide: 'none',
  },
  {
    asset: 't002-hero.png',
    page: 1,
    element: 'hero',
    holder: 'image',
    frame: [900, 600],
    kind: 'photo',
    cutout: false,
    fill: 'library',
    query: 'harbour boats dawn',
    textSide: 'top',
  },
]

/** A delivery zip as `t1.py deliver` writes it; `edit(files)` changes it before zipping. */
function deliveryZip(edit = () => {}, label = 'T1-B01') {
  const t = template()
  const files = {
    [`files/templates/${ID}.json`]: strToU8(JSON.stringify(t, null, 2)),
    [`files/slots/${ID}.json`]: strToU8(JSON.stringify({ template: ID, slots }, null, 2)),
    'files/assets/img/t002-hero.png': strToU8('png-hero'),
    'files/assets/img/t002-boat.png': strToU8('png-boat'),
    [`notes/checks/${ID}.json`]: strToU8(
      JSON.stringify({ id: ID, status: 'CLEAN', critic: { accepted: [] } }),
    ),
  }
  const hashes = Object.fromEntries(Object.entries(files).map(([k, v]) => [k, sha256(v)]))
  const record = { kind: 'photo', width: 480, height: 320 }
  Object.assign(files, {
    'REPORT.md': strToU8('# Report'),
    'summary.json': strToU8(
      JSON.stringify({
        delivery: label,
        batch: 'T1-B01',
        series: label.slice(0, 2),
        templates: [ID],
        hashes,
      }),
    ),
    'assets-manifest-additions.json': strToU8(
      JSON.stringify({ 't002-hero.png': record, 't002-boat.png': record }),
    ),
    'picture-slots.json': strToU8(JSON.stringify(slots.map((s) => ({ template: ID, ...s })))),
    'pending-meta-ids.txt': strToU8(`${ID}\n`),
    SHA256SUMS: strToU8(
      Object.entries(hashes)
        .map(([k, h]) => `${h}  ${k}`)
        .join('\n') + '\n',
    ),
  })
  edit(files)
  return Buffer.from(zipSync(files))
}

function unpack(bytes) {
  const dir = tempDir('dot-read-')
  const path = join(dir, 'delivery.zip')
  writeFileSync(path, bytes)
  return readZip(path, dir)
}

test('a T1 delivery is read and checked against its SHA256SUMS and summary', async () => {
  const { files, problems } = await unpack(deliveryZip())
  assert.deepEqual(problems, [])
  const d = readDelivery(files)
  assert.deepEqual(d.problems, [])
  assert.equal(d.label, 'T1-B01')
  assert.equal(d.series, 'T1')
  assert.equal(d.redo, false)
  assert.deepEqual(
    d.templates.map((t) => [t.id, t.slots.length, t.own]),
    [[ID, 2, []]],
  )
})

test('a delivery with a changed file, an unlisted file or a stray path is refused', async () => {
  const changed = readDelivery(
    (await unpack(deliveryZip((f) => (f['files/assets/img/t002-hero.png'] = strToU8('other')))))
      .files,
  )
  assert.match(changed.problems.join('\n'), /t002-hero\.png: SHA-256 differs/)
  const extra = readDelivery(
    (await unpack(deliveryZip((f) => (f['files/slots/x.json'] = strToU8('{}'))))).files,
  )
  assert.match(extra.problems.join('\n'), /files\/slots\/x\.json is not listed in SHA256SUMS/)
  const stray = await unpack(deliveryZip((f) => (f['tools/run.py'] = strToU8('print(1)'))))
  assert.match(stray.problems.join('\n'), /unexpected file in the delivery: tools\/run\.py/)
})

test('the package rules: author, created, English-first metadata and a slot for every frame', async () => {
  const bad = template({ author: 'GPT 6 Astra xhigh', created: '2026-11-18T00:00:00Z' })
  bad.pages[0].elements.push({
    id: 'extra',
    type: 'image',
    src: 'asset:t002-extra.png',
    width: 10,
    height: 10,
  })
  const d = readDelivery(
    (
      await unpack(
        deliveryZip((f) => (f[`files/templates/${ID}.json`] = strToU8(JSON.stringify(bad)))),
      )
    ).files,
  )
  const own = d.templates[0].own.join('\n')
  assert.match(own, /author "GPT 6 Astra xhigh"/)
  assert.match(own, /"created" is set/)
  assert.match(own, /no slot record for t002-extra\.png/)
})

test('a split delivery is joined and checked against its SHA256 file', async () => {
  const dir = tempDir('dot-t-')
  const zip = deliveryZip()
  const name = 'gladoffice-templates-T1-B01-20261118-1200.zip'
  const half = Math.ceil(zip.length / 2)
  writeFileSync(join(dir, `${name}.part001`), zip.subarray(0, half))
  writeFileSync(join(dir, `${name}.part002`), zip.subarray(half))
  writeFileSync(
    join(dir, 'T1-B01-SHA256.txt'),
    `${sha256(zip.subarray(0, half))}  ${name}.part001  ${half}\n${'0'.repeat(64)}  ${name}.part002  1\n`,
  )
  const r = await readZip(join(dir, `${name}.part001`), dir)
  assert.equal(readDelivery(r.files).label, 'T1-B01')
  assert.deepEqual(r.problems, [
    `${name}.part002: SHA-256 differs from T1-B01-SHA256.txt`,
    `${name}.part002: size differs from T1-B01-SHA256.txt`,
  ])
})

const hit = (id, match, more = {}) => ({
  id,
  match,
  kind: 'photo',
  aspect: 1.5,
  textSide: 'none',
  styles: [],
  width: 1200,
  height: 800,
  ...more,
})

test('a slot gets the best library picture, never one its template already uses', () => {
  const slot = slots[1]
  assert.equal(choosePicture(slot, [hit('a.webp', 1), hit('b.webp', 0.67)]).pick.id, 'a.webp')
  assert.equal(
    choosePicture(slot, [hit('a.webp', 1), hit('b.webp', 0.67)], {
      inTemplate: new Set(['a.webp']),
    }).pick.id,
    'b.webp',
  )
  assert.equal(choosePicture(slot, [hit('a.webp', 1)], { inTemplate: new Set(['a.webp']) }), null)
  // the batch's pictures only when nothing else fits; a cut-out slot takes a cut-out
  assert.equal(
    choosePicture(slot, [hit('a.webp', 1), hit('b.webp', 0.67)], { inBatch: new Set(['a.webp']) })
      .pick.id,
    'b.webp',
  )
  assert.equal(
    choosePicture(slots[0], [hit('a.webp', 1), hit('c.webp', 0.8, { kind: 'cut-out' })]).pick.id,
    'c.webp',
  )
  assert.equal(choosePicture(slot, [hit('d.webp', 0.33)]).weak, true)
})

test('wiring fills every frame, queues the AI brief and keeps its stand-in', async () => {
  const d = readDelivery((await unpack(deliveryZip())).files)
  const hits = {
    [`${ID}/t002-hero.png`]: [hit('harbour.webp', 1)],
    [`${ID}/t002-boat.png`]: [
      hit('harbour.webp', 1),
      hit('boat-cut.webp', 0.67, { kind: 'cut-out', aspect: 1, width: 800, height: 800 }),
    ],
  }
  const sizes = {
    'harbour.webp': { width: 1200, height: 800 },
    'boat-cut.webp': { width: 800, height: 800 },
  }
  const w = wireSlots(d.templates[0], hits, {
    size: (n) => sizes[n],
    batch: 'T1-B01',
    now: new Date('2026-11-18T10:00:00Z'),
  })
  const [hero, boat] = w.template.pages[0].elements
  assert.equal(hero.src, 'asset:harbour.webp')
  assert.equal(hero.naturalAspect, 1.5)
  assert.equal(boat.src, 'asset:boat-cut.webp')
  assert.equal(boat.naturalAspect, 1)
  assert.equal(
    d.templates[0].template.pages[0].elements[0].src,
    'asset:t002-hero.png',
    'the delivered template is not changed',
  )
  assert.deepEqual(
    w.fills.map((f) => [f.slot, f.picture, f.standIn]),
    [
      ['t002-hero.png', 'harbour.webp', false],
      ['t002-boat.png', 'boat-cut.webp', true],
    ],
  )
  assert.equal(w.queue.length, 1)
  assert.equal(w.queue[0].key, `${ID}/t002-boat.png`)
  assert.equal(w.queue[0].standIn, 'boat-cut.webp')
  assert.equal(w.queue[0].brief, BRIEF)
  assert.equal(w.queue[0].queuedAt, '2026-11-18T10:00:00Z')
})

test('the queue replaces an entry of the same slot; stand-ins of re-imported templates are replaced', () => {
  const a = {
    key: 'x/1',
    template: 'x',
    page: 1,
    element: 'e',
    slot: '1',
    standIn: 'a.webp',
    batch: 'T1-B01',
  }
  const text = mergeQueue(mergeQueue('', [a]), [
    { ...a, standIn: 'b.webp' },
    { ...a, key: 'y/1', template: 'y' },
  ])
  assert.deepEqual(
    text
      .trim()
      .split('\n')
      .map((l) => JSON.parse(l).standIn),
    ['b.webp', 'a.webp'],
  )
  const list = withStandIns({ x: { '2/old': { standIn: 'z.webp' } } }, [a], ['x'])
  assert.deepEqual(list, { x: { '1/e': { standIn: 'a.webp', slot: '1', batch: 'T1-B01' } } })
})

test('accepted critic findings are taken only for overlaps, at most three', () => {
  const issue = (check, ids) => ({ check, severity: 'warn', page: 0, ids, message: 'm' })
  const accepted = [
    { check: 'overlap', page: 1, ids: ['a'], why: 'a sticker' },
    { check: 'crossing', page: 1, ids: ['b'], why: 'x' },
  ]
  const r = blocking(
    [
      issue('overlap', ['a']),
      issue('crossing', ['b']),
      { ...issue('orphan', ['c']), severity: 'info' },
    ],
    accepted,
  )
  assert.deepEqual(
    r.accepted.map((a) => a.why),
    ['a sticker'],
  )
  assert.equal(r.blocking.length, 1)
  assert.match(r.blocking[0], /crossing/)
})

test('a redo replaces the old template only when it is equal or better', () => {
  const old = signalsOf({ blocking: [], audit: [], issues: [], frames: 2 })
  const fills = [{ picture: 'a.webp', weak: false, standIn: false }]
  const same = signalsOf({ fills, subject: 0.8 })
  assert.equal(decideRedo(old, same).decision, 'new')
  const worse = signalsOf({ blocking: ['p1 crossing'], fills, subject: 0.8 })
  assert.deepEqual(decideRedo(old, worse).decision, 'old')
  const weak = signalsOf({
    fills: [{ picture: 'a.webp', weak: true, standIn: false }],
    subject: 0.8,
  })
  assert.match(decideRedo(old, weak).reasons.join(), /match their query weakly/)
  const drifted = signalsOf({ fills, subject: 0.1 })
  assert.equal(decideRedo(old, drifted).auto, 'old')
  // a reviewer's override wins over the signals, never over a failed gate
  assert.equal(decideRedo(old, worse, { override: 'new' }).decision, 'new')
  assert.equal(decideRedo(old, same, { gate: ['validate: x'], override: 'new' }).decision, 'old')
})

test("the decision file keeps a reviewer's override and note", () => {
  const previous = { templates: { a: { override: 'old', note: 'the old crop is better' } } }
  const f = decisionFile(
    previous,
    'T2-B01',
    [{ id: 'a', decision: 'old', auto: 'new', reasons: [], old: {}, new: {} }],
    new Date('2026-11-18T10:00:00Z'),
  )
  assert.equal(f.templates.a.override, 'old')
  assert.equal(f.templates.a.note, 'the old crop is better')
  assert.equal(f.decidedAt, '2026-11-18T10:00:00Z')
})

test('the subject share counts the old name and description words the redo still uses', () => {
  const old = template()
  assert.equal(subjectKept(old, template()), 1)
  const other = template({
    name: 'Night Market Tacos',
    description: 'A flyer for street food stalls.',
    tags: [],
  })
  other.pages[0].elements[2].text = 'Tacos tonight'
  assert.ok(subjectKept(old, other) < 0.2)
})

test('the contact sheet plan renders each version and puts three templates on a sheet', () => {
  const t = template()
  const rows = ['a', 'b', 'c', 'd'].map((id) => ({
    id,
    columns: [
      { title: 'old', template: t },
      { title: 'new', template: t },
    ],
  }))
  const { renders, cells } = plan(rows)
  assert.equal(renders.length, 8)
  assert.deepEqual(renders[0].renders, ['render/old/a/p1.jpg'])
  assert.deepEqual(
    cells.map((c) => `${c.sheet}#${c.cell}`),
    ['sheet-01.jpg#1', 'sheet-01.jpg#2', 'sheet-01.jpg#3', 'sheet-02.jpg#1'],
  )
})

test('the repository validator runs on a template outside the catalogue, created and schemes left to the import', async () => {
  const { readFileSync } = await import('node:fs')
  const { loadCatalog } = await import('../../../packages/templates/scripts/validate-core.mjs')
  const { TEMPLATES, validateOne } = await import('../lib/gates.mjs')
  const t = JSON.parse(
    readFileSync(join(TEMPLATES, 'poster-second-chance-friends-o005.json'), 'utf8'),
  )
  delete t.created
  const catalog = loadCatalog()
  assert.deepEqual(validateOne(t, catalog), [])
  t.pages[0].elements.push({
    id: 'ph',
    type: 'image',
    src: 'asset:o005-redo-x.png',
    x: 0,
    y: 0,
    width: 10,
    height: 10,
    naturalAspect: 1,
  })
  assert.match(validateOne(t, catalog).join('\n'), /o005-redo-x\.png/)
})
