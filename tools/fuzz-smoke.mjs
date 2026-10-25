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
}
/** The part of each zip format that its parser reads first and most. */
const MAIN_PART = {
  docx: /^word\/document\.xml$/,
  xlsx: /^xl\/worksheets\/sheet1\.xml$/,
  pptx: /^ppt\/slides\/slide1\.xml$/,
  musicxml: /^(?!META-INF\/).*\.(xml|musicxml)$/,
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
    const m = /^--([\w-]+)(?:=(.*))?$/.exec(list[i])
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

  if (isZip(bytes)) out.push(...(await zipMutations(kind, bytes, random)))
  else if (kind === 'pdf') out.push(...(await pdfMutations()))
  else if (kind === 'md') out.push(...markdownMutations())
  else if (kind === 'html') out.push(...htmlMutations())
  else if (kind === 'csv') out.push(...csvMutations())
  else if (kind === 'glad' || kind === 'music') out.push(...jsonMutations(kind, bytes))
  else if (kind === 'musicxml' && ext !== '.mxl') out.push(...xmlTextMutations())
  else if (kind === 'midi') out.push(...midiMutations(bytes))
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

/** Entries of a zip's central directory with where their fields live. */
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
  const entry = entries.find((e) => e.name === entryName)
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
  const out = []
  out.push([`${kind}-deep-arrays`, text(`${'['.repeat(1000000)}${']'.repeat(1000000)}`)])
  const doc = JSON.parse(new TextDecoder().decode(bytes))
  if (kind === 'glad') {
    // groups nested 100,000 deep (written by hand: JSON.stringify cannot recurse that far)
    const leaf = { ...doc.pages[0].elements[0], id: 'leaf' }
    const depth = 100000
    const heads = []
    for (let i = depth - 1; i >= 0; i--)
      heads.push(
        `${JSON.stringify({ ...leaf, id: `g${i}`, type: 'group' }).slice(0, -1)},"children":[`,
      )
    const marker = '"__DEEP__"'
    const shell = JSON.stringify({ ...doc, pages: [{ ...doc.pages[0], elements: ['__DEEP__'] }] })
    const [before, after] = shell.split(marker)
    const deep = [before, ...heads, JSON.stringify(leaf), ']}'.repeat(depth), after].join('')
    out.push(['glad-deep-groups', text(deep)])
    out.push([
      'glad-many-pages',
      text(
        JSON.stringify({
          ...doc,
          pages: Array.from({ length: 50000 }, (_, i) => ({ ...doc.pages[0], id: `p${i}` })),
        }),
      ),
    ])
    out.push([
      'glad-wrong-types',
      text(
        JSON.stringify({
          ...doc,
          pages: [{ ...doc.pages[0], elements: [{ type: 'text', id: 1, width: 'x', runs: 5 }] }],
          size: { width: 1e308, height: -1 },
        }),
      ),
    ])
  } else {
    out.push(['music-wrong-types', text(JSON.stringify({ ...doc, tracks: 'x', tempo: -1e308 }))])
    const tracks = doc.tracks ?? []
    out.push([
      'music-many-tracks',
      text(JSON.stringify({ ...doc, tracks: Array.from({ length: 5000 }, () => tracks[0]) })),
    ])
  }
  return out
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
