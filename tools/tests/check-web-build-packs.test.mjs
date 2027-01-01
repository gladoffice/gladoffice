// SPDX-License-Identifier: Apache-2.0
// The built copies of the packed files against their pins in packs.json
// (docs/spec/architecture.md, Large files outside git), and the files the bundled code loads
// by address (Generated build inputs).
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import { packedCopyErrors } from '../check-web-build/packs.mjs'
import { unbundledUrlErrors } from '../check-web-build/sites.mjs'
import { OPTIONAL_GROUPS } from '../packs/packs-lib.mjs'

const sha = (text) => createHash('sha256').update(text).digest('hex')
/** a pin for `text`, as packs.json writes it */
const pin = (text) => [sha(text), Buffer.byteLength(text), 'pack-01.tar']

/** a temporary folder holding `files` (path → text), removed after the test */
function folder(t, files) {
  const root = mkdtempSync(join(tmpdir(), 'packed-copies-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true })
    writeFileSync(join(root, path), text)
  }
  return root
}

const INDEX = '{"version":2,"assets":[1,2,3]}'
const BUNDLE = '{"bundle":"animals"}'
const FONTS = '{"families":{}}'
const FACE = 'woff2 bytes'
const PICTURE = 'webp bytes'
const pins = {
  'apps/svg/library/index.json': pin(INDEX),
  'apps/svg/library/bundles/animals.json': pin(BUNDLE),
  'packages/fonts/hosted/manifest.json': pin(FONTS),
  'packages/fonts/hosted/inter/inter-400.woff2': pin(FACE),
  'packages/templates/assets/img/a.webp': pin(PICTURE),
}
const builtFiles = {
  'dist/templates/svg/library/index.json': INDEX,
  'dist/templates/svg/library/bundles/animals.json': BUNDLE,
  'dist/fonts/manifest.json': FONTS,
  'dist/fonts/inter/inter-400.woff2': FACE,
  'dist/templates/img/a.webp': PICTURE,
}

test('a build whose copies match their pins passes', (t) => {
  const root = folder(t, builtFiles)
  const result = packedCopyErrors({ dist: join(root, 'dist'), report: {}, pins })
  assert.deepEqual(result.errors, [])
  assert.equal(result.checked, 5)
})

test('a built copy of a pinned file that differs from its pin fails the build check', (t) => {
  // same size, other bytes: caught by the hash of a JSON file
  const stale = INDEX.replace('3', '4')
  const root = folder(t, {
    ...builtFiles,
    'dist/templates/svg/library/index.json': stale,
    'dist/templates/svg/library/bundles/animals.json': '{"bundle":"old"}',
  })
  const { errors } = packedCopyErrors({ dist: join(root, 'dist'), report: {}, pins })
  assert.equal(errors.length, 1)
  assert.match(errors[0], /templates\/svg\/library\/index\.json/)
  assert.match(errors[0], /templates\/svg\/library\/bundles\/animals\.json/)
  assert.match(errors[0], /differ from their pin in packs\.json/)
  assert.match(errors[0], /node tools\/packs\/packs\.mjs fetch --replace/)
  assert.match(errors[0], /rebuild/)
})

test('a pinned file missing from the build fails the build check', (t) => {
  const files = { ...builtFiles }
  delete files['dist/fonts/inter/inter-400.woff2']
  delete files['dist/templates/svg/library/bundles/animals.json']
  const root = folder(t, files)
  const { errors } = packedCopyErrors({ dist: join(root, 'dist'), report: {}, pins })
  assert.equal(errors.length, 1)
  assert.match(errors[0], /missing/)
  assert.match(errors[0], /fonts\/inter\/inter-400\.woff2/)
  assert.match(errors[0], /templates\/svg\/library\/bundles\/animals\.json/)
  assert.match(errors[0], /node tools\/packs\/packs\.mjs fetch --replace/)
})

test('a large file is compared by size only, a size change still fails', (t) => {
  const root = folder(t, { ...builtFiles, 'dist/templates/img/a.webp': 'webp BYTES' })
  assert.deepEqual(
    packedCopyErrors({ dist: join(root, 'dist'), report: {}, pins }).errors,
    [],
    'a picture of the same size is not hashed',
  )
  const grown = folder(t, { ...builtFiles, 'dist/templates/img/a.webp': 'webp bytes, more' })
  assert.match(
    packedCopyErrors({ dist: join(grown, 'dist'), report: {}, pins }).errors.join('\n'),
    /templates\/img\/a\.webp/,
  )
})

test('an optional packed folder the build left out is not checked', (t) => {
  const withMotion = { ...pins, 'packages/templates/assets/motion/film.webp': pin('poster') }
  const root = folder(t, builtFiles)
  assert.deepEqual(
    packedCopyErrors({ dist: join(root, 'dist'), report: {}, pins: withMotion }).errors,
    [],
  )
  // a required folder left out fails: the SVG asset library, the fonts and the maps' data
  const files = { ...builtFiles }
  delete files['dist/templates/svg/library/index.json']
  delete files['dist/templates/svg/library/bundles/animals.json']
  delete files['dist/fonts/manifest.json']
  delete files['dist/fonts/inter/inter-400.woff2']
  const noFonts = folder(t, files)
  const errors = packedCopyErrors({
    dist: join(noFonts, 'dist'),
    report: {},
    pins: { ...withMotion, 'packages/geo/files/countries.json': pin('{"countries":[]}') },
  }).errors.join('\n')
  assert.match(errors, /fonts\/manifest\.json/)
  assert.match(errors, /templates\/svg\/library\/index\.json/)
  assert.match(errors, /templates\/geo\/countries\.json/)
  assert.doesNotMatch(errors, /motion/)
})

test('a deploy refuses a build without any one optional pack', (t) => {
  // where a deploy's build, with font sites, puts each optional group's files; Colorize has no
  // pack (tools/packs/optional.mjs)
  const built = {
    denoise: ['packages/cutout/denoise/nafnet.onnx', 'dist/cutout/0a1b/downloads.json'],
    larger: ['packages/cutout/larger/big.onnx', 'dist/cutout/0a1b/downloads.json'],
    tts: ['packages/tts/files/model.onnx', 'dist/tts/0a1b/files.json'],
    stt: ['packages/stt/files/base/encoder.onnx.gz', 'dist/cutout/0a1b/downloads.json'],
    translate: ['packages/translate/files/fr-en/lex.bin.gz', 'dist/cutout/0a1b/downloads.json'],
    motion: ['packages/templates/assets/motion/film.webp', 'dist/templates/motion/film.webp'],
    'music-scores': [
      'packages/music-library/library/scores/air.mxl',
      'dist/templates/music/scores/air.mxl',
    ],
    dict: ['packages/fonts/dict/en-us-10-2.bdic', 'dist-font/dict/en-us-10-2.bdic'],
  }
  assert.deepEqual(
    OPTIONAL_GROUPS.filter((group) => !built[group]),
    ['colorize'],
  )
  const all = Object.fromEntries(Object.values(built).map(([source]) => [source, pin('bytes')]))
  const check = (files, deploy) =>
    packedCopyErrors({
      dist: join(folder(t, files), 'dist'),
      report: { fontSites: ['https://font0.example/'] },
      pins: all,
      deploy,
    }).errors
  const whole = Object.fromEntries(Object.values(built).map(([, copy]) => [copy, 'bytes']))
  whole[built.denoise[1]] =
    '{"nafnet.onnx":[],"larger/big.onnx":[],"stt/base/encoder.onnx":[],"translate/fr-en/lex.bin":[]}'
  assert.deepEqual(check(whole, true), [])
  // a build without one of these packs still writes the list, without its models
  for (const group of ['denoise', 'larger', 'stt', 'translate'])
    assert.match(
      check({ ...whole, [built[group][1]]: '{}' }, true).join('\n'),
      new RegExp(`--group ${group}\\b`),
    )
  for (const [group, [, copy]] of Object.entries(built)) {
    const files = { ...whole }
    delete files[copy]
    assert.match(check(files, true).join('\n'), new RegExp(`--group ${group}\\b`), group)
    assert.deepEqual(check(files, false), [], group)
  }
})

test('the desktop release runs the deploy check on its own build and stops at a missing pack', (t) => {
  // the app's build names every site, so their files are beside dist (docs/spec/desktop.md)
  const files = {
    'packs.json': JSON.stringify({
      files: {
        'packages/tts/files/model.onnx': pin('bytes'),
        'packages/templates/assets/motion/film.webp': pin('poster'),
      },
    }),
    'dist/gladoffice-build.json': '{"templateSite":"https://tmpl0.example/"}',
    'dist/tts/0a1b/files.json': '{}',
    'dist-tmpl/motion/film.webp': 'poster',
  }
  const script = fileURLToPath(new URL('../check-web-build/packs.mjs', import.meta.url))
  const run = (built) =>
    spawnSync(process.execPath, [script, join(folder(t, built), 'dist')], { encoding: 'utf8' })
  const whole = run(files)
  assert.equal(whole.status, 0, whole.stderr)
  assert.match(whole.stdout, /1 built copies of packed files match packs\.json/)
  const { 'dist-tmpl/motion/film.webp': _motion, ...withoutMotion } = files
  const { 'dist/tts/0a1b/files.json': _speech, ...withoutSpeech } = files
  for (const [built, group] of [
    [withoutMotion, 'motion'],
    [withoutSpeech, 'tts'],
  ]) {
    const refused = run(built)
    assert.equal(refused.status, 1)
    assert.match(refused.stderr, new RegExp(`--group ${group}\\b`))
  }
})

test('a sparse build skips the pinned pictures', (t) => {
  const files = { ...builtFiles }
  delete files['dist/templates/img/a.webp']
  const root = folder(t, files)
  const dist = join(root, 'dist')
  assert.deepEqual(packedCopyErrors({ dist, report: { sparse: true }, pins }).errors, [])
  assert.match(packedCopyErrors({ dist, report: {}, pins }).errors.join('\n'), /a\.webp/)
})

test('pinned files are found on the font and picture sites', (t) => {
  const root = folder(t, {
    'dist-tmpl/svg/library/index.json': INDEX,
    'dist-tmpl/svg/library/bundles/animals.json': BUNDLE,
    'dist-font/manifest.json': FONTS,
    'dist-font1/inter/inter-400.woff2': FACE,
    'dist-img/a.webp': PICTURE,
    'dist/index.html': '',
  })
  const report = {
    templateSite: 'https://tmpl.example/',
    fontSites: ['https://font0.example/', 'https://font1.example/'],
    pictureSites: ['https://img0.example/', 'https://img1.example/'],
  }
  const result = packedCopyErrors({ dist: join(root, 'dist'), report, pins })
  assert.deepEqual(result.errors, [])
  assert.equal(result.checked, 5)
})

test('a picture is checked on the site its name gives, not on any site that has it', (t) => {
  const pictures = {
    'packages/templates/assets/img/a.webp': pin(PICTURE),
    'packages/templates/assets/img/img1-b.webp': pin(PICTURE),
    'packages/templates/assets/img/thumb/img1-b.webp': pin(PICTURE),
  }
  const report = { pictureSites: ['https://img0.example/', 'https://img1.example/'] }
  const right = folder(t, {
    'dist-img/a.webp': PICTURE,
    'dist-img1/img1-b.webp': PICTURE,
    'dist-img1/thumb/img1-b.webp': PICTURE,
  })
  assert.deepEqual(
    packedCopyErrors({ dist: join(right, 'dist'), report, pins: pictures }).errors,
    [],
  )
  // the two sites' outputs swapped: the app asks img1 for img1-b.webp, which it lacks
  const swapped = folder(t, {
    'dist-img1/a.webp': PICTURE,
    'dist-img/img1-b.webp': PICTURE,
    'dist-img/thumb/img1-b.webp': PICTURE,
  })
  const [error] = packedCopyErrors({ dist: join(swapped, 'dist'), report, pins: pictures }).errors
  assert.match(error, /3 pinned file\(s\) of packs\.json are missing/)
  assert.match(error, /dist-img\/a\.webp, dist-img1\/img1-b\.webp, dist-img1\/thumb\/img1-b\.webp/)
})

test('an offline thumbnail is checked on its own site, once the build lists it', (t) => {
  const pictures = { 'packages/templates/assets/img/offline-thumb/img1-b.webp': pin(PICTURE) }
  const dist = join(folder(t, { 'dist-img3/thumb/img1-b.webp': PICTURE }), 'dist')
  const check = (root, sites) =>
    packedCopyErrors({
      dist: root,
      report: { pictureSites: Array.from({ length: sites }, (_, n) => `https://img${n}.example/`) },
      pins: pictures,
    })
  assert.deepEqual(check(dist, 4), { errors: [], checked: 1, hashed: 0 })
  assert.deepEqual(check(dist, 3), { errors: [], checked: 0, hashed: 0 })
  const empty = join(folder(t, { 'dist/index.html': '' }), 'dist')
  assert.match(check(empty, 4).errors[0], /dist-img3\/thumb\/img1-b\.webp/)
})

test('the fetch command quotes a packs folder with a space', (t) => {
  const before = process.env.GLADOFFICE_ASSET_PACKS
  t.after(() => {
    if (before === undefined) delete process.env.GLADOFFICE_ASSET_PACKS
    else process.env.GLADOFFICE_ASSET_PACKS = before
  })
  process.env.GLADOFFICE_ASSET_PACKS = '/Volumes/Build Assets/packs'
  const root = folder(t, {})
  const [error] = packedCopyErrors({ dist: join(root, 'dist'), report: {}, pins }).errors
  assert.match(error, /--from "\/Volumes\/Build Assets\/packs" --group/)
})

test('the classical MusicXML scores are checked in the music library they were built into', (t) => {
  const SCORE = 'mxl bytes'
  const scores = {
    ...pins,
    'packages/music-library/library/scores/classical-bach-air.mxl': pin(SCORE),
  }
  const root = folder(t, {
    ...builtFiles,
    'dist/templates/music/scores/classical-bach-air.mxl': SCORE,
    'dist-music/scores/classical-bach-air.mxl': 'mxl bytez',
  })
  const dist = join(root, 'dist')
  const beside = packedCopyErrors({ dist, report: {}, pins: scores })
  assert.deepEqual(beside.errors, [])
  assert.equal(beside.checked, 6)
  // on the library's own origin (GLADOFFICE_MUSIC_URL): dist-music/scores/
  const own = packedCopyErrors({
    dist,
    report: { musicSite: 'https://music.example/' },
    pins: scores,
  })
  assert.match(own.errors.join('\n'), /dist-music\/scores\/classical-bach-air\.mxl/)
})

test('the spelling dictionaries are checked on the first font site', (t) => {
  const DICT = 'bdic bytes'
  const dictionaries = { 'packages/fonts/dict/en-us-10-2.bdic': pin(DICT) }
  const report = { fontSites: ['https://font0.example/'] }
  const good = folder(t, {
    'dist-font/manifest.json': FONTS,
    'dist-font/dict/en-us-10-2.bdic': DICT,
  })
  assert.deepEqual(
    packedCopyErrors({ dist: join(good, 'dist'), report, pins: dictionaries }).errors,
    [],
  )
  const stale = folder(t, {
    'dist-font/manifest.json': FONTS,
    'dist-font/dict/en-us-10-2.bdic': 'bdic bytez',
  })
  assert.match(
    packedCopyErrors({ dist: join(stale, 'dist'), report, pins: dictionaries }).errors.join('\n'),
    /dist-font\/dict\/en-us-10-2\.bdic/,
  )
  // optional until its pack is published: a build without the folder only warned
  const none = folder(t, { 'dist-font/manifest.json': FONTS })
  assert.deepEqual(
    packedCopyErrors({ dist: join(none, 'dist'), report, pins: dictionaries }).errors,
    [],
  )
})

test('a bundled file that loads a missing file by address fails the build check', (t) => {
  const built = {
    'assets/trace-worker-1.js': 'fetch(new URL("../generated/trace.wasm", import.meta.url))',
    'assets/sheets-2.js':
      'new URL("engine-3.wasm",import.meta.url);new URL(`./font-4.woff2`, import.meta.url)',
    'assets/engine-3.wasm': 'wasm',
    'assets/font-4.woff2': 'font',
    // absolute and outside addresses are not files of the build
    'assets/remote-5.js':
      'new URL("https://example.org/a.wasm", import.meta.url);new URL("/x.js", import.meta.url)',
    // a library copied as it is, outside assets/, keeps its own optional files
    'ort/ort.mjs': 'new URL("ort-wasm-simd-threaded.asyncify.wasm", import.meta.url)',
  }
  const root = folder(
    t,
    Object.fromEntries(Object.entries(built).map(([path, text]) => [`dist/${path}`, text])),
  )
  const dist = join(root, 'dist')
  const files = Object.keys(built).map((path) => ({ path, size: 1 }))
  const errors = unbundledUrlErrors(dist, files)
  assert.equal(errors.length, 1)
  assert.match(errors[0], /assets\/trace-worker-1\.js loads \.\.\/generated\/trace\.wasm/)
  assert.match(errors[0], /bun run build:wasm/)
  assert.deepEqual(unbundledUrlErrors(dist, files.slice(1)), [])
})
