// SPDX-License-Identifier: Apache-2.0
// The built package as an outside agent runs it (bin/gladoffice → dist/), not the sources:
// bundling changes how modules load, so these run the real chunks.
import { spawnSync } from 'node:child_process'
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  utimesSync,
  writeFileSync,
} from 'node:fs'
import { createRequire } from 'node:module'
import { basename, dirname, join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { brotliDecompressSync } from 'node:zlib'
import { beforeAll, describe, expect, it } from 'vitest'
import { readWav } from '@gladoffice/audio-core/wav'
import { assets } from '../build.mjs'
import { buildGuideLexicon } from '../guide-lexicon.mjs'
import { tempDir } from './helpers'

const here = resolve(__dirname, '..')
const bin = join(here, 'bin', 'gladoffice')
const dist = join(here, 'dist')
const tts = resolve(here, '../tts')

const cli = (args: string[], cwd: string, env = process.env) => {
  const r = spawnSync(process.execPath, [bin, ...args, '--json'], { cwd, env, encoding: 'utf8' })
  expect(r.status, r.stderr || r.stdout).toBe(0)
  return { status: r.status, json: JSON.parse(r.stdout) as Record<string, any>, stderr: r.stderr }
}

describe('the built package', () => {
  beforeAll(() => {
    // bin/gladoffice builds dist/ in a checkout when it is missing or stale
    const built = spawnSync(process.execPath, [bin, '--version'], { encoding: 'utf8' })
    expect(built.status, built.stderr).toBe(0)
  })

  it('searches the shipped guide and lexicon in Chinese', () => {
    const result = cli(['guide', 'search', '水印'], tempDir())
    expect(result.json.detail.matches).toContainEqual(
      expect.objectContaining({ domain: 'pdf', op: 'pdf_watermark_add' }),
    )
  })

  it('ships a current guide lexicon under 1 MiB without the template shards', async () => {
    const table = readFileSync(join(dist, 'guide-lexicon.json.br'))
    expect(table.length).toBeLessThan(1024 * 1024)
    expect(existsSync(join(dist, 'lexicon'))).toBe(false)
    const guide = pathToFileURL(join(dist, 'lazy-commands-guide-run.mjs')).href
    const { guideTermMatcher } = (await import(
      /* @vite-ignore */ guide
    )) as typeof import('../src/commands/guide-run')
    const current = JSON.stringify(await buildGuideLexicon(await guideTermMatcher()))
    expect(
      brotliDecompressSync(table).toString('utf8') === current,
      'rebuild the CLI to refresh its guide lexicon',
    ).toBe(true)
  })

  it('loads no CommonJS-only chunk with import(), whose named exports would be missing', () => {
    const { outputs } = JSON.parse(readFileSync(join(dist, 'build-meta.json'), 'utf8')) as {
      outputs: Record<string, { exports: string[] }>
    }
    const chunks = Object.keys(outputs).map((path) => basename(path))
    const cjsOnly = Object.entries(outputs)
      .filter(([, { exports }]) => exports.join() === 'default')
      .map(([path]) => basename(path))
      // regenerator-runtime is imported only to set its global (pdf-text loadFontkit)
      .filter((n) =>
        /export default require_(?!runtime\()\w+\(\)/.test(readFileSync(join(dist, n), 'utf8')),
      )
    const dynamic = chunks.flatMap((n) => {
      const text = readFileSync(join(dist, n), 'utf8')
      return cjsOnly.filter((c) => text.includes(`import("./${c}")`)).map((c) => `${n} → ${c}`)
    })
    expect(dynamic).toEqual([])
  })

  it('the bundle carries no TypeScript compiler and no OpenCC', () => {
    // docs/spec/architecture.md, The gladoffice npm package: tools/zh-tw.mjs is a build tool
    const meta = JSON.parse(readFileSync(join(dist, 'build-meta.json'), 'utf8')) as {
      inputs: Record<string, unknown>
    }
    const heavy = Object.keys(meta.inputs).filter((path) =>
      /node_modules\/(typescript|opencc-js)\//.test(path),
    )
    expect(heavy).toEqual([])
    for (const page of ['design-page.js', 'diagram-page.js'])
      expect(readFileSync(join(dist, page), 'utf8'), page).not.toMatch(/opencc|createSourceFile/)
  })

  it('the package carries nothing no command reads', () => {
    // docs/spec/architecture.md, The gladoffice npm package
    const { inputs } = JSON.parse(readFileSync(join(dist, 'build-meta.json'), 'utf8')) as {
      inputs: Record<string, { bytes: number }>
    }
    const big = (pattern: RegExp) =>
      Object.entries(inputs)
        .filter(([path, { bytes }]) => pattern.test(path) && bytes > 1000)
        .map(([path]) => path)
    // the editors' dictionaries: the CLI speaks English
    expect(
      big(
        /(docs-core\/src\/i18n\/(ai|app|editor|ribbon|table)|apps\/svg\/src\/i18n)\/(?!en\.)[a-z]{2}(-TW)?\.ts$/,
      ),
    ).toEqual([])
    expect(big(/node_modules\/(node-fetch|lucide\/dist\/cjs)\//)).toEqual([])
    // downloaded when a text needs it (rare-han-pin.ts)
    expect((assets() as string[][]).filter(([, to]) => /rare/i.test(to!))).toEqual([])
    expect(readdirSync(dist).filter((name) => name.endsWith('.map'))).toEqual([])
  })

  it('npm packs both skills and the guide lexicon without shards', () => {
    const repo = resolve(here, '../..')
    // every file of each skill folder: the gladoffice skill's reference files too
    const files = ['gladoffice', 'gladoffice-design'].flatMap((skill) =>
      readdirSync(join(repo, 'skills', skill)).map((name) => `${skill}/${name}`),
    )
    expect(files).toContain('gladoffice/docs.md')
    for (const file of files) {
      expect(readFileSync(join(dist, 'skills', file), 'utf8')).toBe(
        readFileSync(join(repo, 'skills', file), 'utf8'),
      )
    }
    // what npm would publish (prepack rebuilds dist/; skipped here, it was built above)
    const pack = spawnSync('npm', ['pack', '--dry-run', '--json', '--ignore-scripts'], {
      cwd: here,
      encoding: 'utf8',
      shell: process.platform === 'win32',
      maxBuffer: 64 * 1024 * 1024,
    })
    expect(pack.status, pack.stderr).toBe(0)
    // an array before npm 12, an object keyed by package name since
    type Packed = { files: Array<{ path: string }> }
    const out = JSON.parse(pack.stdout) as Packed[] | Record<string, Packed>
    const packed = (Array.isArray(out) ? out : Object.values(out))[0]!.files.map((f) => f.path)
    for (const file of files) expect(packed).toContain(`dist/skills/${file}`)
    expect(packed).toContain('dist/guide-lexicon.json.br')
    expect(packed.filter((file) => file.startsWith('dist/lexicon/'))).toEqual([])
  }, 120_000)

  it('the bundle carries the website runtimes its HTML export writes, as scripts', () => {
    // docs/spec/fly-through.md, 5: the CLI answers the export page's runtime addresses from here
    const runtimes = join(dist, 'site-runtimes')
    const names = readdirSync(runtimes).sort()
    expect(names).toEqual(
      ['canvas', 'fixed', 'layers', 'model', 'road', 'space-3d', 'space', 'strip', 'viewer'].map(
        (name) => `${name}.js`,
      ),
    )
    for (const name of names) {
      const text = readFileSync(join(runtimes, name), 'utf8')
      expect(text.slice(0, 15), name).not.toMatch(/^<!doctype/i)
      // the smallest is 15 KB; the export page the browser would answer for a missing file is 62 bytes
      expect(text.length, name).toBeGreaterThan(10_000)
    }
  })

  it("the bundle carries onnxruntime's WebAssembly runtime beside its chunks", () => {
    const require = createRequire(join(tts, 'package.json'))
    for (const name of ['ort-wasm-simd-threaded.mjs', 'ort-wasm-simd-threaded.wasm']) {
      const source = readFileSync(require.resolve(`onnxruntime-web/${name}`))
      expect(readFileSync(join(dist, name)).equals(source), name).toBe(true)
    }
    expect(readFileSync(join(dist, 'THIRD-PARTY-LICENSES.txt'), 'utf8')).toContain(
      'onnxruntime-web@1.31.1',
    )
  })

  it.skipIf(!existsSync(join(tts, 'files/model.onnx')))(
    'the built bundle speaks with the real model',
    () => {
      const dir = tempDir()
      const env = { ...process.env }
      delete env.GLADOFFICE_TTS_DIR
      const hello = cli(['tts', '--text', 'Hello there.', '--out', 'hello.wav'], dir, env)
      expect(hello.json.status).toBe('ok')
      const wav = readWav(readFileSync(join(dir, 'hello.wav')))
      expect(wav.sampleRate).toBe(24000)
      expect(wav.channels[0]!.length).toBeGreaterThan(0)

      const words = 'One. Two. Three. Four. Five. Six. Seven. Eight. Nine. Ten. Eleven. Twelve.'
      const ops = words.split(' ').map((text) => ({ op: 'tts', text }))
      writeFileSync(join(dir, 'ops.json'), JSON.stringify(ops))
      const batch = cli(['audio', 'apply', 'hello.wav', '--ops', 'ops.json', '--quiet'], dir, {
        ...env,
        GLADOFFICE_TTS_DIR: join(tts, 'files'),
      })
      expect(batch.json).toMatchObject({ status: 'ok', detail: { counts: { tts: 12 } } })
    },
    300_000,
  )

  it('the bundle carries the English style data: style_prompt works without a checkout', () => {
    const [hash] = readdirSync(join(dist, 'stylepick'))
    expect(readdirSync(join(dist, 'stylepick', hash!, 'prompt'))).toEqual(['en'])
    expect(readdirSync(join(dist, 'stylepick', hash!, 'brief'))).toEqual(['en'])
    // the numeric prompt fields, once for every language (stylepick.md 8.1, Prompt fields)
    expect(readdirSync(join(dist, 'stylepick', hash!, 'fields'))).toHaveLength(32)
    const r = cli(['guide', 'style', 'woodcut', '--prompt'], tempDir())
    expect(r.json.status, JSON.stringify(r.json)).toBe('ok')
    expect(r.json.summary).toContain('## Palette')
    // a style with fields prints its shares (an AI prompt has no check list)
    const memphis = cli(['guide', 'style', 'memphis', '--prompt'], tempDir())
    expect(memphis.json.summary).toContain('page ground (about 45 %)')
  })

  it('the launcher rebuilds when the bundled sample names or the office page script change', () => {
    // the launcher in a copy of the checkout's layout whose build.mjs only records that it ran:
    // a source newer than dist/ must start it, a source as old must not
    for (const source of [
      'apps/svg/samples/translations/fr.json',
      'packages/cli/office-page.mjs',
    ]) {
      const repo = tempDir()
      const cli = join(repo, 'packages', 'cli')
      mkdirSync(join(cli, 'bin'), { recursive: true })
      mkdirSync(join(cli, 'dist'), { recursive: true })
      copyFileSync(bin, join(cli, 'bin', 'gladoffice'))
      writeFileSync(
        join(cli, 'build.mjs'),
        "import { writeFileSync } from 'node:fs'\n" +
          "writeFileSync(new URL('./built', import.meta.url), 'yes')\n",
      )
      const bundle = join(cli, 'dist', 'gladoffice.mjs')
      writeFileSync(bundle, 'export function main() {}\n')
      // the build writes it last: its time is the build's
      const meta = join(cli, 'dist', 'build-meta.json')
      writeFileSync(meta, '{}')
      mkdirSync(dirname(join(repo, source)), { recursive: true })
      writeFileSync(join(repo, source), '{}')
      const launch = () =>
        spawnSync(process.execPath, [join(cli, 'bin', 'gladoffice')], { encoding: 'utf8' })
      const old = new Date(Date.now() - 60_000)
      utimesSync(join(repo, source), old, old)
      expect(launch().status, source).toBe(0)
      expect(existsSync(join(cli, 'built')), source).toBe(false)
      utimesSync(join(repo, source), new Date(), new Date())
      utimesSync(meta, old, old)
      const r = launch()
      expect(r.status, r.stderr).toBe(0)
      expect(existsSync(join(cli, 'built')), source).toBe(true)
    }
  })

  it("names a built-in SVG sample in the reader's language from the built dist", () => {
    // the samples' translations are bundled data, not a Vite glob the bundle empties
    const env = {
      ...process.env,
      GLADOFFICE_AUDIT_LOG: 'off',
      GLADOFFICE_SVG_LIBRARY: join(here, 'tests', 'fixtures', 'svg-library'),
    }
    const r = cli(
      ['svg', 'assets', 'bouncing', 'ball', '--lang', 'fr', '--limit', '1'],
      tempDir(),
      env,
    )
    expect(r.json.detail.assets[0]).toMatchObject({
      id: 'svg-bouncing-ball',
      name: 'Balle rebondissante',
    })
  })

  it('renders a score PDF from the built dist', () => {
    const dir = tempDir()
    const created = cli(['music', 'create', '--out', 'song.gladmusic', '--title', 'Dist'], dir)
    expect(created.json.status, JSON.stringify(created.json)).toBe('ok')
    const pdf = cli(
      ['music', 'render', 'song.gladmusic', '--format', 'pdf', '--out', 'song.pdf'],
      dir,
    )
    expect(pdf.json, pdf.stderr).toMatchObject({
      status: 'ok',
      detail: { format: 'pdf', pages: 1 },
    })
    expect(readFileSync(join(dir, 'song.pdf')).subarray(0, 5).toString()).toBe('%PDF-')
    const svg = cli(
      ['music', 'render', 'song.gladmusic', '--format', 'svg', '--out', 'song.svg'],
      dir,
    )
    expect(svg.json.status).toBe('ok')
    expect(readFileSync(join(dir, 'song.svg'), 'utf8')).toContain('<svg')
  }, 120_000)
})
