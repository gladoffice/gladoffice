// SPDX-License-Identifier: Apache-2.0
// The built package as an outside agent runs it (bin/gladoffice → dist/), not the sources:
// bundling changes how modules load, so these run the real chunks.
import { spawnSync } from 'node:child_process'
import { readdirSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { beforeAll, describe, expect, it } from 'vitest'
import { tempDir } from './helpers'

const here = resolve(__dirname, '..')
const bin = join(here, 'bin', 'gladoffice')
const dist = join(here, 'dist')

const cli = (args: string[], cwd: string) => {
  const r = spawnSync(process.execPath, [bin, ...args, '--json'], { cwd, encoding: 'utf8' })
  return { status: r.status, json: JSON.parse(r.stdout) as Record<string, any>, stderr: r.stderr }
}

describe('the built package', () => {
  beforeAll(() => {
    // bin/gladoffice builds dist/ in a checkout when it is missing or stale
    const built = spawnSync(process.execPath, [bin, '--version'], { encoding: 'utf8' })
    expect(built.status, built.stderr).toBe(0)
  })

  it('loads no CommonJS-only chunk with import(), whose named exports would be missing', () => {
    const chunks = readdirSync(dist).filter((n) => n.endsWith('.mjs'))
    const cjsOnly = chunks.filter((n) => {
      const text = readFileSync(join(dist, n), 'utf8')
      return /^export default require_\w+\(\);?$/m.test(text) && !/^export \{/m.test(text)
    })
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

  it('the bundle ships both skills', () => {
    const repo = resolve(here, '../..')
    const files = [
      'gladoffice/SKILL.md',
      'gladoffice-design/SKILL.md',
      'gladoffice-design/guide.md',
    ]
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
  }, 120_000)

  it('the bundle carries the English style data: style_prompt works without a checkout', () => {
    const [hash] = readdirSync(join(dist, 'stylepick'))
    expect(readdirSync(join(dist, 'stylepick', hash!, 'prompt'))).toEqual(['en'])
    expect(readdirSync(join(dist, 'stylepick', hash!, 'brief'))).toEqual(['en'])
    const r = cli(['guide', 'style', 'woodcut', '--prompt'], tempDir())
    expect(r.json.status, JSON.stringify(r.json)).toBe('ok')
    expect(r.json.summary).toContain('## Palette')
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
