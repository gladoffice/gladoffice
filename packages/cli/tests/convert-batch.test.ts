// SPDX-License-Identifier: Apache-2.0
// `gladoffice convert` on several files (docs/spec/conversions.md, Batch convert in the CLI and MCP).
import { copyFileSync, existsSync, linkSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { expandGlob } from '../src/commands/convert-batch'
import { run, tempDir } from './helpers'

const MATRIX = resolve(__dirname, '../../../e2e/fixtures/conversion-matrix')

function folder(files: Record<string, string>): string {
  const dir = tempDir()
  for (const [name, text] of Object.entries(files)) {
    mkdirSync(join(dir, name, '..'), { recursive: true })
    writeFileSync(join(dir, name), text)
  }
  return dir
}

describe('convert on several files', () => {
  it('convert takes several paths and globs into an out folder', async () => {
    const dir = folder({
      'a.md': '# A\n',
      'b.md': '# B\n',
      'notes/c.md': '# C\n',
      'notes/deep/d.markdown': '# D\n',
      'skip.txt': 'not matched',
    })
    expect(
      expandGlob('**/*.md', dir).map((p) => p.slice(dir.length + 1).replaceAll('\\', '/')),
    ).toEqual(['a.md', 'b.md', 'notes/c.md'])
    const r = await run(
      [
        'convert',
        '*.md',
        'notes/**/*.m?rkdown',
        'notes/c.md',
        '--to',
        'html',
        '--out',
        'out',
        '--json',
      ],
      { cwd: dir },
    )
    expect(r.code, r.stdout).toBe(0)
    const { detail } = r.json()
    expect(detail.skipped).toEqual([])
    expect(
      detail.converted.map((c: { output: string }) =>
        c.output.slice(dir.length + 1).replaceAll('\\', '/'),
      ),
    ).toEqual(['out/a.html', 'out/b.html', 'out/d.html', 'out/c.html'])
    expect(readFileSync(join(dir, 'out', 'a.html'), 'utf8')).toContain('<h1')
  }, 180_000)

  it("--to per category picks each file's target", async () => {
    const dir = folder({ 'a.md': '# A\n', 'data.csv': 'x,y\n1,2\n', 'cal.ics': '' })
    const r = await run(
      [
        'convert',
        'a.md',
        'data.csv',
        '--to',
        'code=html',
        '--to',
        'sheets=xlsx',
        '--out',
        'out',
        '--json',
      ],
      { cwd: dir },
    )
    expect(r.code, r.stdout).toBe(0)
    expect(existsSync(join(dir, 'out', 'a.html'))).toBe(true)
    expect(existsSync(join(dir, 'out', 'data.xlsx'))).toBe(true)
    // a comma list in one --to; a category with no target is skipped
    const s = await run(
      ['convert', 'a.md', 'cal.ics', '--to', 'code=html,sheets=xlsx', '--out', 'two', '--json'],
      {
        cwd: dir,
      },
    )
    expect(s.code, s.stdout).toBe(0)
    expect(s.json().detail.skipped).toEqual([
      expect.objectContaining({
        code: 'unsupported',
        message: 'no --to for its category calendar',
      }),
    ])
    const bad = await run(['convert', 'a.md', '--to', 'novel=pdf', '--out', 'x', '--json'], {
      cwd: dir,
    })
    expect(bad.code).toBe(1)
    expect(bad.json().code).toBe('invalid_argument')
  }, 180_000)

  it('a file with no route is skipped with its reason and the others convert', async () => {
    const dir = folder({ 'a.md': '# A\n', 'b.txt': 'plain', 'c.bin': '\u0000' })
    const r = await run(
      ['convert', 'a.md', 'b.txt', 'c.bin', 'missing.md', '--to', 'html', '--out', 'out', '--json'],
      {
        cwd: dir,
      },
    )
    expect(r.code, r.stdout).toBe(0)
    const { detail, warnings } = r.json()
    expect(detail.converted).toHaveLength(1)
    const reasons = Object.fromEntries(
      detail.skipped.map((s: { input: string; message: string }) => [
        s.input.split(/[\\/]/).pop(),
        s.message,
      ]),
    )
    expect(reasons['b.txt']).toBe('cannot convert .txt to .html')
    // no kind opens it, but `--to html` names a format for all: the route says no
    expect(reasons['c.bin']).toBe('cannot convert .bin to .html')
    expect(reasons['missing.md']).toMatch(/file not found/)
    expect(warnings).toContainEqual(expect.objectContaining({ code: 'files_skipped' }))
    // nothing converted: the refusal's own code and reason
    const none = await run(
      ['convert', 'b.txt', 'b.txt', '--to', 'html', '--out', 'out2', '--json'],
      { cwd: dir },
    )
    expect(none.code).toBe(1)
    expect(none.json().code).toBe('unsupported')
    // several files need an --out folder
    const noOut = await run(['convert', 'a.md', 'b.txt', '--to', 'html', '--json'], { cwd: dir })
    expect(noOut.code).toBe(1)
    expect(noOut.json().code).toBe('missing_argument')
  }, 180_000)

  it('an output never replaces an input of the batch', async () => {
    const dir = folder({ 'a.md': '# A\n', 'a.html': '<p>mine</p>' })
    const r = await run(
      ['convert', 'a.md', 'a.html', '--to', 'html', '--out', '.', '--force', '--json'],
      { cwd: dir },
    )
    expect(r.code, r.stdout).toBe(0)
    const outputs = r
      .json()
      .detail.converted.map((c: { output: string }) => c.output.split(/[\\/]/).pop())
    expect(outputs).not.toContain('a.html')
    expect(outputs).toContain('a-2.html')
    expect(readFileSync(join(dir, 'a.html'), 'utf8')).toBe('<p>mine</p>')
  }, 180_000)

  it('one input keeps the single-file behaviour', async () => {
    const dir = folder({ 'a.md': '# A\n' })
    const r = await run(['convert', 'a.md', '--to', 'html', '--json'], { cwd: dir })
    expect(r.code, r.stdout).toBe(0)
    expect(r.json().summary).toBe('converted a.md → a.html')
    expect(existsSync(join(dir, 'a.html'))).toBe(true)
    // a file --out names the file; an existing folder takes it in
    const f = await run(['convert', 'a.md', '--to', 'html', '--out', 'named.html', '--json'], {
      cwd: dir,
    })
    expect(f.code, f.stdout).toBe(0)
    expect(existsSync(join(dir, 'named.html'))).toBe(true)
    mkdirSync(join(dir, 'into'))
    const d = await run(['convert', 'a.md', '--to', 'html', '--out', 'into', '--json'], {
      cwd: dir,
    })
    expect(d.code, d.stdout).toBe(0)
    expect(existsSync(join(dir, 'into', 'a.html'))).toBe(true)
  }, 180_000)

  it("--force writes a PDF's numbered pages over no input, through a link neither", async () => {
    const dir = tempDir()
    copyFileSync(join(MATRIX, 'matrix.pdf'), join(dir, 'a.pdf'))
    const picture = readFileSync(join(MATRIX, 'pic.png'))
    for (const name of ['a-01.png', 'b.png']) writeFileSync(join(dir, name), picture)
    const batch = ['convert', 'a.pdf', 'a-01.png', '--to', 'png', '--out', '.', '--force', '--json']
    const r = await run(batch, { cwd: dir })
    expect(r.code, r.stdout + r.stderr).toBe(0)
    expect(readFileSync(join(dir, 'a-01.png')).equals(picture)).toBe(true)
    expect(existsSync(join(dir, 'a-2-01.png'))).toBe(true)

    mkdirSync(join(dir, 'out'))
    linkSync(join(dir, 'b.png'), join(dir, 'out/a-01.png'))
    const linked = ['convert', 'a.pdf', 'b.png', '--to', 'png', '--out', 'out', '--force']
    expect((await run(linked, { cwd: dir })).code).toBe(0)
    expect(readFileSync(join(dir, 'out/a-01.png')).equals(picture)).toBe(true)
  }, 60_000)

  it('an animated GIF converted to PNG says that one picture of it is left', async () => {
    const dir = tempDir()
    copyFileSync(join(MATRIX, 'viewers/anim.gif'), join(dir, 'a.gif'))
    const r = await run(['convert', 'a.gif', '--to', 'png', '--json'], { cwd: dir })
    expect(r.json().warnings).toMatchObject([{ code: 'animation_not_opened' }])
  }, 60_000)
})
