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
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join, sep } from 'node:path'
import { test, after } from 'node:test'
import { TARGETS } from '../../model-library/translate.mjs'
import { MAX_LIBRARY_FILES, importAssets, readApproved } from '../import.mjs'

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
function delivery(files, root = tempDir('svg-lib-import-')) {
  mkdirSync(root, { recursive: true })
  for (const [id, text] of Object.entries(files)) writeFileSync(join(root, `${id}.svg`), text)
  return root
}

/** A fresh ASSET-MODIFICATIONS.md with the set-style list's markers, and its provenance file. */
function records(dir = tempDir('svg-lib-records-')) {
  const modificationsFile = join(dir, 'ASSET-MODIFICATIONS.md')
  writeFileSync(
    modificationsFile,
    '# Asset modifications\n\n<!-- svg-set-styles:start -->\n<!-- svg-set-styles:end -->\n\n## Next\n',
  )
  return {
    modificationsFile,
    provenanceFile: join(dir, 'library-provenance.json'),
    waiversFile: join(dir, 'library-waivers.json'),
  }
}
// never the repository's own record files
const run = (options) => importAssets({ batch: 'P1', log: () => {}, ...records(), ...options })
const readIndex = (out) => JSON.parse(readFileSync(join(out, 'index.json'), 'utf8'))
const newOut = () => join(tempDir('svg-lib-out-'), 'library')
/** A bundle's file: `{ version, assets: { id: text } }` */
const bundlePath = (out, name) => join(out, 'bundles', `${name}.json`)
const readBundle = (out, name) => JSON.parse(readFileSync(bundlePath(out, name), 'utf8'))
/** every file under `out`, relative, sorted */
const filesOf = (out) =>
  readdirSync(out, { recursive: true })
    .map(String)
    .filter((rel) => statSync(join(out, rel)).isFile())
    .map((rel) => rel.split(sep).join('/'))
    .sort()

test('the approval file lists one id per line, blank lines and comments skipped', () => {
  assert.deepEqual(readApproved(`# P1\n${PERSON}\n\n  ${DOG}  \n`), [PERSON, DOG])
})

test('import puts approved assets into their bundles and rebuilds the index', async () => {
  const from = delivery({ [PERSON]: fixture(PERSON), [DOG]: fixture(DOG), [CAT]: fixture(CAT) })
  const out = newOut()
  const result = await run({ approved: [PERSON, DOG], from: [from], out })
  assert.deepEqual(result.added, [PERSON, DOG])
  assert.deepEqual(result.refused, [])
  // one bundle per category and style, each text as approved, byte for byte
  assert.deepEqual(readBundle(out, 'people--flat-cut'), {
    version: 1,
    assets: { [PERSON]: fixture(PERSON) },
  })
  assert.deepEqual(readBundle(out, 'animals--flat-cut').assets, { [DOG]: fixture(DOG) })
  // no file per asset, no thumbnails
  assert.deepEqual(filesOf(out), [
    'bundles/animals--flat-cut.json',
    'bundles/people--flat-cut.json',
    'index.json',
    'translations/pending.json',
  ])
  assert.deepEqual(
    readIndex(out).assets.map((a) => a.id),
    [DOG, PERSON],
  )
  assert.equal(readIndex(out).format, 'glad-svg-library')
  assert.equal(readIndex(out).schema, 1)
  assert.equal(readIndex(out).version, undefined)
  // every translated language misses the new names
  const pending = JSON.parse(readFileSync(join(out, 'translations', 'pending.json'), 'utf8'))
  assert.deepEqual(pending.pending, [...TARGETS].sort())
})

test('an import into a library that is not all there is refused and changes nothing', async () => {
  const from = [delivery({ [CAT]: fixture(CAT) })]
  for (const missing of ['bundles/people--flat-cut.json', 'bundles', 'index.json']) {
    const out = newOut()
    const files = { [PERSON]: fixture(PERSON), [DOG]: fixture(DOG) }
    await run({ approved: [PERSON, DOG], from: [delivery(files)], out })
    rmSync(join(out, missing), { recursive: true })
    const read = () => filesOf(out).map((rel) => [rel, readFileSync(join(out, rel), 'utf8')])
    const before = read()
    for (const dryRun of [true, false])
      await assert.rejects(run({ approved: [CAT], from, out, dryRun }), /nothing written/, missing)
    assert.deepEqual(read(), before)
  }
})

test('import refuses an index without its format and schema', async () => {
  const out = newOut()
  mkdirSync(out, { recursive: true })
  writeFileSync(join(out, 'index.json'), '{"version":1,"license":"CC0-1.0","assets":[]}')
  await assert.rejects(
    run({ approved: [DOG], from: [delivery({ [DOG]: fixture(DOG) })], out }),
    /unsupported SVG library index/,
  )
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
  assert.ok(!existsSync(bundlePath(out, 'people--flat-cut')))
})

test('the import refuses a Claude author without its effort', async () => {
  const bare = withMeta(fixture(DOG), (meta) => {
    meta.author = 'Opus 5.5'
  })
  const from = delivery({ [DOG]: bare, [PERSON]: fixture(PERSON) })
  const result = await run({ approved: [DOG, PERSON], from: [from], out: newOut() })
  assert.deepEqual(result.added, [PERSON])
  assert.deepEqual(
    result.refused.map((r) => r.id),
    [DOG],
  )
  assert.match(
    result.refused[0].reasons.join('\n'),
    /\[author\].*Claude <Family> <version> <effort>/,
  )
})

test('a new batch adds to the existing bundles', async () => {
  const out = newOut()
  await run({ approved: [PERSON], from: [delivery({ [PERSON]: fixture(PERSON) })], out })
  const second = `${PERSON.replace(/-flat-cut$/, '')}-two-flat-cut`
  const two = withMeta(fixture(PERSON), (m) => (m.id = second))
  const result = await run({
    approved: [second, DOG],
    from: [delivery({ [second]: two, [DOG]: fixture(DOG) })],
    out,
    batch: 'P2',
  })
  assert.deepEqual(result.added, [second, DOG])
  assert.deepEqual(readBundle(out, 'people--flat-cut').assets, {
    [PERSON]: fixture(PERSON),
    [second]: two,
  })
  assert.deepEqual(
    readIndex(out).assets.map((a) => [a.id, a.batch]),
    [
      [DOG, 'P2'],
      [PERSON, 'P1'],
      [second, 'P2'],
    ],
  )
})

test('the library adds at most 100 files, whatever its size', async () => {
  // 7 categories × 10 styles (the six styles and the four set styles) of bundles, the pixel
  // style's 8 (section 15), the index, 19 translated languages, zh-TW and pending
  assert.equal(MAX_LIBRARY_FILES, 7 * 10 + 8 + 1 + TARGETS.length + 2)
  assert.equal(MAX_LIBRARY_FILES, 100)
  const files = {}
  for (const id of [PERSON, DOG, CAT, GOBLIN])
    for (let n = 0; n < 40; n++) {
      const style = /-(flat-cut|rounded-cartoon|shaded-game)$/.exec(id)[1]
      const copy = `${id.slice(0, -style.length - 1)}-n${n}-${style}`
      files[copy] = withMeta(fixture(id), (m) => (m.id = copy))
    }
  const out = newOut()
  const result = await run({ approved: Object.keys(files), from: [delivery(files)], out })
  assert.equal(result.added.length, 160)
  assert.deepEqual(result.refused, [])
  for (const lang of [...TARGETS, 'zh-TW'])
    writeFileSync(join(out, 'translations', `${lang}.json`), '{}')
  // four bundles for four category-and-style pairs, however many assets each holds
  assert.equal(filesOf(out).filter((rel) => rel.startsWith('bundles/')).length, 4)
  assert.ok(filesOf(out).length <= MAX_LIBRARY_FILES)
  assert.equal(readIndex(out).assets.length, 160)
})

test('a later folder overrides an earlier one', async () => {
  const first = delivery({ [PERSON]: fixture(PERSON), [DOG]: fixture(DOG) })
  const fixed = withMeta(fixture(PERSON), (m) => (m.name = 'Walker, redrawn'))
  const second = delivery({}, join(tempDir('svg-lib-fix-'), 'nested', 'p1'))
  writeFileSync(join(second, `${PERSON}.svg`), fixed)
  const out = newOut()
  await run({ approved: [PERSON, DOG], from: [first, join(second, '..', '..')], out })
  assert.equal(readBundle(out, 'people--flat-cut').assets[PERSON], fixed)
  assert.equal(readBundle(out, 'animals--flat-cut').assets[DOG], fixture(DOG))
  // a redraw imported later replaces the text and keeps the asset's batch
  const redraw = withMeta(fixture(PERSON), (m) => (m.name = 'Walker, P2'))
  const again = delivery({ [PERSON]: redraw })
  const result = await run({ approved: [PERSON], from: [again], out, batch: 'P2' })
  assert.deepEqual(result.replaced, [PERSON])
  assert.equal(readBundle(out, 'people--flat-cut').assets[PERSON], redraw)
  const person = readIndex(out).assets.find((a) => a.id === PERSON)
  assert.equal(person.name, 'Walker, P2')
  assert.equal(person.batch, 'P1')
})

test('import is idempotent', async () => {
  const from = delivery({ [PERSON]: fixture(PERSON), [GOBLIN]: fixture(GOBLIN) })
  const out = newOut()
  await run({ approved: [PERSON, GOBLIN], from: [from], out })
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
  const result = await run({ approved: [PERSON, GOBLIN], from: [from], out })
  assert.deepEqual(result.unchanged, [PERSON, GOBLIN])
  assert.deepEqual(result.added, [])
  assert.deepEqual(snapshot(), before)
})

test('the index holds exactly its fields, sorted', async () => {
  const ids = [PERSON, DOG, CAT, GOBLIN]
  const from = delivery(Object.fromEntries(ids.map((id) => [id, fixture(id)])))
  const out = newOut()
  await run({ approved: ids, from: [from], out, batch: 'P2' })
  const index = readIndex(out)
  assert.deepEqual(Object.keys(index), ['format', 'schema', 'license', 'assets'])
  assert.equal(index.format, 'glad-svg-library')
  assert.equal(index.schema, 1)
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
      'colours',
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
    // the dog's main colours: its orange coat and brown shade (bits 2 and 256)
    colours: 2 | 256,
    poses: Object.keys(meta.poses),
    batch: 'P2',
  })
})

test('the index lists the ready motions of a parts asset', async () => {
  const id = 'objects-teapot-rounded-cartoon'
  const pour = {
    duration: 900,
    loop: false,
    keys: [{ time: 0 }, { time: 900, values: { body: 2 } }],
  }
  const boil = { duration: 800, loop: true, keys: [{ time: 0 }, { time: 400, values: { lid: 2 } }] }
  const svg = withMeta(fixture(`outline/${id}`), (meta) => (meta.motions = { pour, boil }))
  const out = newOut()
  await run({ approved: [id], from: [delivery({ [id]: svg })], out })
  assert.deepEqual(readIndex(out).assets[0].motions, ['pour', 'boil'])
})

test('the library index declares CC0-1.0', async () => {
  // owner, 2026-11-17: the SVG asset library is CC0 1.0, like GladOffice's other pictures
  const out = newOut()
  await run({ approved: [DOG], from: [delivery({ [DOG]: fixture(DOG) })], out })
  assert.equal(readIndex(out).license, 'CC0-1.0')
  const pending = JSON.parse(readFileSync(join(out, 'translations', 'pending.json'), 'utf8'))
  assert.match(pending.$comment, /^SPDX-License-Identifier: CC0-1\.0\./)
})

test('import reads metadata stored with entities', async () => {
  const escaped = withMeta(fixture(DOG), (m) => (m.name = 'Dog "Rex"'), { escape: true })
  assert.match(escaped, /&quot;format&quot;/)
  const out = newOut()
  const result = await run({ approved: [DOG], from: [delivery({ [DOG]: escaped })], out })
  assert.deepEqual(result.added, [DOG])
  assert.equal(readBundle(out, 'animals--flat-cut').assets[DOG], escaped)
  assert.equal(readIndex(out).assets[0].name, 'Dog "Rex"')
})

test('a dry run writes nothing', async () => {
  const from = delivery({ [PERSON]: fixture(PERSON) })
  const out = newOut()
  const lines = []
  const result = await run({
    approved: [PERSON],
    from: [from],
    out,
    dryRun: true,
    log: (line) => lines.push(line),
  })
  assert.deepEqual(result.added, [PERSON])
  assert.ok(!existsSync(out))
  assert.ok(lines.some((line) => /would add/.test(line)))
})

test('a new asset or a changed name or tags puts every translated language on pending', async () => {
  const from = delivery({ [PERSON]: fixture(PERSON), [DOG]: fixture(DOG) })
  const out = newOut()
  const pendingPath = join(out, 'translations', 'pending.json')
  const pending = () => JSON.parse(readFileSync(pendingPath, 'utf8')).pending
  const all = [...TARGETS].sort()
  assert.equal(all.length, 19)
  await run({ approved: [PERSON], from: [from], out })
  assert.deepEqual(pending(), all)
  // the translators finished: merge emptied the list
  const done = () =>
    writeFileSync(
      pendingPath,
      JSON.stringify({ ...JSON.parse(readFileSync(pendingPath, 'utf8')), pending: [] }),
    )
  done()
  // nothing new: the list stays empty
  await run({ approved: [PERSON], from: [from], out })
  assert.deepEqual(pending(), [])
  // a redraw with the same name and tags keeps it empty
  const redrawn = fixture(PERSON).replace('</svg>', '\n</svg>')
  await run({ approved: [PERSON], from: [delivery({ [PERSON]: redrawn })], out })
  assert.deepEqual(pending(), [])
  // changed tags
  const retagged = withMeta(fixture(PERSON), (m) => m.tags.push('coat'))
  await run({ approved: [PERSON], from: [delivery({ [PERSON]: retagged })], out })
  assert.deepEqual(pending(), all)
  done()
  // a new asset
  await run({ approved: [DOG], from: [from], out })
  assert.deepEqual(pending(), all)
})

test('a re-import replaces the hard links of a fetched library and leaves their store as it was', async () => {
  const store = newOut()
  await run({ approved: [PERSON], from: [delivery({ [PERSON]: fixture(PERSON) })], out: store })
  // what `assets:fetch` makes: every file a read-only hard link to the store's
  const library = join(tempDir('svg-lib-fetched-'), 'library')
  const files = filesOf(store)
  for (const rel of files) {
    mkdirSync(join(library, rel, '..'), { recursive: true })
    linkSync(join(store, rel), join(library, rel))
    chmodSync(join(store, rel), 0o444)
  }
  const before = new Map(files.map((rel) => [rel, readFileSync(join(store, rel), 'utf8')]))
  // the same asset redrawn and retagged: its bundle, the index and the pending list all change
  const redrawn = withMeta(fixture(PERSON), (m) => m.tags.push('coat')).replace(
    '</svg>',
    '\n</svg>',
  )
  const result = await run({
    approved: [PERSON],
    from: [delivery({ [PERSON]: redrawn })],
    out: library,
    batch: 'P2',
  })
  assert.deepEqual(result.replaced, [PERSON])
  assert.deepEqual(result.refused, [])
  assert.equal(readBundle(library, 'people--flat-cut').assets[PERSON], redrawn)
  assert.ok(readIndex(library).assets[0].tags.includes('coat'))
  for (const [rel, text] of before) {
    assert.equal(readFileSync(join(store, rel), 'utf8'), text, `${rel} in the store is as pinned`)
    assert.ok(readFileSync(join(library, rel)).length > 0)
  }
  assert.notEqual(
    statSync(bundlePath(library, 'people--flat-cut')).ino,
    statSync(bundlePath(store, 'people--flat-cut')).ino,
  )
})

test('import keeps a declared start: "empty" and refuses it where nothing opens from nothing', async () => {
  const id = 'symbols-check-mark-mono-line'
  const meta = {
    format: 'glad-svg-asset',
    schema: 1,
    id,
    name: 'Check mark',
    tags: ['check', 'tick', 'done'],
    category: 'symbols',
    style: 'mono-line',
    view: 'icon',
    rig: 'parts',
    ground: null,
    size: null,
    swatches: [
      { id: 'outline', color: '#183E37' },
      { id: 'primary', color: '#2F6B57' },
    ],
    bones: { check: { parent: null, pivot: [100, 500], hint: 'draw-on 0..1' } },
    poses: {},
    author: 'Test',
    start: 'empty',
  }
  const check = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1000 1000" width="1000" height="1000"><metadata><gladoffice:asset xmlns:gladoffice="https://gladoffice.com/ns/svg-asset/1">${JSON.stringify(meta)}</gladoffice:asset></metadata><g data-gladoffice-bone="check"><circle cx="900" cy="150" r="30" fill="#2F6B57" data-gladoffice-swatch="primary"/><path d="M 100 500 L 400 820 L 900 150" fill="none" stroke="#183E37" stroke-width="24" data-gladoffice-swatch="outline"/></g></svg>`
  const person = withMeta(fixture(PERSON), (m) => {
    m.start = 'empty'
  })
  const out = newOut()
  const result = await run({
    approved: [id, PERSON],
    from: [delivery({ [id]: check, [PERSON]: person })],
    out,
  })
  assert.deepEqual(result.added, [id])
  assert.equal(readBundle(out, 'symbols--mono-line').assets[id], check)
  assert.match(result.refused[0].reasons.join('\n'), /\[start\]/)
})

/** The person fixture redrawn in a set style, with its delivery record. */
function setPerson(style, set, subject = 'walker') {
  const id = `people-${subject}-${style}`
  const text = withMeta(fixture(PERSON), (m) => Object.assign(m, { id, style }))
  const record = {
    set,
    source_files: [`Templates/Standing/${subject}.svg`],
    licence: 'CC0-1.0',
    author: 'Someone',
    source_url: 'https://example.org/set/',
    changes: 'Re-cut at the joints.',
    notes: 'not copied',
  }
  return { id, text, record }
}
/** A delivery folder with `people` and its provenance.json beside them. */
function setDelivery(people, edit = (r) => r) {
  const root = delivery(Object.fromEntries(people.map((p) => [p.id, p.text])))
  const file = join(root, 'provenance.json')
  writeFileSync(
    file,
    JSON.stringify(Object.fromEntries(people.map((p) => [p.id, edit({ ...p.record })]))),
  )
  return { root, file }
}

test('import records the provenance of a set-style asset and lists it in ASSET-MODIFICATIONS', async () => {
  const humaaans = setPerson('humaaans', 'humaaans')
  const peeps = setPerson('open-peeps', 'open-peeps', 'hijab-woman')
  const { root, file } = setDelivery([humaaans, peeps])
  const files = records()
  const out = newOut()
  const options = {
    approved: [peeps.id, humaaans.id],
    from: [root],
    provenance: [file],
    out,
    ...files,
  }
  // a dry run writes neither record file
  const dry = await run({ ...options, dryRun: true })
  assert.deepEqual(dry.refused, [])
  assert.ok(!existsSync(files.provenanceFile))
  const before = readFileSync(files.modificationsFile, 'utf8')
  const result = await run({ ...options, batch: 'RG2-D00' })
  assert.deepEqual(result.refused, [])
  assert.deepEqual(result.added, [peeps.id, humaaans.id])
  assert.deepEqual(readBundle(out, 'people--humaaans').assets, { [humaaans.id]: humaaans.text })
  const store = JSON.parse(readFileSync(files.provenanceFile, 'utf8'))
  assert.equal(store.version, 1)
  // ids in code-point order
  assert.deepEqual(Object.keys(store.assets), [peeps.id, humaaans.id])
  // the set and its author are the style's; the files, url and changes the record's
  assert.deepEqual(store.assets[peeps.id], {
    style: 'open-peeps',
    set: 'Open Peeps',
    author: 'Pablo Stanley',
    licence: 'CC0-1.0',
    url: 'https://example.org/set/',
    files: ['Templates/Standing/hijab-woman.svg'],
    batch: 'RG2-D00',
    changes: 'Re-cut at the joints.',
  })
  const text = readFileSync(files.modificationsFile, 'utf8')
  assert.equal(
    text,
    before.replace(
      '<!-- svg-set-styles:start -->\n',
      `<!-- svg-set-styles:start -->

- \`${peeps.id}\` (RG2-D00): Open Peeps by Pablo Stanley (https://example.org/set/, CC0-1.0), \`Templates/Standing/hijab-woman.svg\`; re-cut and rigged for GladOffice, coloured with its official palette.
- \`${humaaans.id}\` (RG2-D00): Humaaans by Pablo Stanley (https://example.org/set/, CC0-1.0), \`Templates/Standing/walker.svg\`; re-cut and rigged for GladOffice.

`,
    ),
  )
  // a second run changes nothing
  const again = await run({ ...options, batch: 'RG2-D01' })
  assert.deepEqual(again.unchanged, [peeps.id, humaaans.id])
  assert.equal(readFileSync(files.modificationsFile, 'utf8'), text)
  assert.equal(
    JSON.parse(readFileSync(files.provenanceFile, 'utf8')).assets[peeps.id].batch,
    'RG2-D00',
  )
})

test('import refuses a set-style asset without a CC0 record of its own set', async () => {
  const cases = [
    ['no record', () => undefined, /no provenance record/],
    ['another set', (r) => ({ ...r, set: 'humaaans' }), /open-peeps/],
    ['another licence', (r) => ({ ...r, licence: 'CC-BY-4.0' }), /CC0-1\.0/],
    ['no source file', (r) => ({ ...r, source_files: [] }), /source file/],
    ['a plain http page', (r) => ({ ...r, source_url: 'http://example.org/' }), /https/],
  ]
  for (const [name, edit, reason] of cases) {
    const peeps = setPerson('open-peeps', 'open-peeps')
    const { root, file } = setDelivery([peeps], edit)
    if (name === 'no record') writeFileSync(file, '{}')
    const files = records()
    const out = newOut()
    const result = await run({
      approved: [peeps.id],
      from: [root],
      provenance: [file],
      out,
      ...files,
    })
    assert.deepEqual(result.added, [], name)
    assert.match(result.refused[0]?.reasons.join('\n') ?? '', /\[provenance\]/, name)
    assert.match(result.refused[0].reasons.join('\n'), reason, name)
    assert.ok(!existsSync(files.provenanceFile), name)
  }
  // our own styles need no record
  const out = newOut()
  const own = await run({
    approved: [PERSON],
    from: [delivery({ [PERSON]: fixture(PERSON) })],
    out,
  })
  assert.deepEqual(own.added, [PERSON])
})

test('import renames a numbered set-style id from its name and keeps the delivered id', async () => {
  const named = (subject, name) => {
    const p = setPerson('humaaans', 'humaaans', subject)
    return { ...p, text: withMeta(p.text, (m) => (m.name = name)) }
  }
  const turtleneck = named('standing-02', 'Man in a navy turtleneck')
  const again = named('standing-03', 'Man in the navy turtleneck')
  const runner = named('standing-04', 'Runner, in an Orange Hoodie')
  const { root, file } = setDelivery([turtleneck, again, runner])
  const files = records()
  const out = newOut()
  const options = { from: [root], provenance: [file], out, ...files, batch: 'RG2-D01' }
  const result = await run({ ...options, approved: [turtleneck.id, again.id, runner.id] })
  const id = 'people-man-in-navy-turtleneck-humaaans'
  assert.deepEqual(result.added, [id, 'people-runner-in-orange-hoodie-humaaans'])
  // the second asset that would get the same id is refused
  assert.deepEqual(
    result.refused.map((r) => r.id),
    [again.id],
  )
  assert.match(result.refused[0].reasons.join('\n'), /\[id\].*people-man-in-navy-turtleneck/)
  // only the metadata's id changes
  const text = readBundle(out, 'people--humaaans').assets[id]
  assert.equal(text, turtleneck.text.replace(`"id":"${turtleneck.id}"`, `"id":"${id}"`))
  const store = JSON.parse(readFileSync(files.provenanceFile, 'utf8'))
  assert.equal(store.assets[id].delivered, turtleneck.id)
  assert.match(
    readFileSync(files.modificationsFile, 'utf8'),
    new RegExp(`- \`${id}\` \\(RG2-D01, delivered as \`${turtleneck.id}\`\\): Humaaans`),
  )
  // a redraw under the same numbered id replaces it; another asset may not take the id
  const redraw = { ...turtleneck, text: turtleneck.text.replace('</svg>', '<!-- redraw --></svg>') }
  const second = await run({ ...options, ...setDeliveryOptions([redraw]), approved: [redraw.id] })
  assert.deepEqual(second.replaced, [id])
  const thief = named('standing-09', 'Man in a navy turtleneck')
  const third = await run({ ...options, ...setDeliveryOptions([thief]), approved: [thief.id] })
  assert.match(third.refused[0]?.reasons.join('\n') ?? '', /\[id\]/)
  // a delivered id without a number word stays
  const hijab = setPerson('open-peeps', 'open-peeps', 'hijab-woman')
  const kept = await run({ ...options, ...setDeliveryOptions([hijab]), approved: [hijab.id] })
  assert.deepEqual(kept.added, [hijab.id])
})

/** `from` and `provenance` for a fresh delivery of `people` */
function setDeliveryOptions(people) {
  const { root, file } = setDelivery(people)
  return { from: [root], provenance: [file] }
}

test('import puts a set-style name in sentence case and keeps proper nouns', async () => {
  const titled = (subject, name, style = 'humaaans', set = style) => {
    const p = setPerson(style, set, subject)
    return { ...p, text: withMeta(p.text, (m) => (m.name = name)) }
  }
  const red = titled('standing-05', 'Person in a Red Turtleneck')
  const sikh = titled('standing-30', 'Sikh DJ In A T-Shirt With An iPhone')
  const peep = titled('older-man', 'Older Man', 'open-peeps')
  const { root, file } = setDelivery([red, sikh, peep])
  const out = newOut()
  const result = await run({
    approved: [red.id, sikh.id, peep.id],
    from: [root],
    provenance: [file],
    out,
    batch: 'RG2-D01',
  })
  assert.deepEqual(result.refused, [])
  const names = Object.fromEntries(readIndex(out).assets.map((a) => [a.id, a.name]))
  assert.deepEqual(names, {
    'people-older-man-open-peeps': 'Older man',
    'people-person-in-red-turtleneck-humaaans': 'Person in a red turtleneck',
    'people-sikh-dj-in-t-shirt-with-iphone-humaaans': 'Sikh DJ in a T-shirt with an iPhone',
  })
  // only the name changes in a file that keeps its id
  assert.equal(
    readBundle(out, 'people--open-peeps').assets['people-older-man-open-peeps'],
    peep.text.replace('"name":"Older Man"', '"name":"Older man"'),
  )
  // our own styles are imported as they are
  const own = withMeta(fixture(PERSON), (m) => (m.name = 'Office Worker'))
  const mine = await run({ approved: [PERSON], from: [delivery({ [PERSON]: own })], out })
  assert.deepEqual(mine.added, [PERSON])
  assert.equal(readBundle(out, 'people--flat-cut').assets[PERSON], own)
})

test('import tags the covid-19 figures mask and medical', async () => {
  const figure = (subject, tags, file) => {
    const p = setPerson('open-peeps', 'open-peeps', subject)
    return {
      ...p,
      text: withMeta(p.text, (m) => (m.tags = tags)),
      record: { ...p.record, source_files: [file] },
    }
  }
  const nurse = figure(
    'nurse',
    ['person', 'medical', 'masked'],
    'Templates/covid-19/SVG/doc-nurse-3.svg',
  )
  const full = figure(
    'full',
    ['a', 'b', 'c', 'd', 'e', 'f', 'g'],
    'Templates/covid-19/SVG/doc-nurse-6.svg',
  )
  const plain = figure(
    'plain',
    ['person', 'blazer', 'bun'],
    'Templates/Standing/peep-standing-5.svg',
  )
  const { root, file } = setDelivery([nurse, full, plain])
  const out = newOut()
  const result = await run({
    approved: [nurse.id, full.id, plain.id],
    from: [root],
    provenance: [file],
    out,
  })
  assert.deepEqual(result.added, [nurse.id, plain.id])
  assert.match(result.refused[0]?.reasons.join('\n') ?? '', /\[tags\]/)
  const tags = Object.fromEntries(readIndex(out).assets.map((a) => [a.id, a.tags]))
  assert.deepEqual(tags[nurse.id], ['person', 'medical', 'masked', 'mask'])
  assert.deepEqual(tags[plain.id], ['person', 'blazer', 'bun'])
  assert.equal(
    readBundle(out, 'people--open-peeps').assets[nurse.id],
    nurse.text.replace(
      '"tags":["person","medical","masked"]',
      '"tags":["person","medical","masked","mask"]',
    ),
  )
})

test('import waives only the named diagnostics of a waived asset', async () => {
  // two checker errors of one rule: <text> and <foreignObject> are not allowed
  const broken = fixture(PERSON).replace(
    '</svg>',
    '<text x="1" y="1">Hi</text><foreignObject/></svg>',
  )
  const dog = fixture(DOG).replace('</svg>', '<text x="1" y="1">Hi</text></svg>')
  const from = delivery({ [PERSON]: broken, [DOG]: dog })
  const { waiversFile, ...files } = records()
  const waiver = (waive) => ({ decision: 'owner, 2026-11-22', reason: 'accepted as drawn', waive })
  const write = (assets) => writeFileSync(waiversFile, JSON.stringify({ version: 1, assets }))
  const lines = []
  const importBoth = (out = newOut()) =>
    run({
      approved: [PERSON, DOG],
      from: [from],
      out,
      ...files,
      waiversFile,
      log: (l) => lines.push(l),
    })
  // one diagnostic waived: the asset is still refused for the other one
  write({ [PERSON]: waiver([{ rule: 'element', match: '<text>' }]) })
  let result = await importBoth()
  assert.deepEqual(result.added, [])
  assert.deepEqual(result.refused[0].reasons, ['[element] line 78: <foreignObject> is not allowed'])
  // the right message under another rule waives nothing
  write({
    [PERSON]: waiver([
      { rule: 'view', match: '<text>' },
      { rule: 'view', match: '<foreignObject>' },
    ]),
  })
  result = await importBoth()
  assert.equal(result.refused[0].reasons.length, 2)
  // both named: the asset goes in byte for byte; the dog, without a waiver, is refused
  write({
    [PERSON]: waiver([
      { rule: 'element', match: '<text>' },
      { rule: 'element', match: '<foreignObject>' },
      { rule: 'setup', match: 'hand-r points' },
    ]),
  })
  lines.length = 0
  const out = newOut()
  result = await importBoth(out)
  assert.deepEqual(result.added, [PERSON])
  assert.deepEqual(
    result.refused.map((r) => r.id),
    [DOG],
  )
  assert.equal(readBundle(out, 'people--flat-cut').assets[PERSON], broken)
  assert.ok(
    lines.some(
      (l) => l.startsWith(`waived ${PERSON} [element]: <text>`) && l.includes('owner, 2026-11-22'),
    ),
  )
  assert.ok(lines.some((l) => l.includes('unused') && l.includes('hand-r points')))
})
