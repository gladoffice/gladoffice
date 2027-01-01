// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { test } from 'node:test'
import {
  allowedLicence,
  generateBundleNotices,
  generateWebNotices,
  graphModules,
  requireActiveRustc,
  npmPackages,
  rustPackages,
} from '../../gen-web-notices.mjs'

const repo = resolve(dirname(fileURLToPath(import.meta.url)), '../../..')
/** an MIT licence text for the fixture packages */
const mit = readFileSync(join(repo, 'packages/templates/LICENSE'), 'utf8')
function fixture(t) {
  const root = mkdtempSync(join(tmpdir(), 'gladoffice-web-notices-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  mkdirSync(join(root, 'dist'))
  return root
}
function put(root, path, value) {
  mkdirSync(dirname(join(root, path)), { recursive: true })
  writeFileSync(join(root, path), value)
}
function pkg(root, name, version = '1.0.0', license = mit) {
  const directory = `node_modules/${name}`
  put(root, `${directory}/package.json`, JSON.stringify({ name, version, license: 'MIT' }))
  if (license) put(root, `${directory}/LICENSE`, license)
  return `${directory}/index.js`
}

test("GladOffice's own licence files name the owner and the contributors", () => {
  // owner decisions, 2026-11-17 (one line for every copyright line about GladOffice itself)
  // and 2026-11-28 (the code is Apache-2.0, NOTICE.md names the owner; templates stay MIT)
  const apache = /^Copyright 2026 Tom Chen and GladOffice contributors\.?$/m
  for (const file of ['NOTICE.md', 'apps/pdf/LICENSE', 'packages/stylepick/LICENSE'])
    assert.match(readFileSync(join(repo, file), 'utf8'), apache, file)
  assert.match(
    readFileSync(join(repo, 'packages/templates/LICENSE'), 'utf8'),
    /^Copyright \(c\) 2026 Tom Chen & GladOffice contributors$/m,
  )
  assert.match(
    readFileSync(join(repo, 'packages/stylepick/NOTICE'), 'utf8'),
    /^Copyright 2026 Tom Chen and GladOffice contributors\. Apache-2\.0/m,
  )
  // Apache-2.0 §4(d): GenOffice's NOTICE, word for word
  assert.ok(
    readFileSync(join(repo, 'NOTICE.md'), 'utf8').includes(
      'GenOffice\nCopyright 2026 Mainfunc, Inc.\n\nThis product includes software developed at Mainfunc, Inc.\n',
    ),
  )
})

test('a vendored README, which the served notices quote, never names the upstream project', () => {
  // the name stands on the Licences page, in NOTICE.md and README.md only, and an update of
  // the engines brings the upstream wording back
  const readme = 'packages/docx-engine/src/vendor/emf-converter/README.md'
  assert.doesNotMatch(readFileSync(join(repo, readme), 'utf8'), /genoffice|genspark/i)
})

test('requires a populated successful graph', () => {
  assert.throws(() => graphModules({}), /modules object/)
  assert.throws(() => graphModules({ modules: {} }), /nonempty/)
  assert.throws(() => graphModules({ modules: { empty: [] } }), /empty/)
  assert.deepEqual(graphModules({ modules: { b: ['z', 'a'], a: ['a'] } }), ['a', 'z'])
})

test('uses exact parent and worker graph packages, excluding unbundled desktop/build dependencies', (t) => {
  const root = fixture(t)
  const first = pkg(root, 'one')
  const second = pkg(root, '@scope/two', '2.0.0')
  pkg(root, 'electron')
  pkg(root, 'vite')
  const result = generateWebNotices({
    root,
    graph: { modules: { home: [first], worker: [second, first] } },
  })
  const text = readFileSync(result.output, 'utf8')
  assert.equal(result.npmPackages, 2)
  assert.match(text, /npm: one@1.0.0/)
  assert.match(text, /npm: @scope\/two@2.0.0/)
  assert.ok(text.includes(mit))
  assert.doesNotMatch(text, /npm: (?:electron|vite)@/)
  assert.equal(
    generateWebNotices({ root, graph: { modules: { worker: [second], home: [first] } } })
      .components,
    2,
  )
  assert.equal(readFileSync(result.output, 'utf8'), text)
})

test('retains distinct versions in nested node_modules', (t) => {
  const root = fixture(t)
  const first = pkg(root, 'one')
  put(
    root,
    'node_modules/parent/node_modules/one/package.json',
    JSON.stringify({ name: 'one', version: '2.0.0' }),
  )
  put(root, 'node_modules/parent/node_modules/one/LICENSE', mit)
  assert.equal(
    npmPackages(root, [first, 'node_modules/parent/node_modules/one/deep/index.js?commonjs-proxy'])
      .length,
    2,
  )
})

test('missing full text fails without overwriting an existing artifact', (t) => {
  const root = fixture(t)
  const first = pkg(root, 'missing', '1.0.0', '')
  put(root, 'dist/licenses/THIRD-PARTY-NOTICES.txt', 'previous complete notices')
  assert.throws(
    () => generateWebNotices({ root, graph: { modules: { entry: [first] } } }),
    /Missing full license text for npm: missing/,
  )
  assert.equal(
    readFileSync(join(root, 'dist/licenses/THIRD-PARTY-NOTICES.txt'), 'utf8'),
    'previous complete notices',
  )
})

test("the spelling dictionaries' licences are listed with their sources", (t) => {
  const root = fixture(t)
  const first = pkg(root, 'plain')
  put(root, 'packages/fonts/dict/en-us-10-2.bdic', 'bdic')
  put(root, 'packages/fonts/dict/source/COPYING', mit)
  put(root, 'packages/fonts/dict/source/README_en_US.txt', 'SCOWL, Kevin Atkinson\n')
  put(root, 'packages/fonts/dict/source/af_ZA/README_af_ZA.txt', 'Afrikaans, LGPL\n')
  put(root, 'packages/fonts/dict/source/fo_FO/LICENSE_en_US.txt', mit)
  // "Словарь" in KOI8-R, the encoding its affix file names
  put(root, 'packages/fonts/dict/source/ru_RU.aff', 'SET KOI8-R\n')
  put(
    root,
    'packages/fonts/dict/source/README_ru_RU.txt',
    Buffer.from([0xf3, 0xcc, 0xcf, 0xd7, 0xc1, 0xd2, 0xd8, 0x0a]),
  )
  const graph = { modules: { entry: [first] } }
  const without = readFileSync(generateWebNotices({ root, graph }).output, 'utf8')
  assert.doesNotMatch(without, /hunspell_dictionaries/)
  const text = readFileSync(generateWebNotices({ root, graph, dictionaries: true }).output, 'utf8')
  assert.match(text, /Spelling dictionaries: Chromium's hunspell_dictionaries/)
  assert.match(text, /--- README_en_US\.txt ---\nSCOWL, Kevin Atkinson/)
  assert.match(text, /--- af_ZA\/README_af_ZA\.txt ---\nAfrikaans, LGPL/)
  assert.match(text, /dict\/source\//)
  assert.match(text, /--- fo_FO\/LICENSE_en_US\.txt ---/)
  assert.match(text, /--- README_ru_RU\.txt ---\nСловарь/)
})

test('preserves all nested licenses, NOTICE and copyright texts byte for byte', (t) => {
  const root = fixture(t)
  const first = pkg(root, 'nested')
  put(root, 'node_modules/nested/NOTICE', 'Copyright original owner\r\nDo not rewrite.\r\n')
  put(
    root,
    'node_modules/nested/dist/LICENSE.extra',
    mit.replace('GladOffice contributors', 'Another original owner'),
  )
  const result = generateWebNotices({ root, graph: { modules: { entry: [first] } } })
  const text = readFileSync(result.output, 'utf8')
  assert.ok(text.includes('Copyright original owner\r\nDo not rewrite.\r\n'))
  assert.match(text, /Another original owner/)
})

test('copied PDF.js resources have their own complete licenses', (t) => {
  const root = fixture(t)
  // the reviewed release: its supplement names the core-js its legacy build carries
  pkg(root, 'pdfjs-dist', '6.5.438')
  put(root, 'dist/pdfjs/1.0.0/wasm/codec.wasm', 'fixture')
  const graph = { modules: { home: ['apps/web/main.ts'] } }
  assert.throws(() => generateWebNotices({ root, graph }), /no accompanying license/)
  put(root, 'dist/pdfjs/1.0.0/wasm/LICENSE_CODEC', mit)
  const result = generateWebNotices({ root, graph })
  assert.match(readFileSync(result.output, 'utf8'), /PDF.js assets: pdfjs\/1.0.0\/wasm/)
})

test('unreviewed font bytes fail closed; reviewed bytes use original font license', (t) => {
  const root = fixture(t)
  put(root, 'dist/assets/unknown.woff2', 'invalid font')
  const graph = { modules: { home: ['apps/web/main.ts'] } }
  assert.throws(() => generateWebNotices({ root, graph }), /Unreviewed bundled font/)
  copyFileSync(
    join(repo, 'apps/docs/src/renderer/fonts/GladOfficePUABlank.woff2'),
    join(root, 'dist/assets/unknown.woff2'),
  )
  copyFileSync(join(repo, 'LICENSE'), join(root, 'LICENSE'))
  const result = generateWebNotices({ root, graph })
  const text = readFileSync(result.output, 'utf8')
  assert.match(text, /Font: GladOfficePUABlank.woff2\nLicense: Apache-2.0/)
  assert.match(text, /Generated by the upstream suite/)
})

test('locally sliced font notices include the pinned source and modification', (t) => {
  const root = fixture(t)
  const hosted = 'packages/fonts/hosted'
  const manifest = JSON.parse(readFileSync(join(repo, hosted, 'manifest.json'), 'utf8'))
  const family = manifest.families['Xiaolai SC']
  assert.ok(family)
  put(root, `${hosted}/manifest.json`, JSON.stringify({ families: { 'Xiaolai SC': family } }))
  for (const name of ['faces.json', 'OFL.txt'])
    put(
      root,
      `${hosted}/${family.slug}/${name}`,
      readFileSync(join(repo, hosted, family.slug, name)),
    )
  const { faces } = JSON.parse(readFileSync(join(repo, hosted, family.slug, 'faces.json'), 'utf8'))
  put(
    root,
    'dist/assets/xiaolai.woff2',
    readFileSync(join(repo, hosted, family.slug, faces[0].file)),
  )
  const result = generateWebNotices({ root, graph: { modules: { home: ['apps/web/main.ts'] } } })
  const text = readFileSync(result.output, 'utf8')
  assert.match(text, /Font: Xiaolai SC/)
  assert.match(text, /https:\/\/github.com\/lxgw\/kose-font/)
  assert.match(text, /v3\.126/)
  assert.ok(text.includes(family.source.files[0].sha256))
  assert.match(text, /Unicode-range slicing to WOFF2/)
  assert.match(text, /Copyright 2020-2024 LXGW/)
  assert.doesNotMatch(text, /Unmodified Google Fonts/)
})

test('fonts served from the font site are listed in the notices', (t) => {
  const root = fixture(t)
  const hosted = 'packages/fonts/hosted'
  const manifest = JSON.parse(readFileSync(join(repo, hosted, 'manifest.json'), 'utf8'))
  const family = manifest.families['Inter']
  put(root, `${hosted}/manifest.json`, JSON.stringify({ families: { Inter: family } }))
  for (const name of ['faces.json', family.licenseFile])
    put(
      root,
      `${hosted}/${family.slug}/${name}`,
      readFileSync(join(repo, hosted, family.slug, name)),
    )
  const { faces } = JSON.parse(readFileSync(join(repo, hosted, family.slug, 'faces.json'), 'utf8'))
  // the main site holds no font: the font site (dist-font) serves them
  put(
    root,
    `dist-font/${family.slug}/${faces[0].file}`,
    readFileSync(join(repo, hosted, family.slug, faces[0].file)),
  )
  const graph = { modules: { home: ['apps/web/main.ts'] } }
  const without = readFileSync(generateWebNotices({ root, graph }).output, 'utf8')
  assert.doesNotMatch(without, /Font: Inter/)
  const result = generateWebNotices({ root, graph, fonts: join(root, 'dist-font') })
  const text = readFileSync(result.output, 'utf8')
  assert.match(text, /Font: Inter \(design fonts\)/)
  assert.match(text, /Unmodified Google Fonts files/)
})

test('Simplified Chinese font notices include every pinned source and modification', (t) => {
  const root = fixture(t)
  const hosted = 'packages/fonts/hosted'
  const manifest = JSON.parse(readFileSync(join(repo, hosted, 'manifest.json'), 'utf8'))
  const families = Object.fromEntries(
    [
      'GladOffice WenKai GB',
      'GladOffice Joy Sans',
      'Zhuque Fangsong',
      'Resource Han Rounded CN',
      // on font1, with its component fonts' licences in its license file
      'Fusion Pixel 12px',
    ].map((name) => {
      const family = manifest.families[name]
      assert.ok(family, name)
      for (const file of ['faces.json', family.licenseFile])
        put(
          root,
          `${hosted}/${family.slug}/${file}`,
          readFileSync(join(repo, hosted, family.slug, file)),
        )
      const { faces } = JSON.parse(
        readFileSync(join(repo, hosted, family.slug, 'faces.json'), 'utf8'),
      )
      put(
        root,
        `dist-font/${family.slug}/${faces[0].file}`,
        readFileSync(join(repo, hosted, family.slug, faces[0].file)),
      )
      return [name, family]
    }),
  )
  put(root, `${hosted}/manifest.json`, JSON.stringify({ families }))
  const result = generateWebNotices({
    root,
    graph: { modules: { home: ['apps/web/main.ts'] } },
    fonts: join(root, 'dist-font'),
  })
  const text = readFileSync(result.output, 'utf8')
  for (const [name, family] of Object.entries(families)) {
    assert.ok(text.includes(`Font: ${name}`))
    assert.ok(text.includes(family.source.url))
    assert.ok(text.includes(family.source.version))
    assert.ok(text.includes(family.source.modification))
    for (const file of family.source.files) {
      assert.ok(text.includes(file.file))
      assert.ok(text.includes(file.sha256))
    }
    assert.ok(
      text.includes(readFileSync(join(repo, hosted, family.slug, family.licenseFile), 'utf8')),
    )
  }
})

test('Cargo inventory follows resolved non-dev dependency edges', () => {
  const packageFor = (id) => ({ id, name: id, version: '1' })
  const edge = (pkg, kind) => ({ pkg, dep_kinds: [{ kind }] })
  const metadata = {
    packages: ['root', 'runtime', 'codegen', 'dev', 'unused'].map(packageFor),
    resolve: {
      root: 'root',
      nodes: [
        { id: 'root', deps: [edge('runtime', null), edge('codegen', 'build'), edge('dev', 'dev')] },
        { id: 'runtime', deps: [] },
        { id: 'codegen', deps: [] },
        { id: 'dev', deps: [] },
      ],
    },
  }
  assert.deepEqual(
    rustPackages(metadata).map(({ name }) => name),
    ['codegen', 'root', 'runtime'],
  )
})

test('resolves NUL-prefixed Rollup proxy IDs to the actual installed package', (t) => {
  const root = fixture(t)
  pkg(root, 'proxied')
  const id =
    '../synthetic-relative-prefix/\0' +
    join(root, 'node_modules/proxied/index.js') +
    '?commonjs-proxy'
  assert.equal(npmPackages(root, [id])[0].pkg.name, 'proxied')
})

test('includes pinned native runtime notices and rejects unaudited package upgrades', (t) => {
  const root = fixture(t)
  const module = pkg(root, 'harfbuzzjs', '1.6.4')
  const graph = { modules: { worker: [module] } }
  const result = generateWebNotices({ root, graph })
  const text = readFileSync(result.output, 'utf8')
  assert.match(text, /Old MIT/)
  assert.match(text, /Emscripten authors/)
  assert.match(text, /musl/)
  assert.match(text, /Unicode Character Database 17.0.0/)
  pkg(root, 'harfbuzzjs', '2.0.0')
  assert.throws(() => generateWebNotices({ root, graph }), /Unreviewed supplemental licenses/)
})

test('the PDFium wasm package brings in the licenses of the libraries it links', (t) => {
  const root = fixture(t)
  const module = pkg(root, '@embedpdf/pdfium', '2.15.1')
  const graph = { modules: { main: [module] } }
  const text = readFileSync(generateWebNotices({ root, graph }).output, 'utf8')
  assert.match(text, /The FreeType Project LICENSE/)
  assert.match(text, /Portions of this software are copyright © 2025 The FreeType Project/)
  assert.match(text, /PNG Reference Library Authors/)
  assert.match(text, /Jean-loup Gailly and Mark Adler/)
  assert.match(text, /Universite catholique de Louvain/)
  assert.match(text, /libjpeg-turbo Licenses/)
  assert.match(text, /Independent JPEG Group/)
  assert.match(text, /Marti Maria Saguer/)
  assert.match(text, /Anti-Grain Geometry - Version 2\.3/)
  assert.match(text, /Copyright \(C\) 2002-2005 Maxim Shemanarev/)
  assert.match(text, /Copyright \(c\) 2021 The fast_float authors/)
  assert.match(text, /pdfium-abseil-LICENSE\.txt/)
  assert.match(text, /https:\/\/www\.apache\.org\/licenses\//)
  assert.doesNotMatch(text, /pdfium-(?:bigint|dragonbox)-/)
  pkg(root, '@embedpdf/pdfium', '2.16.0')
  assert.throws(() => generateWebNotices({ root, graph }), /Unreviewed supplemental licenses/)
})

test("PDF.js's qcms WebAssembly brings in the Rust crates compiled into it", (t) => {
  const root = fixture(t)
  const module = pkg(root, 'pdfjs-dist', '6.5.438')
  const graph = { modules: { main: [module] } }
  const text = readFileSync(generateWebNotices({ root, graph }).output, 'utf8')
  assert.match(text, /pdf\.js\.qcms at 2ae4ee72334782928210ba4050e3e77d9b2d35be/)
  for (const crate of ['qcms@0.3.0 (MIT)', 'wasm-bindgen@0.2.126 (MIT OR Apache-2.0)'])
    assert.ok(text.includes(`\n${crate}\n`), crate)
  assert.match(text, /Copyright \(C\) 1998-2007 Marti Maria/)
  assert.match(text, /Rust standard library: rustc 1\.97\.1 \(8bab26f4f /)
  // qcms-crates.mjs must run again for any other binary (tools/web-notices/README.md)
  const wasm = readFileSync(join(repo, 'node_modules/pdfjs-dist/wasm/qcms_bg.wasm'))
  const sha = createHash('sha256').update(wasm).digest('hex')
  const { packages } = JSON.parse(
    readFileSync(join(repo, 'tools/web-notices/provenance.json'), 'utf8'),
  )
  assert.ok(
    packages['pdfjs-dist@6.5.438'].some(({ source }) => source.includes(sha)),
    `qcms_bg.wasm ${sha} is not the reviewed one; run tools/web-notices/qcms-crates.mjs`,
  )
  pkg(root, 'pdfjs-dist', '6.5.439')
  assert.throws(() => generateWebNotices({ root, graph }), /Unreviewed supplemental licenses/)
})

test('a nested component license does not hide a missing parent package license', (t) => {
  const root = fixture(t)
  const module = pkg(root, 'missing-parent', '1.0.0', '')
  put(root, 'node_modules/missing-parent/vendor/other/LICENSE', mit)
  assert.throws(
    () => generateWebNotices({ root, graph: { modules: { home: [module] } } }),
    /Missing full license text for npm: missing-parent/,
  )
})

test('music MP3 notices include the pinned encoder and exclude the MIT wrapper', (t) => {
  const root = fixture(t)
  const result = generateWebNotices({
    root: repo,
    dist: join(root, 'dist'),
    graph: { modules: { audio: ['packages/audio-core/src/encoders/mp3.ts'] } },
  })
  const text = readFileSync(result.output, 'utf8')
  assert.match(text, /Rust\/WASM: rusty_mp3@1\.0\.5\nLicense: Apache-2\.0/)
  const metadata = JSON.parse(
    execFileSync(
      'cargo',
      [
        'metadata',
        '--format-version',
        '1',
        '--locked',
        '--offline',
        '--manifest-path',
        join(repo, 'tools/mp3-wasm/Cargo.toml'),
      ],
      { encoding: 'utf8' },
    ),
  )
  const encoder = metadata.packages.find(({ name }) => name === 'rusty_mp3')
  assert.ok(text.includes(readFileSync(join(dirname(encoder.manifest_path), 'LICENSE'), 'utf8')))
  assert.doesNotMatch(text, /Rust\/WASM: gladoffice-mp3-wasm/)
  assert.equal(result.rustCrates, 1)
})

test('the bundled AAC encoder brings in the complete Fraunhofer licence', (t) => {
  const root = fixture(t)
  const without = generateWebNotices({
    root: repo,
    dist: join(root, 'dist'),
    graph: { modules: { audio: ['packages/audio-core/src/encoders/opus.ts'] } },
  })
  assert.doesNotMatch(readFileSync(without.output, 'utf8'), /fdk-aac-free/)
  // the hashed asset alone, as the web build copies it
  put(root, 'dist/assets/fdk_aac-AbCd1234.wasm', 'wasm')
  const result = generateWebNotices({
    root: repo,
    dist: join(root, 'dist'),
    graph: { modules: { audio: ['packages/audio-core/src/encoders/opus.ts'] } },
  })
  const text = readFileSync(result.output, 'utf8')
  assert.match(text, /\nfdk-aac-free 2\.0\.3 \(Third-Party Modified Version of the Fraunhofer/)
  assert.match(text, /License: FDK-AAC\n/)
  assert.ok(text.includes(readFileSync(join(repo, 'tools/aac-wasm/LICENSE-FDK-AAC.txt'), 'utf8')))
  assert.match(text, /3\. {4}NO PATENT LICENSE/)
})

test('a content-hashed gzipped font is matched and listed', (t) => {
  const root = fixture(t)
  put(root, 'dist/assets/unknown.ttf-AbCd1234.gz', 'invalid font')
  const graph = { modules: { home: ['apps/web/main.ts'] } }
  assert.throws(() => generateWebNotices({ root, graph }), /Unreviewed bundled font/)
  copyFileSync(
    join(repo, 'apps/pdf/assets/fonts/RareHan.ttf.gz'),
    join(root, 'dist/assets/unknown.ttf-AbCd1234.gz'),
  )
  mkdirSync(join(root, 'apps/pdf/assets/fonts'), { recursive: true })
  copyFileSync(
    join(repo, 'apps/pdf/assets/fonts/Hanazono-LICENSE.txt'),
    join(root, 'apps/pdf/assets/fonts/Hanazono-LICENSE.txt'),
  )
  const text = readFileSync(generateWebNotices({ root, graph }).output, 'utf8')
  assert.match(text, /Font: RareHan\.ttf\.gz\nLicense: OFL-1\.1/)
})

test('the copied HarfBuzz subsetter brings in harfbuzzjs and its native notices', (t) => {
  const root = fixture(t)
  pkg(root, 'harfbuzzjs', '1.6.4')
  const graph = { modules: { home: ['apps/web/main.ts'] } }
  assert.doesNotMatch(
    readFileSync(generateWebNotices({ root, graph }).output, 'utf8'),
    /harfbuzzjs/,
  )
  put(root, 'dist/assets/harfbuzz-subset-AbCd1234.wasm', 'fixture')
  const text = readFileSync(generateWebNotices({ root, graph }).output, 'utf8')
  assert.match(text, /npm: harfbuzzjs@1\.6\.4/)
  assert.match(text, /Emscripten authors/)
  assert.match(text, /Unicode Character Database 17.0.0/)
})

test('the names of time zones taken from CLDR bring in the Unicode License V3', (t) => {
  const root = fixture(t)
  const without = { modules: { home: ['apps/web/main.ts'] } }
  assert.doesNotMatch(
    readFileSync(generateWebNotices({ root, graph: without }).output, 'utf8'),
    /CLDR/,
  )
  const graph = {
    modules: {
      home: [
        'packages/viewer-calendar/src/windows-zones.json',
        'packages/tools-core/src/zones/places.json',
      ],
    },
  }
  const text = readFileSync(generateWebNotices({ root, graph }).output, 'utf8')
  assert.match(text, /Unicode CLDR 48: Windows time zone names\nLicense: Unicode-3\.0/)
  assert.match(text, /Unicode CLDR 49\.1: time zones and their cities\nLicense: Unicode-3\.0/)
  assert.ok(
    text.includes(
      readFileSync(join(repo, 'tools/web-notices/licenses/unicode-license-v3.txt'), 'utf8'),
    ),
  )
})

test('three.js brings in the licences of the glTF decoders it ships', (t) => {
  const root = fixture(t)
  const module = pkg(root, 'three', '0.187.0')
  const text = readFileSync(
    generateWebNotices({ root, graph: { modules: { model: [module] } } }).output,
    'utf8',
  )
  assert.match(text, /npm: three@0\.187\.0/)
  assert.match(text, /github\.com\/google\/draco\/blob\/1\.5\.7\/LICENSE/)
  assert.match(text, /github\.com\/BinomialLLC\/basis_universal\/blob\/[0-9a-f]{40}\/LICENSE/)
  assert.match(text, /Copyright \(c\) 2016-2026 Arseny Kapoulkine/)
  assert.match(text, /Apache License\s+Version 2\.0, January 2004/)
})

/** a package with its own package.json fields (dependencies) and an MIT licence */
function pkgWith(root, name, fields) {
  put(
    root,
    `node_modules/${name}/package.json`,
    JSON.stringify({ name, license: 'MIT', ...fields }),
  )
  put(root, `node_modules/${name}/LICENSE`, mit)
}

test("a bundle's source map brings in the packages it carries", (t) => {
  const root = fixture(t)
  pkgWith(root, 'host', { version: '1.0.0' })
  pkgWith(root, 'inner', { version: '2.0.0' })
  put(root, 'node_modules/host/dist/worker.min.js', '/* see worker.min.js.LICENSE.txt */')
  put(
    root,
    'node_modules/host/dist/worker.min.js.map',
    JSON.stringify({
      version: 3,
      sources: ['webpack://host/./src/index.js', 'webpack://host/./node_modules/inner/index.js'],
    }),
  )
  put(root, 'node_modules/host/dist/worker.min.js.LICENSE.txt', '/*! inner. MIT. Inner Author */')
  const graph = { modules: { ocr: ['node_modules/host/dist/worker.min.js?url'] } }
  const text = readFileSync(generateWebNotices({ root, graph }).output, 'utf8')
  assert.match(text, /npm: inner@2\.0\.0 \(inside host@1\.0\.0\)/)
  assert.match(text, /worker\.min\.js\.LICENSE\.txt ---\n\/\*! inner\. MIT\. Inner Author \*\//)
  rmSync(join(root, 'node_modules/inner'), { recursive: true })
  assert.throws(() => generateWebNotices({ root, graph }), /inner, inside host@1\.0\.0/)
})

test('a reviewed list names the packages inside a bundle without a source map', (t) => {
  const root = fixture(t)
  pkgWith(root, 'svgo', { version: '4.1.0' })
  put(root, 'node_modules/svgo/dist/svgo.browser.js', 'export {}')
  for (const name of ['css-tree', 'csso', 'css-what']) pkgWith(root, name, { version: '1.0.0' })
  pkgWith(root, 'css-select', { version: '6.0.0', dependencies: { boolbase: '^1.0.0' } })
  pkgWith(root, 'boolbase', { version: '1.0.0' })
  // svgo keeps its own sax, nested
  put(
    root,
    'node_modules/svgo/node_modules/sax/package.json',
    JSON.stringify({ name: 'sax', version: '1.6.1', license: 'BlueOak-1.0.0' }),
  )
  put(root, 'node_modules/svgo/node_modules/sax/LICENSE.md', mit)
  const graph = { modules: { svg: ['node_modules/svgo/dist/svgo.browser.js'] } }
  const text = readFileSync(generateWebNotices({ root, graph }).output, 'utf8')
  for (const name of ['css-select@6.0.0', 'css-tree@1.0.0', 'css-what@1.0.0', 'csso@1.0.0'])
    assert.match(text, new RegExp(`npm: ${name} \\(inside svgo@4\\.1\\.0\\)`))
  assert.match(text, /npm: sax@1\.6\.1 \(inside svgo@4\.1\.0\)\nLicense: BlueOak-1\.0\.0/)
  assert.match(text, /npm: boolbase@1\.0\.0 \(inside svgo@4\.1\.0\)/)
  pkgWith(root, 'svgo', { version: '4.2.0' })
  assert.throws(
    () => generateWebNotices({ root, graph }),
    /Unreviewed list of the packages inside svgo@4\.2\.0/,
  )
})

test('fontkit and pako bring in the notices of the code they carry', (t) => {
  const root = fixture(t)
  const fontkit = pkg(root, '@pdf-lib/fontkit', '1.1.1', '')
  const pako = pkg(root, 'pako', '1.0.11')
  const text = readFileSync(
    generateWebNotices({ root, graph: { modules: { pdf: [fontkit, pako] } } }).output,
    'utf8',
  )
  assert.match(text, /Copyright 2013 Google Inc\. All Rights Reserved\./)
  assert.match(text, /Copyright Joyent, Inc\. and other Node contributors\./)
  assert.match(text, /Copyright \(c\) 2012 Niklas von Hertzen/)
  assert.match(text, /\(C\) 1995-2013 Jean-loup Gailly and Mark Adler/)
})

test("derived source in the graph brings in its upstream's licence; an unknown one fails", (t) => {
  const root = fixture(t)
  const stirling =
    '// SPDX-License-Identifier: MIT\n// Portions Copyright (c) Stirling PDF contributors. Licensed under the MIT License.\nexport {}\n'
  put(root, 'apps/pdf/src/engine/text/a.ts', stirling)
  put(root, 'packages/platform/src/sha256.ts', stirling)
  put(root, 'packages/templates/src/own.ts', '// SPDX-License-Identifier: MIT\nexport {}\n')
  put(root, 'apps/web/main.ts', '// SPDX-License-Identifier: Apache-2.0\nexport {}\n')
  const modules = [
    'apps/pdf/src/engine/text/a.ts',
    'packages/platform/src/sha256.ts',
    'packages/templates/src/own.ts',
    'apps/web/main.ts',
  ]
  const text = readFileSync(
    generateWebNotices({ root, graph: { modules: { pdf: modules } } }).output,
    'utf8',
  )
  assert.match(text, /Derived source: Stirling PDF/)
  assert.match(text, /apps\/pdf\/src\/engine\/text\/a\.ts\npackages\/platform\/src\/sha256\.ts/)
  assert.match(text, /Copyright \(c\) 2025 Stirling PDF Inc\./)
  assert.doesNotMatch(text, /templates\/src\/own\.ts/)
  put(
    root,
    'apps/x/b.ts',
    '// SPDX-License-Identifier: MIT\n// Copyright (c) Someone Else\nexport {}\n',
  )
  assert.throws(
    () => generateWebNotices({ root, graph: { modules: { pdf: [...modules, 'apps/x/b.ts'] } } }),
    /apps\/x\/b\.ts says MIT/,
  )
})

test('a WASM built by another rustc than the active one fails', () => {
  const built = (commit) =>
    Buffer.from(`\0/rustc/${commit}/library/core/src/panicking.rs\0`, 'latin1')
  const active = 'a'.repeat(40)
  assert.doesNotThrow(() => requireActiveRustc([['x.wasm', built(active)]], active))
  assert.doesNotThrow(() => requireActiveRustc([['plain.wasm', Buffer.from('none')]], active))
  assert.throws(
    () => requireActiveRustc([['trace.wasm', built('b'.repeat(40))]], active),
    /trace\.wasm was built by rustc bbbbbbbbbbbb/,
  )
})

test('a crate licence outside the reviewed set fails', () => {
  for (const ok of [
    'MIT OR Apache-2.0',
    'MIT/Apache-2.0',
    '(MIT OR Apache-2.0) AND Unicode-3.0',
    'Apache-2.0 WITH LLVM-exception OR Apache-2.0 OR MIT',
    'MIT OR Apache-2.0 OR LGPL-2.1-or-later',
    'ISC AND (Apache-2.0 OR ISC) AND Apache-2.0 AND MIT AND BSD-3-Clause AND (Apache-2.0 OR ISC OR MIT-0)',
    'MPL-2.0',
  ])
    assert.equal(allowedLicence(ok), true, ok)
  for (const refused of [
    'GPL-3.0-only',
    'MIT AND GPL-2.0-only',
    'LGPL-2.1-or-later',
    '',
    undefined,
  ])
    assert.equal(allowedLicence(refused), false, String(refused))
})

test('each licence an asset group names must be there', (t) => {
  const root = fixture(t)
  const graph = { modules: { home: [pkg(root, 'x')] } }
  put(root, 'packages/tts/files/model.onnx', 'model')
  for (const file of ['LICENSE-kokoro.txt', 'en/LICENSE-cmudict.txt', 'zh/LICENSE-jieba.txt'])
    put(root, `packages/tts/files/${file}`, mit)
  assert.throws(
    () => generateWebNotices({ root, graph, speech: true }),
    /zh\/LICENSE-pypinyin\.txt/,
  )
  put(root, 'packages/tts/files/zh/LICENSE-pypinyin.txt', mit)
  assert.match(
    readFileSync(generateWebNotices({ root, graph, speech: true }).output, 'utf8'),
    /Model: Kokoro-82M/,
  )
})

test('a font with its own licence file is listed with it', (t) => {
  const root = fixture(t)
  copyFileSync(
    join(repo, 'apps/pdf/assets/fonts/RareHan.ttf.gz'),
    join(root, 'dist/RareHan.ttf-AbCd1234.gz'),
  )
  mkdirSync(join(root, 'apps/pdf/assets/fonts'), { recursive: true })
  copyFileSync(
    join(repo, 'apps/pdf/assets/fonts/Hanazono-LICENSE.txt'),
    join(root, 'apps/pdf/assets/fonts/Hanazono-LICENSE.txt'),
  )
  const graph = { modules: { home: ['apps/web/main.ts'] } }
  const text = readFileSync(generateWebNotices({ root, graph }).output, 'utf8')
  assert.match(text, /--- apps\/pdf\/assets\/fonts\/Hanazono-LICENSE\.txt ---/)
  assert.match(
    text,
    /Copyright 2008, 2009, 2010, 2011, 2012, 2013, 2014, 2016, 2017 GlyphWiki Project\./,
  )
  assert.match(text, /with Reserved Font Name "Hanazono Font", "HanaMinA", "HanaMinB"/)
})

test("the main process bundle's packages are listed with their licences", (t) => {
  const root = fixture(t)
  pkgWith(root, 'electron-updater', { version: '6.8.11' })
  pkgWith(root, 'semver', { version: '7.7.3' })
  const output = join(root, 'out/THIRD-PARTY-JS-NOTICES.txt')
  generateBundleNotices({
    root,
    modules: [
      join(root, 'node_modules/electron-updater/out/main.js'),
      join(root, 'node_modules/semver/index.js'),
      join(root, 'apps/desktop/electron/main.ts'),
    ],
    output,
    title: 'GladOffice desktop main process',
  })
  const text = readFileSync(output, 'utf8')
  assert.match(text, /^GladOffice desktop main process: third-party software notices/)
  assert.match(text, /npm: electron-updater@6\.8\.11\nLicense: MIT/)
  assert.match(text, /npm: semver@7\.7\.3/)
  assert.match(text, /Permission is hereby granted/)
})
