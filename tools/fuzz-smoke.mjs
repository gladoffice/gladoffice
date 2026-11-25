#!/usr/bin/env node
// SPDX-License-Identifier: Apache-2.0
/**
 * Fuzz smoke run of the file openers (docs/spec/quality.md, Malformed files).
 *
 * Mutates the repository's fixture files (byte flips, truncation, corrupt zip entries,
 * forged sizes, zip bombs, deeply nested XML/JSON/Markdown/HTML, broken PDF and MIDI
 * structure) and opens each case with the parser the web app uses for its kind
 * (tools/fuzz-smoke/open.mjs), in its own child process with a time and memory limit.
 *
 *   node tools/fuzz-smoke.mjs [--kinds docx,pdf] [--random 6] [--seed 1] [--jobs 4]
 *                             [--timeout 30] [--rss 2048] [--report out.json] [--keep]
 *
 * A rejection (the opener throws an Error) is the expected answer to a broken file. The
 * findings are: a hang (the time limit), a memory blow-up (the RSS limit, Linux only, or
 * V8's heap limit), a crash of the process, an exception outside the open call, a thrown
 * non-Error. A stack overflow and a case slower than 5 s are reported as warnings. The exit
 * code is 1 when there is a finding.
 */
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { availableParallelism } from 'node:os'
import { basename, dirname, extname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createDeflate, createDeflateRaw, deflateRawSync } from 'node:zlib'
import { strToU8, unzipSync, zipSync } from 'fflate'

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const WORK = join(REPO, 'node_modules', '.cache', 'gladoffice-fuzz-smoke')

const args = parseArgs(process.argv.slice(2))
const JOBS = Math.max(1, Math.min(Number(args.jobs ?? 4), availableParallelism()))
const TIMEOUT_MS = Number(args.timeout ?? 30) * 1000
const RSS_LIMIT = Number(args.rss ?? 2048) * 1024 * 1024
const RANDOM_CASES = Number(args.random ?? 6)
const SEED = Number(args.seed ?? 1)

/** Seeds per kind: small fixtures already in the repository (or made by the harness). */
const SEEDS = {
  docx: ['fixtures/generated/simple.docx', 'fixtures/generated/visual-captable-pct.docx'],
  xlsx: [
    'apps/sheets/fixtures/compatibility-basic.xlsx',
    'apps/sheets/tests/fixtures/custom-chart.xlsx',
  ],
  csv: ['@generated/seed.csv'],
  pptx: [
    'fixtures/generated/chart-deck.pptx',
    'packages/pptx-artboard/tests/fixtures/group-tiff.pptx',
  ],
  pdf: [
    'apps/pdf/tests/fixtures/stirling/cropbox-control.pdf',
    'apps/pdf/tests/fixtures/stirling/rotated-text-sample.pdf',
  ],
  md: ['README.md'],
  html: ['apps/pdf/tests/fixtures/libreoffice-paragraphs.html'],
  glad: ['@generated/seed.glad'],
  music: ['packages/music-library/library/pieces/game-jingles-07.gladmusic'],
  musicxml: [
    'packages/music-core/tests/fixtures/musicxml/events.musicxml',
    'packages/music-core/tests/fixtures/musicxml/openscore/lc6019054.mxl',
  ],
  midi: ['@generated/seed.mid'],
  abc: ['e2e/fixtures/conversion-matrix/matrix.abc'],
  // the viewers (docs/spec/viewers.md)
  archive: [
    '@generated/seed.zip',
    'e2e/fixtures/conversion-matrix/matrix.tar',
    'e2e/fixtures/conversion-matrix/matrix.tgz',
    'e2e/fixtures/conversion-matrix/matrix.txt.gz',
    'packages/viewer-archive/tests/fixtures/lzma2.7z',
  ],
  epub: ['e2e/fixtures/conversion-matrix/matrix.epub'],
  fbz: ['e2e/fixtures/conversion-matrix/viewers/tale.fbz'],
  font: [
    'e2e/fixtures/conversion-matrix/viewers/matrix.otf',
    'apps/pdf/tests/fixtures/fonts/RareHan-Test.ttf',
    'apps/docs/src/renderer/fonts/GladOfficePUABlank.woff2',
  ],
  eml: ['e2e/fixtures/conversion-matrix/viewers/mail.eml'],
  msg: ['e2e/fixtures/conversion-matrix/matrix.msg'],
  ics: ['e2e/fixtures/conversion-matrix/matrix.ics'],
  vcf: ['e2e/fixtures/conversion-matrix/matrix.vcf'],
  ipynb: ['e2e/fixtures/conversion-matrix/matrix.ipynb'],
  // the Image editor's decoders
  psd: ['packages/image-editor/tests/fixtures/layers.psd'],
  tiff: ['packages/image-editor/tests/fixtures/tiny-lzw.tif'],
  heic: ['packages/image-editor/tests/fixtures/tiny.heic'],
  tga: ['@generated/seed.tga'],
  raw: ['packages/image-editor/tests/fixtures/tiny-lzw.tif'],
  // the Beta editors
  model3d: [
    'e2e/fixtures/conversion-matrix/viewers/cube.glb',
    'e2e/fixtures/conversion-matrix/viewers/cube.gltf',
    'e2e/fixtures/conversion-matrix/viewers/cube.obj',
    '@generated/seed.stl',
  ],
  svg: ['e2e/fixtures/conversion-matrix/viewers/drawing.svg'],
  lottie: ['@generated/seed.json', '@generated/seed.lottie'],
  hyperframes: ['fixtures/hyperframes/harbour-title.html', '@generated/seed-hf.zip'],
}
/** The part of each zip format that its parser reads first and most. */
const MAIN_PART = {
  docx: /^word\/document\.xml$/,
  xlsx: /^xl\/worksheets\/sheet1\.xml$/,
  pptx: /^ppt\/slides\/slide1\.xml$/,
  musicxml: /^(?!META-INF\/).*\.(xml|musicxml)$/,
  epub: /\.opf$/,
}

let harness = ''

async function main() {
  const kinds = args.kinds ? String(args.kinds).split(',') : Object.keys(SEEDS)
  for (const kind of kinds) if (!SEEDS[kind]) fail(`unknown kind ${kind}`)

  rmSync(WORK, { recursive: true, force: true })
  mkdirSync(join(WORK, 'cases'), { recursive: true })
  harness = await bundleHarness()
  await makeGeneratedSeeds()

  const cases = []
  for (const kind of kinds) {
    for (const seed of SEEDS[kind]) {
      const path = seed.startsWith('@generated/')
        ? join(WORK, seed.slice('@generated/'.length))
        : join(REPO, seed)
      const bytes = new Uint8Array(readFileSync(path))
      const ext = extname(path)
      const add = (name, data) => {
        const file = join(WORK, 'cases', `${kind}-${basename(path, ext)}-${name}${ext}`)
        writeFileSync(file, data)
        cases.push({ kind, seed: seed.replace('@generated/', ''), name, file })
      }
      add('original', bytes)
      for (const [name, data] of await mutations(kind, bytes, ext)) add(name, data)
    }
  }

  console.log(`fuzz smoke: ${cases.length} cases, ${JOBS} at a time, ${TIMEOUT_MS / 1000} s each`)
  const started = Date.now()
  const results = await runAll(cases)
  const findings = results.filter((r) => FINDING.has(r.outcome))
  const warnings = results.filter(
    (r) => !FINDING.has(r.outcome) && (r.outcome === 'stack' || (r.ms ?? 0) > 5000),
  )

  const table = new Map()
  for (const r of results) {
    const row = table.get(r.kind) ?? {}
    row[r.outcome] = (row[r.outcome] ?? 0) + 1
    table.set(r.kind, row)
  }
  for (const [kind, row] of table) {
    const cells = Object.entries(row).map(([outcome, n]) => `${outcome} ${n}`)
    console.log(`  ${kind.padEnd(9)} ${cells.join(', ')}`)
  }
  for (const r of warnings)
    console.log(`warning  ${label(r)}: ${r.outcome} ${r.ms} ms ${r.detail ?? ''}`)
  for (const r of findings) console.log(`FINDING  ${label(r)}: ${r.outcome} ${r.detail ?? ''}`)
  console.log(
    `${findings.length} findings, ${warnings.length} warnings in ${Math.round((Date.now() - started) / 1000)} s`,
  )
  if (args.report) writeFileSync(String(args.report), JSON.stringify(results, null, 2))
  if (!args.keep) rmSync(join(WORK, 'cases'), { recursive: true, force: true })
  process.exit(findings.length ? 1 : 0)
}

// ---------------------------------------------------------------------------------------

function label(r) {
  return `${r.kind} ${r.seed} ${r.name}`
}

function parseArgs(list) {
  const out = {}
  for (let i = 0; i < list.length; i++) {
    const m = /** @type {RegExpExecArray} */ (/^--([\w-]+)(?:=(.*))?$/.exec(list[i]))
    if (!m) fail(`unexpected argument ${list[i]}`)
    if (m[2] !== undefined) out[m[1]] = m[2]
    else if (list[i + 1] !== undefined && !list[i + 1].startsWith('--')) out[m[1]] = list[++i]
    else out[m[1]] = true
  }
  return out
}

function fail(message) {
  console.error(message)
  process.exit(2)
}

/** The harness and the engines it opens, as one ESM bundle Node starts in a fraction of a second. */
async function bundleHarness() {
  // esbuild is the CLI's own build tool
  const { build } = createRequire(join(REPO, 'packages/cli/package.json'))('esbuild')
  const outdir = join(WORK, 'build')
  await build({
    // the Markdown parse worker too (docs/spec/quality.md, Malformed files), as a
    // worker_threads entry the harness's Worker stand-in starts
    entryPoints: [
      join(REPO, 'tools/fuzz-smoke/open.mjs'),
      join(REPO, 'tools/fuzz-smoke/markup-worker-node.mjs'),
    ],
    bundle: true,
    splitting: true,
    platform: 'node',
    format: 'esm',
    target: 'node22',
    outdir,
    // jsdom reads its own files at run time; the bundle sits under node_modules to find it
    external: ['jsdom'],
    logLevel: 'error',
    banner: {
      js: "import { createRequire as __fuzzRequire } from 'node:module'; const require = __fuzzRequire(import.meta.url);",
    },
  })
  return join(outdir, 'open.js')
}

async function makeGeneratedSeeds() {
  const rows = ['Name,Amount,Date,Note']
  for (let i = 1; i <= 40; i++)
    rows.push(`Item ${i},${i * 3.5},2026-01-${(i % 28) + 1},"say ""hi"", ok"`)
  writeFileSync(join(WORK, 'seed.csv'), `${rows.join('\r\n')}\r\n`)
  // a small zip of a few files for the archive viewer
  writeFileSync(
    join(WORK, 'seed.zip'),
    zipSync({ 'a.txt': strToU8('hello'), 'dir/b.csv': strToU8(rows.join('\n')) }),
  )
  // an uncompressed 4 x 2 TGA (the repository has none)
  const tga = new Uint8Array(18 + 4 * 2 * 3)
  tga.set([0, 0, 2, 0, 0, 0, 0, 0, 0, 0, 0, 0, 4, 0, 2, 0, 24, 0])
  for (let i = 18; i < tga.length; i++) tga[i] = (i * 37) & 255
  writeFileSync(join(WORK, 'seed.tga'), tga)
  // a binary STL of one triangle
  const stl = new Uint8Array(84 + 50)
  new DataView(stl.buffer).setUint32(80, 1, true)
  const tri = new DataView(stl.buffer, 84)
  ;[0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 0].forEach((v, i) => tri.setFloat32(i * 4, v, true))
  writeFileSync(join(WORK, 'seed.stl'), stl)
  // a small Lottie (one shape layer) and the same as a dotLottie
  const lottie = JSON.stringify({
    v: '5.7.4',
    fr: 30,
    ip: 0,
    op: 60,
    w: 200,
    h: 200,
    layers: [
      {
        ty: 4,
        nm: 'Box',
        ip: 0,
        op: 60,
        st: 0,
        ks: {
          o: { a: 0, k: 100 },
          p: {
            a: 1,
            k: [
              { t: 0, s: [50, 50] },
              { t: 60, s: [150, 150] },
            ],
          },
        },
        shapes: [
          { ty: 'rc', s: { a: 0, k: [40, 40] }, p: { a: 0, k: [0, 0] }, r: { a: 0, k: 0 } },
          { ty: 'fl', c: { a: 0, k: [1, 0, 0, 1] }, o: { a: 0, k: 100 } },
        ],
      },
    ],
  })
  writeFileSync(join(WORK, 'seed.json'), lottie)
  writeFileSync(
    join(WORK, 'seed.lottie'),
    zipSync({
      'manifest.json': strToU8('{"animations":[{"id":"a"}]}'),
      'animations/a.json': strToU8(lottie),
    }),
  )
  // the HyperFrames sample as a zip
  writeFileSync(
    join(WORK, 'seed-hf.zip'),
    zipSync({ 'index.html': readFileSync(join(REPO, 'fixtures/hyperframes/harbour-title.html')) }),
  )
  const music = join(REPO, SEEDS.music[0])
  for (const [kind, ...rest] of [
    ['seed-glad', join(WORK, 'seed.glad')],
    ['seed-midi', music, join(WORK, 'seed.mid')],
  ]) {
    const child = spawn(process.execPath, [harness, kind, ...rest], {
      env: { ...process.env, FUZZ_REPO: REPO },
      stdio: 'inherit',
    })
    const [code] = await once(child, 'exit')
    if (code !== 0) fail(`could not make ${kind}`)
  }
}

// --- mutations ------------------------------------------------------------------------

function rng(seed) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

function hash(text) {
  let h = 2166136261
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619)
  return h >>> 0
}

const isZip = (bytes) => bytes[0] === 0x50 && bytes[1] === 0x4b

async function mutations(kind, bytes, ext) {
  const out = []
  const random = rng(SEED ^ hash(`${kind}:${bytes.length}`))
  const pick = (n) => Math.floor(random() * n)
  // generic byte-level damage
  for (let i = 0; i < RANDOM_CASES; i++) {
    const copy = bytes.slice()
    const flips = [1, 4, 16, 64, 256, Math.ceil(bytes.length / 100)][i % 6]
    for (let f = 0; f < flips; f++) copy[pick(copy.length)] ^= 1 << pick(8)
    out.push([`flip${flips}-${i}`, copy])
  }
  for (const fraction of [0.1, 0.5, 0.9])
    out.push([`truncate${fraction * 100}`, bytes.slice(0, Math.floor(bytes.length * fraction))])
  out.push(['empty', new Uint8Array(0)])
  {
    const copy = bytes.slice()
    const at = pick(Math.max(1, copy.length - 4096))
    copy.fill(0, at, at + 4096)
    out.push(['zero-block', copy])
  }
  out.push(['garbage-tail', concat(bytes, randomBytes(random, 64 * 1024))])

  if (kind === 'glad' || kind === 'music') out.push(...jsonMutations(kind, bytes))
  if (isZip(bytes)) out.push(...(await zipMutations(kind, bytes, random)))
  else if (kind === 'pdf') out.push(...(await pdfMutations()))
  else if (kind === 'md') out.push(...markdownMutations())
  else if (kind === 'html') out.push(...htmlMutations())
  else if (kind === 'csv') out.push(...csvMutations())
  else if (kind === 'musicxml' && ext !== '.mxl') out.push(...xmlTextMutations())
  else if (kind === 'midi') out.push(...midiMutations(bytes))
  else if (kind === 'abc') out.push(...abcMutations())
  else if (kind === 'archive') out.push(...(await archiveMutations(ext)))
  else if (kind === 'font') out.push(...fontMutations(bytes))
  else if (kind === 'eml') out.push(...emlMutations())
  else if (kind === 'ics') out.push(...icsMutations())
  else if (kind === 'vcf') out.push(...vcfMutations())
  else if (kind === 'ipynb') out.push(...jsonDeep(kind), ...notebookMutations())
  else if (kind === 'psd') out.push(...psdMutations(bytes))
  else if (kind === 'tiff' || kind === 'raw') out.push(...tiffMutations(bytes))
  else if (kind === 'heic') out.push(...heicMutations(bytes))
  else if (kind === 'tga') out.push(...tgaMutations(bytes))
  else if (kind === 'model3d') out.push(...model3dMutations(bytes, ext))
  else if (kind === 'svg') out.push(...svgMutations())
  else if (kind === 'lottie' && ext === '.json') out.push(...lottieMutations(bytes))
  else if (kind === 'hyperframes' && !isZip(bytes)) out.push(...hyperframesMutations(bytes))
  if (isZip(bytes) && (kind === 'lottie' || kind === 'hyperframes'))
    out.push(...(await archiveZipBombs()))
  if (isZip(bytes) && kind === 'archive') out.push(...(await archiveZipBombs()))
  return out
}

function randomBytes(random, n) {
  const out = new Uint8Array(n)
  for (let i = 0; i < n; i++) out[i] = Math.floor(random() * 256)
  return out
}

function concat(...parts) {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0))
  let at = 0
  for (const p of parts) {
    out.set(p, at)
    at += p.length
  }
  return out
}

const text = (s) => new TextEncoder().encode(s)

/** Entries of a zip's central directory with where their fields live. @typedef {{ central: number, local: number }} ZipEntry */
function centralEntries(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  let eocd = bytes.length - 22
  while (eocd >= 0 && view.getUint32(eocd, true) !== 0x06054b50) eocd--
  const count = view.getUint16(eocd + 10, true)
  let pos = view.getUint32(eocd + 16, true)
  const entries = []
  for (let i = 0; i < count; i++) {
    const nameLen = view.getUint16(pos + 28, true)
    const local = view.getUint32(pos + 42, true)
    const name = new TextDecoder().decode(bytes.subarray(pos + 46, pos + 46 + nameLen))
    const dataStart =
      local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true)
    entries.push({ name, central: pos, local, csize: view.getUint32(pos + 20, true), dataStart })
    pos += 46 + nameLen + view.getUint16(pos + 30, true) + view.getUint16(pos + 32, true)
  }
  return { entries, view, eocd }
}

/** Sets an entry's declared uncompressed size in both headers. */
function declare(bytes, entryName, size) {
  const copy = bytes.slice()
  const { entries, view } = centralEntries(copy)
  const entry = /** @type {ZipEntry} */ (entries.find((e) => e.name === entryName))
  view.setUint32(entry.central + 24, size, true)
  view.setUint32(entry.local + 22, size, true)
  return copy
}

/**
 * About `size` bytes, written as `head`, whole repeats of `unit`, then `tail`, deflated in
 * 1 MB steps (raw deflate for a zip entry, zlib-wrapped for a PDF stream). Returns the
 * deflated bytes and the exact inflated length.
 */
async function deflatedRepeat(head, unit, size, tail, wrapped = false) {
  const deflate = wrapped ? createDeflate({ level: 9 }) : createDeflateRaw({ level: 9 })
  const chunks = []
  deflate.on('data', (c) => chunks.push(c))
  const done = once(deflate, 'end')
  deflate.write(head)
  const block = Buffer.from(unit.repeat(Math.max(1, Math.floor((1 << 20) / unit.length))))
  let written = 0
  const body = size - head.length - tail.length
  while (written + block.length <= body) {
    if (!deflate.write(block)) await once(deflate, 'drain')
    written += block.length
  }
  const rest = Buffer.from(unit.repeat(Math.floor((body - written) / unit.length)))
  deflate.write(rest)
  deflate.end(tail)
  await done
  const length = head.length + written + rest.length + tail.length
  return { bytes: new Uint8Array(Buffer.concat(chunks)), length }
}

/** A stored-method zip whose `name` entry holds raw deflate data (built by hand). */
function zipWithDeflated(files, name, deflated, usize) {
  const parts = []
  const central = []
  let offset = 0
  const entries = [
    ...Object.entries(files).map(([n, d]) => [n, deflateRawSync(d), d.length, crc32(d)]),
    // no CRC for the deflated entry: computing it means inflating it; the openers do not check it
    [name, deflated, usize, 0],
  ]
  for (const [entryName, data, size, crc] of entries) {
    const nameBytes = text(entryName)
    const local = new DataView(new ArrayBuffer(30))
    local.setUint32(0, 0x04034b50, true)
    local.setUint16(4, 20, true)
    local.setUint16(8, 8, true)
    local.setUint32(14, crc, true)
    local.setUint32(18, data.length, true)
    local.setUint32(22, size, true)
    local.setUint16(26, nameBytes.length, true)
    const cd = new DataView(new ArrayBuffer(46))
    cd.setUint32(0, 0x02014b50, true)
    cd.setUint16(4, 20, true)
    cd.setUint16(6, 20, true)
    cd.setUint16(10, 8, true)
    cd.setUint32(16, crc, true)
    cd.setUint32(20, data.length, true)
    cd.setUint32(24, size, true)
    cd.setUint16(28, nameBytes.length, true)
    cd.setUint32(42, offset, true)
    parts.push(new Uint8Array(local.buffer), nameBytes, data)
    central.push(new Uint8Array(cd.buffer), nameBytes)
    offset += 30 + nameBytes.length + data.length
  }
  const cdBytes = concat(...central)
  const eocd = new DataView(new ArrayBuffer(22))
  eocd.setUint32(0, 0x06054b50, true)
  eocd.setUint16(8, entries.length, true)
  eocd.setUint16(10, entries.length, true)
  eocd.setUint32(12, cdBytes.length, true)
  eocd.setUint32(16, offset, true)
  return concat(...parts, cdBytes, new Uint8Array(eocd.buffer))
}

let crcTable
function crc32(data) {
  crcTable ??= Array.from({ length: 256 }, (_, n) => {
    let c = n
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    return c >>> 0
  })
  let crc = 0xffffffff
  for (const byte of data) crc = crcTable[(crc ^ byte) & 0xff] ^ (crc >>> 8)
  return (crc ^ 0xffffffff) >>> 0
}

/** Opening tag, a repeated inner unit and closing text that keep `xml` well formed. */
function nestedXml(rootOpen, open, close, depth, rootClose) {
  return `<?xml version="1.0" encoding="UTF-8"?>${rootOpen}${open.repeat(depth)}${close.repeat(depth)}${rootClose}`
}

const DEEP = {
  docx: [
    '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>',
    '<w:tbl><w:tr><w:tc>',
    '</w:tc></w:tr></w:tbl>',
    '</w:body></w:document>',
  ],
  xlsx: [
    '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData><row r="1"><c r="A1"><is>',
    '<r><t>',
    '</t></r>',
    '</is></c></row></sheetData></worksheet>',
  ],
  pptx: [
    '<p:sld xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><p:cSld><p:spTree>',
    '<p:grpSp><p:nvGrpSpPr><p:cNvPr id="2" name="g"/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/>',
    '</p:grpSp>',
    '</p:spTree></p:cSld></p:sld>',
  ],
  epub: [
    '<package xmlns="http://www.idpf.org/2007/opf" version="3.0"><metadata/><manifest>',
    '<item id="x" href="x.xhtml" media-type="application/xhtml+xml">',
    '</item>',
    '</manifest><spine/></package>',
  ],
  musicxml: [
    '<score-partwise version="4.0"><part-list/>',
    '<part id="P1">',
    '</part>',
    '</score-partwise>',
  ],
}

const BILLION_LAUGHS =
  '<?xml version="1.0"?><!DOCTYPE lolz [<!ENTITY lol "lol"><!ENTITY lol1 "&lol;&lol;&lol;&lol;&lol;&lol;&lol;&lol;&lol;&lol;">' +
  '<!ENTITY lol2 "&lol1;&lol1;&lol1;&lol1;&lol1;&lol1;&lol1;&lol1;&lol1;&lol1;"><!ENTITY lol3 "&lol2;&lol2;&lol2;&lol2;&lol2;&lol2;&lol2;&lol2;&lol2;&lol2;">' +
  '<!ENTITY lol4 "&lol3;&lol3;&lol3;&lol3;&lol3;&lol3;&lol3;&lol3;&lol3;&lol3;"><!ENTITY lol5 "&lol4;&lol4;&lol4;&lol4;&lol4;&lol4;&lol4;&lol4;&lol4;&lol4;">' +
  '<!ENTITY lol6 "&lol5;&lol5;&lol5;&lol5;&lol5;&lol5;&lol5;&lol5;&lol5;&lol5;"><!ENTITY lol7 "&lol6;&lol6;&lol6;&lol6;&lol6;&lol6;&lol6;&lol6;&lol6;&lol6;">' +
  '<!ENTITY lol8 "&lol7;&lol7;&lol7;&lol7;&lol7;&lol7;&lol7;&lol7;&lol7;&lol7;"><!ENTITY lol9 "&lol8;&lol8;&lol8;&lol8;&lol8;&lol8;&lol8;&lol8;&lol8;&lol8;">]>'

async function zipMutations(kind, bytes, random) {
  const out = []
  const { entries } = centralEntries(bytes)
  const files = unzipSync(bytes)
  const main =
    entries.find((e) => MAIN_PART[kind]?.test(e.name)) ??
    entries.reduce((a, b) => (b.csize > a.csize ? b : a))
  // a corrupt deflate stream / CRC inside the main part
  {
    const copy = bytes.slice()
    for (let i = 0; i < 8; i++)
      copy[main.dataStart + Math.floor(random() * Math.max(1, main.csize))] ^= 0xff
    out.push(['zip-corrupt-entry', copy])
  }
  out.push(['zip-declares-huge', declare(bytes, main.name, 0xfffffff0)])
  out.push(['zip-declares-small', declare(bytes, main.name, 16)])
  // the central directory points past the end
  {
    const copy = bytes.slice()
    const { eocd } = centralEntries(copy)
    new DataView(copy.buffer).setUint32(eocd + 16, copy.length + 1000, true)
    out.push(['zip-bad-directory', copy])
  }
  // 12,000 parts, past the part-count cap
  {
    const many = { ...files }
    for (let i = 0; i < 12000; i++) many[`customXml/item${i}.xml`] = strToU8('<a/>')
    out.push(['zip-12000-parts', zipSync(many, { level: 0 })])
  }
  const xmlKind = DEEP[kind] ? kind : null
  if (xmlKind) {
    const [rootOpen, open, close, rootClose] = DEEP[xmlKind]
    for (const depth of [1000, 100000]) {
      out.push([
        `xml-nested-${depth}`,
        zipSync({
          ...files,
          [main.name]: strToU8(nestedXml(rootOpen, open, close, depth, rootClose)),
        }),
      ])
    }
    out.push([
      'xml-entities',
      zipSync({ ...files, [main.name]: strToU8(`${BILLION_LAUGHS}${rootOpen}&lol9;${rootClose}`) }),
    ])
    // an honest bomb: the main part really is 400 MB of empty elements (about 400 KB zipped)
    const rest = Object.fromEntries(Object.entries(files).filter(([n]) => n !== main.name))
    const head = Buffer.from(`<?xml version="1.0" encoding="UTF-8"?>${rootOpen}`)
    const unit =
      kind === 'docx' ? '<w:p/>' : kind === 'xlsx' ? '<row/>' : kind === 'pptx' ? '<p:sp/>' : '<x/>'
    const tail = Buffer.from(rootClose)
    const bomb = await deflatedRepeat(head, unit, 400 * 1024 * 1024, tail)
    out.push(['zip-bomb-400mb', zipWithDeflated(rest, main.name, bomb.bytes, bomb.length)])
    // just over the XML part limit (64 MiB), honestly declared
    const over = await deflatedRepeat(head, unit, 65 * 1024 * 1024, tail)
    out.push(['zip-xml-65mib', zipWithDeflated(rest, main.name, over.bytes, over.length)])
    // the same payload declaring a tiny size (the metered gate must catch the lie)
    out.push(['zip-bomb-liar', zipWithDeflated(rest, main.name, bomb.bytes, 4096)])
  }
  return out
}

function pdf(objects) {
  // objects: bodies of objects 1..n; the catalog is object 1
  const offsets = []
  const parts = [text('%PDF-1.7\n')]
  let length = parts[0].length
  objects.forEach((obj, i) => {
    offsets.push(length)
    const chunk =
      typeof obj === 'string'
        ? text(`${i + 1} 0 obj\n${obj}\nendobj\n`)
        : concat(text(`${i + 1} 0 obj\n`), obj, text('\nendobj\n'))
    parts.push(chunk)
    length += chunk.length
  })
  const xref = [
    `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`,
    ...offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`),
  ].join('')
  parts.push(
    text(
      `${xref}trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${length}\n%%EOF\n`,
    ),
  )
  return concat(...parts)
}

async function pdfMutations() {
  const page = (contents) =>
    `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents ${contents} >>`
  const out = []
  out.push([
    'pdf-pages-loop',
    pdf([
      '<< /Type /Catalog /Pages 2 0 R >>',
      '<< /Type /Pages /Kids [2 0 R 3 0 R] /Count 2 >>',
      '<< /Type /Pages /Parent 2 0 R /Kids [2 0 R] /Count 1 >>',
    ]),
  ])
  out.push([
    'pdf-huge-count',
    pdf([
      '<< /Type /Catalog /Pages 2 0 R >>',
      '<< /Type /Pages /Kids [3 0 R] /Count 2147483647 >>',
      page('4 0 R'),
      '<< /Length 0 >>\nstream\n\nendstream',
    ]),
  ])
  out.push([
    'pdf-nested-arrays',
    pdf([
      '<< /Type /Catalog /Pages 2 0 R >>',
      '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /X ${'['.repeat(100000)}${']'.repeat(100000)} >>`,
    ]),
  ])
  out.push([
    'pdf-nested-dicts',
    pdf([
      '<< /Type /Catalog /Pages 2 0 R >>',
      '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /X ${'<< /A '.repeat(50000)}1${' >>'.repeat(50000)} >>`,
    ]),
  ])
  // a content stream that inflates to 400 MB of no-op operators
  {
    const { bytes: flate } = await deflatedRepeat(
      Buffer.alloc(0),
      ' ',
      400 * 1024 * 1024,
      Buffer.alloc(0),
      true,
    )
    out.push([
      'pdf-flate-bomb',
      pdf([
        '<< /Type /Catalog /Pages 2 0 R >>',
        '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
        page('4 0 R'),
        concat(
          text(`<< /Length ${flate.length} /Filter /FlateDecode >>\nstream\n`),
          flate,
          text('\nendstream'),
        ),
      ]),
    ])
  }
  // a giant page and a deeply nested form XObject chain
  out.push([
    'pdf-giant-page',
    pdf([
      '<< /Type /Catalog /Pages 2 0 R >>',
      '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
      '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 14400 14400] /UserUnit 75000 /Contents 4 0 R >>',
      '<< /Length 22 >>\nstream\n0 0 14400 14400 re f\nendstream',
    ]),
  ])
  {
    const objs = [
      '<< /Type /Catalog /Pages 2 0 R >>',
      '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
      '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /XObject << /X 5 0 R >> >> /Contents 4 0 R >>',
      '<< /Length 6 >>\nstream\n/X Do\n\nendstream',
    ]
    // object 5 draws itself: an XObject cycle
    objs.push(
      '<< /Type /XObject /Subtype /Form /BBox [0 0 10 10] /Resources << /XObject << /X 5 0 R >> >> /Length 6 >>\nstream\n/X Do\n\nendstream',
    )
    out.push(['pdf-xobject-cycle', pdf(objs)])
  }
  return out
}

function markdownMutations() {
  return [
    ['md-deep-quotes', text(`${'>'.repeat(100000)} deep\n`)],
    [
      'md-deep-lists',
      text(Array.from({ length: 5000 }, (_, i) => `${'  '.repeat(i)}- item ${i}`).join('\n')),
    ],
    ['md-nested-brackets', text(`${'['.repeat(50000)}x${']('.repeat(1)}y)${']'.repeat(50000)}\n`)],
    ['md-emphasis-runs', text(`${'*a '.repeat(200000)}\n`)],
    // the 60 KB emphasis run that took 34 s on the page thread
    ['md-emphasis-60k', text(`${'*a '.repeat(20000)}\n`)],
    // 1,000 levels in 1 MB, under the size limit
    [
      'md-deep-lists-1000',
      text(Array.from({ length: 1000 }, (_, i) => `${'  '.repeat(i)}- item ${i}`).join('\n')),
    ],
    ['md-long-line', text(`${'x'.repeat(16 * 1024 * 1024)}\n`)],
    [
      'md-table-wide',
      text(`|${' a |'.repeat(20000)}\n|${' - |'.repeat(20000)}\n|${' 1 |'.repeat(20000)}\n`),
    ],
    ['md-backticks', text(`${'`'.repeat(100000)}\n`)],
  ]
}

function htmlMutations() {
  return [
    [
      'html-deep-divs',
      text(`<html><body>${'<div>'.repeat(100000)}x${'</div>'.repeat(100000)}</body></html>`),
    ],
    [
      'html-deep-tables',
      text(`<table>${'<tr><td><table>'.repeat(5000)}x${'</table></td></tr>'.repeat(5000)}</table>`),
    ],
    ['html-deep-lists', text(`${'<ul><li>'.repeat(20000)}x${'</li></ul>'.repeat(20000)}`)],
    ['html-unclosed', text('<p>'.repeat(200000))],
    // flat, just over the element limit
    ['html-many-elements', text('<p>x</p>'.repeat(50001))],
    ['html-huge-attr', text(`<p title="${'a'.repeat(32 * 1024 * 1024)}">x</p>`)],
    [
      'html-big-colspan',
      text('<table><tr><td colspan="1000000" rowspan="65534">x</td></tr></table>'),
    ],
  ]
}

function csvMutations() {
  return [
    ['csv-open-quote', text(`"${'a,b\r\n'.repeat(1000000)}`)],
    ['csv-wide', text(`${'1,'.repeat(300000)}1\r\n`)],
    ['csv-tall', text('1\n'.repeat(3000000))],
    ['csv-huge-cell', text(`a,"${'x'.repeat(64 * 1024 * 1024)}"\r\n`)],
    ['csv-binary', randomBytes(rng(SEED), 256 * 1024)],
  ]
}

function jsonMutations(kind, bytes) {
  // a .glad (schema 6): its document.json and its first page file are mutated
  const pkg = kind === 'glad' && unzipSync(bytes)
  const arrays = text(`${'['.repeat(1000000)}${']'.repeat(1000000)}`)
  /** @type {[string, Uint8Array][]} */ const out = [[`${kind}-deep-arrays`, arrays]]
  const doc = JSON.parse(new TextDecoder().decode(pkg ? pkg['document.json'] : bytes))
  if (kind === 'glad') {
    const pagePath = `pages/${doc.pages[0]}.json`
    const page = JSON.parse(new TextDecoder().decode(pkg[pagePath]))
    /** the package with these files replaced: [name, the zip] */
    const glad = (name, files) => [name, zipSync({ ...pkg, ...files })]
    const packages = []
    // groups nested 100,000 deep (written by hand: JSON.stringify cannot recurse that far)
    const leaf = { ...page.elements[0], id: 'leaf' }
    const depth = 100000
    const heads = []
    for (let i = depth - 1; i >= 0; i--)
      heads.push(
        `${JSON.stringify({ ...leaf, id: `g${i}`, type: 'group' }).slice(0, -1)},"children":[`,
      )
    const [before, after] = JSON.stringify({ ...page, elements: ['__DEEP__'] }).split('"__DEEP__"')
    const deep = [before, ...heads, JSON.stringify(leaf), ']}'.repeat(depth), after].join('')
    packages.push(glad('glad-deep-groups', { [pagePath]: text(deep) }))
    // 50,000 pages listed, past the package's entry limit
    const many = { 'document.json': text(JSON.stringify({ ...doc, pages: [] })) }
    const names = Array.from({ length: 50000 }, (_, i) => `p${i}`)
    for (const name of names) many[`pages/${name}.json`] = text(JSON.stringify({ ...page, id: name }))
    many['document.json'] = text(JSON.stringify({ ...doc, pages: names }))
    packages.push(glad('glad-many-pages', many))
    packages.push(
      glad('glad-wrong-types', {
        'document.json': text(JSON.stringify({ ...doc, size: { width: 1e308, height: -1 } })),
        [pagePath]: text(
          JSON.stringify({ ...page, elements: [{ type: 'text', id: 1, width: 'x', runs: 5 }] }),
        ),
      }),
    )
    return [...out.map(([n, p]) => [n, zipSync({ ...pkg, 'document.json': p })]), ...packages]
  } else {
    out.push(['music-wrong-types', text(JSON.stringify({ ...doc, tracks: 'x', tempo: -1e308 }))])
    const tracks = doc.tracks ?? []
    out.push([
      'music-many-tracks',
      text(JSON.stringify({ ...doc, tracks: Array.from({ length: 5000 }, () => tracks[0]) })),
    ])
  }
  return pkg ? out.map(([n, p]) => [n, zipSync({ ...pkg, 'document.json': p })]) : out
}

function xmlTextMutations() {
  const [rootOpen, open, close, rootClose] = DEEP.musicxml
  return [
    ['xml-nested-100000', text(nestedXml(rootOpen, open, close, 100000, rootClose))],
    ['xml-entities', text(`${BILLION_LAUGHS}${rootOpen}&lol9;${rootClose}`)],
  ]
}

function midiMutations(bytes) {
  const out = []
  const copy = (fn) => {
    const c = bytes.slice()
    fn(new DataView(c.buffer))
    return c
  }
  out.push(['midi-65535-tracks', copy((v) => v.setUint16(10, 65535))])
  out.push(['midi-huge-track-length', copy((v) => v.setUint32(18, 0xfffffff0))])
  out.push(['midi-zero-division', copy((v) => v.setUint16(12, 0))])
  // one track of 2,000,000 note-on events at delta 0
  const events = new Uint8Array(2000000 * 4)
  for (let i = 0; i < 2000000; i++) events.set([0, 0x90, 60, 64], i * 4)
  const header = new Uint8Array([0x4d, 0x54, 0x68, 0x64, 0, 0, 0, 6, 0, 0, 0, 1, 0, 96])
  const trackHead = new Uint8Array([0x4d, 0x54, 0x72, 0x6b, 0, 0, 0, 0])
  new DataView(trackHead.buffer).setUint32(4, events.length + 4)
  out.push(['midi-2m-notes', concat(header, trackHead, events, new Uint8Array([0, 0xff, 0x2f, 0]))])
  // a variable-length quantity that never ends
  out.push([
    'midi-endless-vlq',
    concat(
      header,
      trackHead.slice(0, 4),
      new Uint8Array([0, 0, 0, 255]),
      new Uint8Array(255).fill(0xff),
    ),
  ])
  return out
}

function jsonDeep(kind) {
  return [[`${kind}-deep-arrays`, text(`${'['.repeat(1000000)}${']'.repeat(1000000)}`)]]
}

function abcMutations() {
  const head = 'X:1\nT:t\nM:4/4\nL:1/8\nK:C\n'
  return [
    ['abc-long-tune', text(`${head}${'CDEF GABc | '.repeat(500000)}\n`)],
    ['abc-many-tunes', text('X:1\nK:C\nC\n\n'.repeat(200000))],
    [
      'abc-many-voices',
      text(`X:1\nK:C\n${Array.from({ length: 5000 }, (_, i) => `V:${i}\nC|`).join('\n')}`),
    ],
    ['abc-huge-lengths', text(`${head}C99999999 D/99999999 E${'/'.repeat(100000)}\n`)],
    ['abc-deep-brackets', text(`${head}${'['.repeat(100000)}C${']'.repeat(100000)}\n`)],
    ['abc-repeat-storm', text(`${head}${'|: C :|'.repeat(200000)}\n`)],
    ['abc-tuplets', text(`${head}${'(9'.repeat(100000)}C\n`)],
  ]
}

/** a ustar header for `name` declaring `size` bytes */
function tarHeader(name, size, type = '0') {
  const h = new Uint8Array(512)
  h.set(text(name.slice(0, 100)), 0)
  h.set(text('0000644\0'), 100)
  h.set(text(`${size.toString(8).padStart(11, '0')}\0`), 124)
  h.set(text('00000000000\0'), 136)
  h[156] = type.charCodeAt(0)
  h.set(text('ustar\x0000'), 257)
  h.fill(32, 148, 156)
  let sum = 0
  for (const b of h) sum += b
  h.set(text(`${sum.toString(8).padStart(6, '0')}\0 `), 148)
  return h
}

let gzBomb
async function archiveMutations(ext) {
  const out = []
  const end = new Uint8Array(1024)
  if (ext === '.tar') {
    out.push([
      'tar-declares-huge',
      concat(tarHeader('big.bin', 0o77777777777), new Uint8Array(512), end),
    ])
    const many = []
    for (let i = 0; i < 60000; i++) many.push(tarHeader(`f${i}`, 0))
    out.push(['tar-60000-entries', concat(...many, end)])
    out.push([
      'tar-traversal',
      concat(tarHeader('../../../../etc/x', 4), text('abcd'), new Uint8Array(508), end),
    ])
    out.push(['tar-deep-path', concat(tarHeader(`${'a/'.repeat(49)}x`, 0), end)])
    out.push([
      'tar-long-name-loop',
      concat(...Array.from({ length: 20000 }, () => tarHeader('././@LongLink', 512, 'L')), end),
    ])
  }
  if (ext === '.gz' || ext === '.tgz') {
    // an honest 3 GB gzip (about 3 MB) and the same claiming 16 bytes in its trailer
    gzBomb ??= deflatedRepeat(Buffer.alloc(0), '\0', 3 * 1024 * 1024 * 1024 - 1024, Buffer.alloc(0))
    const bomb = await gzBomb
    const gz = (isize) => {
      const tail = new Uint8Array(8)
      new DataView(tail.buffer).setUint32(4, isize >>> 0, true)
      return concat(new Uint8Array([0x1f, 0x8b, 8, 0, 0, 0, 0, 0, 0, 3]), bomb.bytes, tail)
    }
    out.push(['gz-bomb-3gb', gz(bomb.length)])
    out.push(['gz-bomb-liar', gz(16)])
  }
  return out
}

/** zip bombs for the archive viewer: over its entry limit, honest and lying */
async function archiveZipBombs() {
  const big = await deflatedRepeat(Buffer.alloc(0), '\0', 600 * 1024 * 1024, Buffer.alloc(0))
  return [
    ['zip-entry-600mb', zipWithDeflated({}, 'big.bin', big.bytes, big.length)],
    ['zip-entry-600mb-liar', zipWithDeflated({}, 'big.bin', big.bytes, 4096)],
    [
      'zip-many-small-bombs',
      zipWithDeflated(
        Object.fromEntries(Array.from({ length: 4 }, (_, i) => [`f${i}.txt`, text('x')])),
        'b.bin',
        big.bytes,
        64,
      ),
    ],
  ]
}

function fontMutations(bytes) {
  const out = []
  const copy = (fn) => {
    const c = bytes.slice()
    fn(new DataView(c.buffer))
    return c
  }
  const woff2 = bytes[0] === 0x77 && bytes[1] === 0x4f && bytes[2] === 0x46 && bytes[3] === 0x32
  if (woff2) {
    out.push(['woff2-huge-total', copy((v) => v.setUint32(16, 0xfffffff0))])
    out.push(['woff2-many-tables', copy((v) => v.setUint16(12, 0xffff))])
  } else {
    out.push(['sfnt-many-tables', copy((v) => v.setUint16(4, 0xffff))])
    // every table record: an offset and a length past the end
    out.push([
      'sfnt-tables-past-end',
      copy((v) => {
        const n = v.getUint16(4)
        for (let i = 0; i < n; i++) {
          v.setUint32(12 + i * 16 + 8, 0xfffffff0)
          v.setUint32(12 + i * 16 + 12, 0xfffffff0)
        }
      }),
    ])
    out.push([
      'sfnt-tables-overlap',
      copy((v) => {
        const n = v.getUint16(4)
        for (let i = 0; i < n; i++) v.setUint32(12 + i * 16 + 8, 12)
      }),
    ])
  }
  return out
}

function emlMutations() {
  const head = 'From: a@b.c\r\nTo: d@e.f\r\nSubject: s\r\nMIME-Version: 1.0\r\n'
  const depth = 20000
  const open = []
  for (let i = 0; i < depth; i++)
    open.push(`Content-Type: multipart/mixed; boundary="b${i}"\r\n\r\n--b${i}\r\n`)
  const close = []
  for (let i = depth - 1; i >= 0; i--) close.push(`\r\n--b${i}--\r\n`)
  const nested = head + open.join('') + 'Content-Type: text/plain\r\n\r\nx' + close.join('')
  const parts = Array.from(
    { length: 50000 },
    () =>
      '--z\r\nContent-Type: application/octet-stream; name="a.bin"\r\nContent-Transfer-Encoding: base64\r\n\r\nQUJD\r\n',
  )
  return [
    ['eml-deep-multipart', text(nested)],
    [
      'eml-50000-parts',
      text(`${head}Content-Type: multipart/mixed; boundary="z"\r\n\r\n${parts.join('')}--z--\r\n`),
    ],
    ['eml-huge-header', text(`${head}X-Long: ${'a'.repeat(32 * 1024 * 1024)}\r\n\r\nx`)],
    ['eml-folded-storm', text(`${head}Subject: s${'\r\n '.repeat(2000000)}\r\n\r\nx`)],
    ['eml-encoded-words', text(`${head}X-W: ${'=?utf-8?B?QUJD?= '.repeat(500000)}\r\n\r\nx`)],
    [
      'eml-qp-soft-breaks',
      text(`${head}Content-Transfer-Encoding: quoted-printable\r\n\r\n${'=\r\n'.repeat(3000000)}`),
    ],
    ['eml-html-deep', text(`${head}Content-Type: text/html\r\n\r\n${'<div>'.repeat(200000)}x`)],
  ]
}

function icsMutations() {
  const cal = (body) => text(`BEGIN:VCALENDAR\r\nVERSION:2.0\r\n${body}END:VCALENDAR\r\n`)
  const event = (extra) =>
    `BEGIN:VEVENT\r\nUID:x\r\nDTSTART:20260101T000000Z\r\nDTEND:20260101T000001Z\r\nSUMMARY:x\r\n${extra}END:VEVENT\r\n`
  return [
    ['ics-secondly-forever', cal(event('RRULE:FREQ=SECONDLY\r\n'))],
    ['ics-secondly-count', cal(event('RRULE:FREQ=SECONDLY;COUNT=2000000000\r\n'))],
    [
      'ics-byday-storm',
      cal(event('RRULE:FREQ=MINUTELY;BYSECOND=0,1,2,3,4,5,6,7,8,9;BYMINUTE=0,1,2,3,4,5\r\n')),
    ],
    ['ics-interval-zero', cal(event('RRULE:FREQ=DAILY;INTERVAL=0\r\n'))],
    ['ics-yearly-far', cal(event('RRULE:FREQ=YEARLY;BYMONTH=13;BYMONTHDAY=40\r\n'))],
    ['ics-100000-events', cal(Array.from({ length: 100000 }, () => event('')).join(''))],
    [
      'ics-many-exdates',
      cal(
        event(
          `RRULE:FREQ=DAILY\r\nEXDATE:${Array.from({ length: 100000 }, (_, i) => `2026${String((i % 12) + 1).padStart(2, '0')}01T000000Z`).join(',')}\r\n`,
        ),
      ),
    ],
    [
      'ics-deep-components',
      cal(`${'BEGIN:VEVENT\r\n'.repeat(100000)}${'END:VEVENT\r\n'.repeat(100000)}`),
    ],
    ['ics-long-folded', cal(event(`DESCRIPTION:${'a\r\n '.repeat(2000000)}\r\n`))],
    [
      'ics-bad-dates',
      cal(event('RRULE:FREQ=WEEKLY;UNTIL=99999999T999999Z\r\nDTSTART:99999999T999999Z\r\n')),
    ],
  ]
}

function vcfMutations() {
  const card = 'BEGIN:VCARD\r\nVERSION:3.0\r\nFN:x\r\nTEL:1\r\nEND:VCARD\r\n'
  return [
    ['vcf-200000-cards', text(card.repeat(200000))],
    ['vcf-long-line', text(`BEGIN:VCARD\r\nFN:${'a'.repeat(32 * 1024 * 1024)}\r\nEND:VCARD\r\n`)],
    ['vcf-unclosed', text('BEGIN:VCARD\r\n'.repeat(200000))],
    [
      'vcf-photo-huge',
      text(
        `BEGIN:VCARD\r\nFN:x\r\nPHOTO;ENCODING=b:${'QUJD'.repeat(8 * 1024 * 1024)}\r\nEND:VCARD\r\n`,
      ),
    ],
  ]
}

function notebookMutations() {
  const cell = { cell_type: 'code', source: 'x', metadata: {}, outputs: [], execution_count: 1 }
  const nb = (cells) =>
    text(JSON.stringify({ nbformat: 4, nbformat_minor: 5, metadata: {}, cells }))
  return [
    ['ipynb-200000-cells', nb(Array.from({ length: 200000 }, () => cell))],
    ['ipynb-wrong-types', nb([{ cell_type: 'code', source: 5, outputs: 'x' }, null, 'x'])],
    [
      'ipynb-huge-output',
      nb([
        {
          ...cell,
          outputs: [{ output_type: 'stream', name: 'stdout', text: 'a\n'.repeat(8 * 1024 * 1024) }],
        },
      ]),
    ],
    [
      'ipynb-ansi-storm',
      nb([
        {
          ...cell,
          outputs: [{ output_type: 'stream', name: 'stdout', text: '\u001b[1;'.repeat(2000000) }],
        },
      ]),
    ],
    [
      'ipynb-huge-image',
      nb([
        {
          ...cell,
          outputs: [
            {
              output_type: 'display_data',
              data: { 'image/png': 'A'.repeat(64 * 1024 * 1024) },
              metadata: {},
            },
          ],
        },
      ]),
    ],
  ]
}

function psdMutations(bytes) {
  const copy = (fn) => {
    const c = bytes.slice()
    fn(new DataView(c.buffer))
    return c
  }
  return [
    // 30,000 x 30,000 (the PSD maximum) with the same tiny data
    ['psd-huge-size', copy((v) => (v.setUint32(14, 30000), v.setUint32(18, 30000)))],
    ['psd-many-channels', copy((v) => v.setUint16(12, 56))],
    ['psd-depth-32', copy((v) => v.setUint16(22, 32))],
    ['psd-bad-mode', copy((v) => v.setUint16(24, 0xffff))],
    ['psd-section-lengths', copy((v) => v.setUint32(26, 0xfffffff0))],
  ]
}

function tiffMutations(bytes) {
  const le = bytes[0] === 0x49
  const copy = (fn) => {
    const c = bytes.slice()
    fn(new DataView(c.buffer))
    return c
  }
  const ifd = new DataView(bytes.buffer, bytes.byteOffset).getUint32(4, le)
  const tags = (v, fn) => {
    const n = v.getUint16(ifd, le)
    for (let i = 0; i < n; i++) fn(ifd + 2 + i * 12)
  }
  return [
    [
      'tiff-huge-size',
      copy((v) =>
        tags(v, (at) => {
          const tag = v.getUint16(at, le)
          if (tag === 256 || tag === 257) {
            v.setUint16(at + 2, 4, le)
            v.setUint32(at + 8, 100000, le)
          }
        }),
      ),
    ],
    // the IFD's next pointer points at itself
    ['tiff-ifd-loop', copy((v) => v.setUint32(ifd + 2 + v.getUint16(ifd, le) * 12, ifd, le))],
    ['tiff-many-tags', copy((v) => v.setUint16(ifd, 0xffff, le))],
    ['tiff-huge-counts', copy((v) => tags(v, (at) => v.setUint32(at + 4, 0x3fffffff, le)))],
  ]
}

function heicMutations(bytes) {
  const out = []
  // every box size field doubled, and one box claiming the whole 4 GB
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  {
    const c = bytes.slice()
    new DataView(c.buffer).setUint32(0, 0xffffffff)
    out.push(['heic-box-huge', c])
  }
  // `ispe` (image size) of 1,000,000 x 1,000,000
  {
    const c = bytes.slice()
    const at = Buffer.from(c).indexOf('ispe')
    if (at > 0) {
      const v = new DataView(c.buffer)
      v.setUint32(at + 8, 1000000)
      v.setUint32(at + 12, 1000000)
      out.push(['heic-ispe-huge', c])
    }
  }
  // boxes nested 100,000 deep (meta inside meta)
  {
    const depth = 100000
    const deep = new Uint8Array(depth * 12)
    const v = new DataView(deep.buffer)
    for (let i = 0; i < depth; i++) {
      v.setUint32(i * 12, (depth - i) * 12)
      deep.set(text('meta'), i * 12 + 4)
    }
    out.push(['heic-deep-meta', concat(bytes.subarray(0, view.getUint32(0)), deep)])
  }
  return out
}

function tgaMutations(bytes) {
  const copy = (fn) => {
    const c = bytes.slice()
    fn(new DataView(c.buffer))
    return c
  }
  return [
    ['tga-huge-size', copy((v) => (v.setUint16(12, 65535, true), v.setUint16(14, 65535, true)))],
    [
      'tga-rle-huge',
      copy((v) => (v.setUint8(2, 10), v.setUint16(12, 65535, true), v.setUint16(14, 65535, true))),
    ],
    [
      'tga-colormap',
      copy((v) => (v.setUint8(1, 1), v.setUint16(5, 65535, true), v.setUint8(7, 32))),
    ],
  ]
}

function model3dMutations(bytes, ext) {
  const out = []
  if (ext === '.gltf') {
    const doc = JSON.parse(new TextDecoder().decode(bytes))
    const json = (d) => text(JSON.stringify(d))
    out.push([
      'gltf-huge-accessor',
      json({ ...doc, accessors: doc.accessors.map((a) => ({ ...a, count: 0x7fffffff })) }),
    ])
    out.push([
      'gltf-huge-buffer',
      json({ ...doc, buffers: doc.buffers.map((b) => ({ ...b, byteLength: 0x7fffffff })) }),
    ])
    // a node that is its own child, and 100,000 nested nodes
    out.push([
      'gltf-node-cycle',
      json({ ...doc, nodes: [{ children: [0] }], scenes: [{ nodes: [0] }] }),
    ])
    out.push([
      'gltf-deep-nodes',
      json({
        ...doc,
        nodes: Array.from({ length: 100000 }, (_, i) => (i < 99999 ? { children: [i + 1] } : {})),
        scenes: [{ nodes: [0] }],
      }),
    ])
    out.push([
      'gltf-many-meshes',
      json({
        ...doc,
        nodes: Array.from({ length: 200000 }, () => ({ mesh: 0 })),
        scenes: [{ nodes: Array.from({ length: 200000 }, (_, i) => i) }],
      }),
    ])
    out.push([
      'gltf-external-uri',
      json({ ...doc, buffers: [{ byteLength: 36, uri: 'https://example.invalid/x.bin' }] }),
    ])
    out.push([
      'gltf-file-uri',
      json({ ...doc, buffers: [{ byteLength: 36, uri: '../../../../etc/passwd' }] }),
    ])
  }
  if (ext === '.glb') {
    const copy = (fn) => {
      const c = bytes.slice()
      fn(new DataView(c.buffer))
      return c
    }
    out.push(['glb-huge-length', copy((v) => v.setUint32(8, 0xfffffff0, true))])
    out.push(['glb-huge-json-chunk', copy((v) => v.setUint32(12, 0xfffffff0, true))])
  }
  if (ext === '.obj') {
    out.push(['obj-many-faces', text('v 0 0 0\nv 1 0 0\nv 0 1 0\n' + 'f 1 2 3\n'.repeat(3000000))])
    out.push(['obj-huge-index', text('v 0 0 0\nf 1 2 2147483647\n')])
    out.push([
      'obj-many-groups',
      text(
        'v 0 0 0\nv 1 0 0\nv 0 1 0\n' +
          Array.from({ length: 200000 }, (_, i) => `g g${i}\nf 1 2 3`).join('\n'),
      ),
    ])
    out.push(['obj-long-line', text(`v ${'1 '.repeat(8 * 1024 * 1024)}\n`)])
    out.push([
      'obj-mtllib',
      text('mtllib ../../../../etc/passwd\nv 0 0 0\nv 1 0 0\nv 0 1 0\nf 1 2 3\n'),
    ])
  }
  if (ext === '.stl') {
    const copy = (fn) => {
      const c = bytes.slice()
      fn(new DataView(c.buffer))
      return c
    }
    out.push(['stl-huge-count', copy((v) => v.setUint32(80, 0xfffffff0, true))])
    out.push([
      'stl-ascii-many',
      text(
        `solid x\n${'facet normal 0 0 1\nouter loop\nvertex 0 0 0\nvertex 1 0 0\nvertex 0 1 0\nendloop\nendfacet\n'.repeat(500000)}endsolid x\n`,
      ),
    ])
  }
  return out
}

function svgMutations() {
  const svg = (body, attrs = '') =>
    text(`<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100"${attrs}>${body}</svg>`)
  return [
    [
      'svg-deep-groups',
      svg(`${'<g>'.repeat(100000)}<rect width="1" height="1"/>${'</g>'.repeat(100000)}`),
    ],
    ['svg-many-elements', svg('<rect width="1" height="1"/>'.repeat(300000))],
    ['svg-huge-path', svg(`<path d="M0 0${' L1 1'.repeat(3000000)}"/>`)],
    [
      'svg-entities',
      text(`${BILLION_LAUGHS}<svg xmlns="http://www.w3.org/2000/svg"><text>&lol9;</text></svg>`),
    ],
    [
      'svg-use-cycle',
      svg(
        '<defs><g id="a"><use href="#b"/></g><g id="b"><use href="#a"/></g></defs><use href="#a"/>',
      ),
    ],
    [
      'svg-use-fanout',
      svg(
        `<defs><rect id="l0" width="1" height="1"/>${Array.from({ length: 12 }, (_, i) => `<g id="l${i + 1}">${`<use href="#l${i}"/>`.repeat(10)}</g>`).join('')}</defs><use href="#l12"/>`,
      ),
    ],
    ['svg-huge-size', svg('<rect width="1e308" height="1e308"/>', ' viewBox="0 0 1e308 1e308"')],
    [
      'svg-script',
      svg(
        '<script>globalThis.__pwned = 1</script><rect onload="globalThis.__pwned = 2" width="1" height="1"/>',
      ),
    ],
    [
      'svg-external-image',
      svg('<image href="https://example.invalid/x.png" width="10" height="10"/>'),
    ],
    ['svg-huge-text', svg(`<text>${'a'.repeat(32 * 1024 * 1024)}</text>`)],
    [
      'svg-many-gradient-stops',
      svg(
        `<linearGradient id="g">${'<stop offset="0.5"/>'.repeat(200000)}</linearGradient><rect fill="url(#g)" width="1" height="1"/>`,
      ),
    ],
  ]
}

function lottieMutations(bytes) {
  const doc = JSON.parse(new TextDecoder().decode(bytes))
  const json = (d) => text(JSON.stringify(d))
  const layer = doc.layers[0]
  return [
    ['lottie-deep-arrays', text(`${'['.repeat(1000000)}${']'.repeat(1000000)}`)],
    ['lottie-many-layers', json({ ...doc, layers: Array.from({ length: 100000 }, () => layer) })],
    [
      'lottie-many-keyframes',
      json({
        ...doc,
        layers: [
          {
            ...layer,
            ks: {
              ...layer.ks,
              p: { a: 1, k: Array.from({ length: 500000 }, (_, t) => ({ t, s: [t % 200, 0] })) },
            },
          },
        ],
      }),
    ],
    ['lottie-huge-frames', json({ ...doc, ip: 0, op: 1e12, fr: 1e6 })],
    [
      'lottie-precomp-cycle',
      json({
        ...doc,
        assets: [{ id: 'a', layers: [{ ty: 0, refId: 'a', ip: 0, op: 60, st: 0, ks: {} }] }],
        layers: [{ ty: 0, refId: 'a', ip: 0, op: 60, st: 0, ks: {} }],
      }),
    ],
    [
      'lottie-deep-groups',
      // written as text: JSON.stringify cannot recurse 5,000 deep
      text(
        JSON.stringify({ ...doc, layers: [{ ...layer, shapes: ['__DEEP__'] }] }).replace(
          '"__DEEP__"',
          `${'{"ty":"gr","it":['.repeat(5000)}{"ty":"rc"}${']}'.repeat(5000)}`,
        ),
      ),
    ],
    ['lottie-wrong-types', json({ ...doc, layers: 'x', w: -1, h: 'y' })],
    [
      'lottie-huge-image',
      json({
        ...doc,
        assets: [
          { id: 'i', w: 1e9, h: 1e9, p: `data:image/png;base64,${'A'.repeat(16 * 1024 * 1024)}` },
        ],
      }),
    ],
  ]
}

function hyperframesMutations(bytes) {
  const html = new TextDecoder().decode(bytes)
  const at = html.indexOf('</body>')
  const inject = (s) => text(at > 0 ? html.slice(0, at) + s + html.slice(at) : html + s)
  return [
    ['hf-deep-divs', inject(`${'<div>'.repeat(100000)}x${'</div>'.repeat(100000)}`)],
    [
      'hf-many-clips',
      inject(
        Array.from(
          { length: 50000 },
          (_, i) => `<div class="clip" data-start="${i}" data-duration="1">x</div>`,
        ).join(''),
      ),
    ],
    ['hf-huge-times', inject('<div class="clip" data-start="1e308" data-duration="1e308">x</div>')],
    [
      'hf-scripts',
      inject('<script>globalThis.__pwned = 1</script><img src=x onerror="globalThis.__pwned = 2">'),
    ],
    [
      'hf-external',
      inject(
        '<img src="https://example.invalid/a.png"><link rel="stylesheet" href="https://example.invalid/a.css"><video src="https://example.invalid/v.mp4"></video>',
      ),
    ],
    ['hf-huge-style', inject(`<style>${'.a{color:red}'.repeat(2000000)}</style>`)],
  ]
}

// --- running ----------------------------------------------------------------------------

const FINDING = new Set(['hang', 'memory', 'crash', 'uncaught', 'non-error', 'harness'])

async function runAll(list) {
  const results = []
  let next = 0
  let doneCount = 0
  const worker = async () => {
    while (next < list.length) {
      const job = list[next++]
      const result = await runCase(job)
      results.push(result)
      doneCount++
      if (FINDING.has(result.outcome)) console.log(`  ! ${label(result)}: ${result.outcome}`)
      if (doneCount % 50 === 0) console.log(`  ${doneCount}/${list.length}`)
    }
  }
  await Promise.all(Array.from({ length: JOBS }, worker))
  return results.sort((a, b) => a.file.localeCompare(b.file))
}

function rssOf(pid) {
  try {
    const status = readFileSync(`/proc/${pid}/status`, 'utf8')
    const kb = /VmRSS:\s+(\d+)/.exec(status)
    return kb ? Number(kb[1]) * 1024 : 0
  } catch {
    return 0
  }
}

async function runCase(job) {
  const started = Date.now()
  const child = spawn(
    process.execPath,
    ['--max-old-space-size=3072', harness, job.kind, job.file],
    { env: { ...process.env, FUZZ_REPO: REPO }, stdio: ['ignore', 'pipe', 'pipe'] },
  )
  let stdout = ''
  let stderr = ''
  child.stdout.on('data', (d) => (stdout += d))
  child.stderr.on('data', (d) => (stderr = (stderr + d).slice(-4000)))
  let killed = null
  let peak = 0
  const watch = setInterval(() => {
    const rss = rssOf(child.pid)
    peak = Math.max(peak, rss)
    if (rss > RSS_LIMIT) {
      killed = 'memory'
      child.kill('SIGKILL')
    } else if (Date.now() - started > TIMEOUT_MS) {
      killed = 'hang'
      child.kill('SIGKILL')
    }
  }, 100)
  // 'close', not 'exit': the output pipes may still hold the result line at 'exit'
  const [code, signal] = await once(child, 'close')
  clearInterval(watch)
  const base = { ...job, ms: Date.now() - started, peakRssMb: Math.round(peak / 2 ** 20) }
  if (killed)
    return {
      ...base,
      outcome: killed,
      detail:
        killed === 'memory' ? `RSS over ${RSS_LIMIT / 2 ** 20} MB` : `over ${TIMEOUT_MS / 1000} s`,
    }
  const line = stdout.trim().split('\n').at(-1)
  if (code === 0 && line) {
    try {
      const parsed = JSON.parse(line)
      return { ...base, ...parsed, ms: parsed.ms ?? base.ms }
    } catch {
      // fall through
    }
  }
  const oom = /heap out of memory|Allocation failed/i.test(stderr)
  return {
    ...base,
    outcome: oom ? 'memory' : 'crash',
    detail: `exit ${code ?? signal}: ${stderr.trim().split('\n').slice(-3).join(' | ').slice(0, 400)}`,
  }
}

await main()
