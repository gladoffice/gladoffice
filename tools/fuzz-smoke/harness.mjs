// SPDX-License-Identifier: Apache-2.0
/** What the smoke run and the campaign share (README.md): the bundle, the made seeds, the random numbers. */
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { readFileSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { strToU8, zipSync } from 'fflate'

export const REPO = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
export const SEED_SCORE = 'packages/music-library/library/pieces/game-jingles-07.gladmusic'

/** The harness and the engines it opens, as one ESM bundle Node starts in a fraction of a second. */
export async function bundleHarness(work) {
  // esbuild is the CLI's own build tool
  const { build } = createRequire(join(REPO, 'packages/cli/package.json'))('esbuild')
  const outdir = join(work, 'build')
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

export async function makeGeneratedSeeds(harness, work) {
  const rows = ['Name,Amount,Date,Note']
  for (let i = 1; i <= 40; i++)
    rows.push(`Item ${i},${i * 3.5},2026-01-${(i % 28) + 1},"say ""hi"", ok"`)
  writeFileSync(join(work, 'seed.csv'), `${rows.join('\r\n')}\r\n`)
  // a small zip of a few files for the archive viewer
  writeFileSync(
    join(work, 'seed.zip'),
    zipSync({ 'a.txt': strToU8('hello'), 'dir/b.csv': strToU8(rows.join('\n')) }),
  )
  // an uncompressed 4 x 2 TGA (the repository has none)
  const tga = new Uint8Array(18 + 4 * 2 * 3)
  tga.set([0, 0, 2, 0, 0, 0, 0, 0, 0, 0, 0, 0, 4, 0, 2, 0, 24, 0])
  for (let i = 18; i < tga.length; i++) tga[i] = (i * 37) & 255
  writeFileSync(join(work, 'seed.tga'), tga)
  // a binary STL of one triangle
  const stl = new Uint8Array(84 + 50)
  new DataView(stl.buffer).setUint32(80, 1, true)
  const tri = new DataView(stl.buffer, 84)
  ;[0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 0].forEach((v, i) => tri.setFloat32(i * 4, v, true))
  writeFileSync(join(work, 'seed.stl'), stl)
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
  writeFileSync(join(work, 'seed.json'), lottie)
  writeFileSync(
    join(work, 'seed.lottie'),
    zipSync({
      'manifest.json': strToU8('{"animations":[{"id":"a"}]}'),
      'animations/a.json': strToU8(lottie),
    }),
  )
  // the HyperFrames sample as a zip
  writeFileSync(
    join(work, 'seed-hf.zip'),
    zipSync({ 'index.html': readFileSync(join(REPO, 'fixtures/hyperframes/harbour-title.html')) }),
  )
  const music = join(REPO, SEED_SCORE)
  for (const [kind, ...rest] of [
    ['seed-glad', join(work, 'seed.glad')],
    ['seed-midi', music, join(work, 'seed.mid')],
  ]) {
    const child = spawn(process.execPath, [harness, kind, ...rest], {
      env: { ...process.env, FUZZ_REPO: REPO },
      stdio: 'inherit',
    })
    const [code] = await once(child, 'exit')
    if (code !== 0) throw new Error(`could not make ${kind}`)
  }
}

export function rng(seed) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

export function hash(text) {
  let h = 2166136261
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619)
  return h >>> 0
}

export function rssOf(pid) {
  try {
    const status = readFileSync(`/proc/${pid}/status`, 'utf8')
    const kb = /VmRSS:\s+(\d+)/.exec(status)
    return kb ? Number(kb[1]) * 1024 : 0
  } catch {
    return 0
  }
}
