// SPDX-License-Identifier: Apache-2.0
// docs/spec/svg-asset-library.md, 14. Import into the library.
import assert from 'node:assert/strict'
import {
  chmodSync,
  existsSync,
  linkSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import { test } from 'node:test'
import { TARGETS } from '../../model-library/translate.mjs'
import { importAssets, readApproved } from '../import.mjs'

const FIXTURES = new URL('./fixtures/', import.meta.url)
const PERSON = 'people-walker-jacket-flat-cut'
const DOG = 'animals-dog-trot-flat-cut'
const CAT = 'animals-cat-tabby-rounded-cartoon'
const GOBLIN = 'people-goblin-scout-shaded-game'
const fixture = (id) => readFileSync(new URL(`${id}.svg`, FIXTURES), 'utf8')
const META = /(<gladoffice:asset[^>]*>)(.*?)(<\/gladoffice:asset>)/s

/** `svg` with its metadata changed by `edit`; `escape` stores it with `&quot;` */
function withMeta(svg, edit, { escape = false } = {}) {
  return svg.replace(META, (_, a, json, b) => {
    const meta = JSON.parse(json)
    edit(meta)
    const text = JSON.stringify(meta)
    return `${a}${escape ? text.replaceAll('"', '&quot;') : text}${b}`
  })
}

/** A fresh delivery folder holding the given files `{ id: text }`. */
function delivery(files, root = mkdtempSync(join(tmpdir(), 'svg-lib-import-'))) {
  mkdirSync(root, { recursive: true })
  for (const [id, text] of Object.entries(files)) writeFileSync(join(root, `${id}.svg`), text)
  return root
}

/** A thumbnail step that writes a fake WebP and records its calls. */
function fakeThumbs() {
  const calls = []
  const thumbnail = (svgPath, thumbPath, box) => {
    calls.push({ id: basename(svgPath, '.svg'), box })
    writeFileSync(thumbPath, `RIFF ${basename(svgPath)}`)
  }
  return { calls, thumbnail }
}

const run = (options) => importAssets({ batch: 'P1', log: () => {}, ...options })
const readIndex = (out) => JSON.parse(readFileSync(join(out, 'index.json'), 'utf8'))
const newOut = () => join(mkdtempSync(join(tmpdir(), 'svg-lib-out-')), 'library')

test('the approval file lists one id per line, blank lines and comments skipped', () => {
  assert.deepEqual(readApproved(`# P1\n${PERSON}\n\n  ${DOG}  \n`), [PERSON, DOG])
})

test('import copies approved assets, writes thumbnails and rebuilds the index', async () => {
  const from = delivery({ [PERSON]: fixture(PERSON), [DOG]: fixture(DOG), [CAT]: fixture(CAT) })
  const out = newOut()
  const { calls, thumbnail } = fakeThumbs()
  const result = await run({ approved: [PERSON, DOG], from: [from], out, thumbnail })
  assert.deepEqual(result.added, [PERSON, DOG])
  assert.deepEqual(result.refused, [])
  // the files as approved, byte for byte, and a thumbnail each
  for (const id of [PERSON, DOG]) {
    assert.equal(readFileSync(join(out, 'files', `${id}.svg`), 'utf8'), fixture(id))
    assert.ok(existsSync(join(out, 'files', 'thumbs', `${id}.webp`)))
  }
  assert.ok(!existsSync(join(out, 'files', `${CAT}.svg`)))
  // 480 px on the longer side: the dog is landscape
  assert.deepEqual(calls, [
    { id: PERSON, box: { width: 1000, height: 1000 } },
    { id: DOG, box: { width: 1000, height: 750 } },
  ])
  assert.deepEqual(
    readIndex(out).assets.map((a) => a.id),
    [DOG, PERSON],
  )
  // every translated language misses the new names
  const pending = JSON.parse(readFileSync(join(out, 'translations', 'pending.json'), 'utf8'))
  assert.deepEqual(pending.pending, [...TARGETS].sort())
})

test('import refuses an asset with checker errors', async () => {
  const broken = fixture(PERSON).replace('</svg>', '<text x="1" y="1">Hi</text></svg>')
  const from = delivery({ [PERSON]: broken, [DOG]: fixture(DOG) })
  const out = newOut()
  const lines = []
  const result = await run({
    approved: [PERSON, DOG, 'objects-nowhere-flat-cut'],
    from: [from],
    out,
    thumbnail: fakeThumbs().thumbnail,
    log: (line) => lines.push(line),
  })
  assert.deepEqual(result.added, [DOG])
  assert.deepEqual(
    result.refused.map((r) => r.id),
    [PERSON, 'objects-nowhere-flat-cut'],
  )
  // it says why: the rule and the message
  assert.match(result.refused[0].reasons.join('\n'), /\[element\].*text/)
  assert.match(result.refused[1].reasons.join('\n'), /not found/)
  assert.ok(lines.some((line) => line.startsWith(`refused ${PERSON}`)))
  assert.ok(!existsSync(join(out, 'files', `${PERSON}.svg`)))
  assert.ok(!existsSync(join(out, 'files', 'thumbs', `${PERSON}.webp`)))
})

test('a thumbnail that cannot be made refuses the asset', async () => {
  const from = delivery({ [DOG]: fixture(DOG) })
  const out = newOut()
  const result = await run({
    approved: [DOG],
    from: [from],
    out,
    thumbnail: () => {
      throw new Error('no browser')
    },
  })
  assert.deepEqual(result.refused, [{ id: DOG, reasons: ['thumbnail: no browser'] }])
  assert.ok(!existsSync(join(out, 'files', `${DOG}.svg`)))
})

test('a later folder overrides an earlier one', async () => {
  const first = delivery({ [PERSON]: fixture(PERSON), [DOG]: fixture(DOG) })
  const fixed = withMeta(fixture(PERSON), (m) => (m.name = 'Walker, redrawn'))
  const second = delivery({}, join(mkdtempSync(join(tmpdir(), 'svg-lib-fix-')), 'nested', 'p1'))
  writeFileSync(join(second, `${PERSON}.svg`), fixed)
  const out = newOut()
  await run({
    approved: [PERSON, DOG],
    from: [first, join(second, '..', '..')],
    out,
    thumbnail: fakeThumbs().thumbnail,
  })
  assert.equal(readFileSync(join(out, 'files', `${PERSON}.svg`), 'utf8'), fixed)
  assert.equal(readFileSync(join(out, 'files', `${DOG}.svg`), 'utf8'), fixture(DOG))
  // a redraw imported later replaces the file and keeps the asset's batch
  const again = delivery({ [PERSON]: withMeta(fixture(PERSON), (m) => (m.name = 'Walker, P2')) })
  const { calls, thumbnail } = fakeThumbs()
  const result = await run({ approved: [PERSON], from: [again], out, batch: 'P2', thumbnail })
  assert.deepEqual(result.replaced, [PERSON])
  assert.deepEqual(
    calls.map((c) => c.id),
    [PERSON],
  )
  const person = readIndex(out).assets.find((a) => a.id === PERSON)
  assert.equal(person.name, 'Walker, P2')
  assert.equal(person.batch, 'P1')
})

test('import is idempotent', async () => {
  const from = delivery({ [PERSON]: fixture(PERSON), [GOBLIN]: fixture(GOBLIN) })
  const out = newOut()
  await run({ approved: [PERSON, GOBLIN], from: [from], out, thumbnail: fakeThumbs().thumbnail })
  const snapshot = () =>
    readdirSync(out, { recursive: true })
      .map(String)
      .sort()
      .map((rel) => {
        const path = join(out, rel)
        const stat = statSync(path)
        return stat.isFile() ? [rel, stat.mtimeMs, readFileSync(path, 'utf8')] : [rel]
      })
  const before = snapshot()
  const { calls, thumbnail } = fakeThumbs()
  const result = await run({ approved: [PERSON, GOBLIN], from: [from], out, thumbnail })
  assert.deepEqual(result.unchanged, [PERSON, GOBLIN])
  assert.deepEqual(result.added, [])
  assert.deepEqual(calls, [])
  assert.deepEqual(snapshot(), before)
})

test('the index holds exactly its fields, sorted', async () => {
  const ids = [PERSON, DOG, CAT, GOBLIN]
  const from = delivery(Object.fromEntries(ids.map((id) => [id, fixture(id)])))
  const out = newOut()
  await run({ approved: ids, from: [from], out, batch: 'P2', thumbnail: fakeThumbs().thumbnail })
  const index = readIndex(out)
  assert.deepEqual(Object.keys(index), ['version', 'assets'])
  assert.equal(index.version, 1)
  // by category, then style, then id
  assert.deepEqual(
    index.assets.map((a) => a.id),
    [DOG, CAT, PERSON, GOBLIN],
  )
  for (const entry of index.assets)
    assert.deepEqual(Object.keys(entry), [
      'id',
      'name',
      'tags',
      'category',
      'style',
      'view',
      'rig',
      'author',
      'size',
      'width',
      'height',
      'swatches',
      'poses',
      'batch',
    ])
  const meta = JSON.parse(META.exec(fixture(DOG))[2])
  assert.deepEqual(index.assets[0], {
    id: DOG,
    name: meta.name,
    tags: meta.tags,
    category: 'animals',
    style: 'flat-cut',
    view: meta.view,
    rig: meta.rig,
    author: meta.author,
    size: meta.size,
    width: 1000,
    height: 750,
    swatches: meta.swatches.length,
    poses: Object.keys(meta.poses),
    batch: 'P2',
  })
})

test('import reads metadata stored with entities', async () => {
  const escaped = withMeta(fixture(DOG), (m) => (m.name = 'Dog "Rex"'), { escape: true })
  assert.match(escaped, /&quot;format&quot;/)
  const out = newOut()
  const result = await run({
    approved: [DOG],
    from: [delivery({ [DOG]: escaped })],
    out,
    thumbnail: fakeThumbs().thumbnail,
  })
  assert.deepEqual(result.added, [DOG])
  assert.equal(readFileSync(join(out, 'files', `${DOG}.svg`), 'utf8'), escaped)
  assert.equal(readIndex(out).assets[0].name, 'Dog "Rex"')
})

test('a dry run writes nothing', async () => {
  const from = delivery({ [PERSON]: fixture(PERSON) })
  const out = newOut()
  const { calls, thumbnail } = fakeThumbs()
  const lines = []
  const result = await run({
    approved: [PERSON],
    from: [from],
    out,
    dryRun: true,
    thumbnail,
    log: (line) => lines.push(line),
  })
  assert.deepEqual(result.added, [PERSON])
  assert.deepEqual(calls, [])
  assert.ok(!existsSync(out))
  assert.ok(lines.some((line) => /would add/.test(line)))
})

test('a new asset or a changed name or tags puts every translated language on pending', async () => {
  const from = delivery({ [PERSON]: fixture(PERSON), [DOG]: fixture(DOG) })
  const out = newOut()
  const thumbnail = fakeThumbs().thumbnail
  const pendingPath = join(out, 'translations', 'pending.json')
  const pending = () => JSON.parse(readFileSync(pendingPath, 'utf8')).pending
  const all = [...TARGETS].sort()
  assert.equal(all.length, 19)
  await run({ approved: [PERSON], from: [from], out, thumbnail })
  assert.deepEqual(pending(), all)
  // the translators finished: merge emptied the list
  const done = () =>
    writeFileSync(
      pendingPath,
      JSON.stringify({ ...JSON.parse(readFileSync(pendingPath, 'utf8')), pending: [] }),
    )
  done()
  // nothing new: the list stays empty
  await run({ approved: [PERSON], from: [from], out, thumbnail })
  assert.deepEqual(pending(), [])
  // a redraw with the same name and tags keeps it empty
  const redrawn = fixture(PERSON).replace('</svg>', '\n</svg>')
  await run({ approved: [PERSON], from: [delivery({ [PERSON]: redrawn })], out, thumbnail })
  assert.deepEqual(pending(), [])
  // changed tags
  const retagged = withMeta(fixture(PERSON), (m) => m.tags.push('coat'))
  await run({ approved: [PERSON], from: [delivery({ [PERSON]: retagged })], out, thumbnail })
  assert.deepEqual(pending(), all)
  done()
  // a new asset
  await run({ approved: [DOG], from: [from], out, thumbnail })
  assert.deepEqual(pending(), all)
})

test('a re-import replaces the hard links of a fetched library and leaves their store as it was', async () => {
  const store = newOut()
  const { thumbnail } = fakeThumbs()
  await run({
    approved: [PERSON],
    from: [delivery({ [PERSON]: fixture(PERSON) })],
    out: store,
    thumbnail,
  })
  // what `assets:fetch` makes: every file a read-only hard link to the store's
  const library = join(mkdtempSync(join(tmpdir(), 'svg-lib-fetched-')), 'library')
  const files = []
  const walk = (dir) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const path = join(dir, entry.name)
      if (entry.isDirectory()) walk(path)
      else files.push(path.slice(store.length + 1))
    }
  }
  walk(store)
  for (const rel of files) {
    mkdirSync(join(library, rel, '..'), { recursive: true })
    linkSync(join(store, rel), join(library, rel))
    chmodSync(join(store, rel), 0o444)
  }
  const before = new Map(files.map((rel) => [rel, readFileSync(join(store, rel), 'utf8')]))
  // the same asset redrawn and retagged: file, thumbnail, index and pending list all change
  const redrawn = withMeta(fixture(PERSON), (m) => m.tags.push('coat')).replace(
    '</svg>',
    '\n</svg>',
  )
  const result = await run({
    approved: [PERSON],
    from: [delivery({ [PERSON]: redrawn })],
    out: library,
    batch: 'P2',
    thumbnail: fakeThumbs().thumbnail,
  })
  assert.deepEqual(result.replaced, [PERSON])
  assert.deepEqual(result.refused, [])
  assert.equal(readFileSync(join(library, 'files', `${PERSON}.svg`), 'utf8'), redrawn)
  assert.ok(readIndex(library).assets[0].tags.includes('coat'))
  for (const [rel, text] of before) {
    assert.equal(readFileSync(join(store, rel), 'utf8'), text, `${rel} in the store is as pinned`)
    assert.ok(readFileSync(join(library, rel)).length > 0)
  }
  assert.notEqual(
    statSync(join(library, 'files', `${PERSON}.svg`)).ino,
    statSync(join(store, 'files', `${PERSON}.svg`)).ino,
  )
  assert.equal(readdirSync(join(library, 'files', 'thumbs')).join(), `${PERSON}.webp`)
})
