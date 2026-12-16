// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import {
  existsSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { auditLogPath } from '../src/audit'
import { redactArgv } from '../src/cli'
import { allowedRoots, realizedPath } from '../src/fs'
import { readGladFile, run, tempDir } from './helpers'

const env = (over: Record<string, string>) => ({
  ...process.env,
  GLADOFFICE_AUDIT_LOG: 'off',
  ...over,
})

describe('GLADOFFICE_ALLOWED_ROOTS', () => {
  it('is unrestricted when unset and blank', () => {
    expect(allowedRoots({})).toBeNull()
    expect(allowedRoots({ GLADOFFICE_ALLOWED_ROOTS: '  ' })).toBeNull()
  })

  it('refuses inputs and outputs outside the roots (exit 2, roots in detail)', async () => {
    const inside = tempDir()
    const outside = tempDir()
    const csv = join(outside, 'a.csv')
    writeFileSync(csv, 'x,y\n1,2\n')
    const e = env({ GLADOFFICE_ALLOWED_ROOTS: inside })
    const read = await run(['info', csv, '--json'], { env: e })
    expect(read.code).toBe(2)
    expect(read.json().message).toContain('refusing to read')
    expect(read.json().detail.allowed_roots).toEqual([realizedPath(inside)])

    writeFileSync(join(inside, 'b.csv'), 'x,y\n1,2\n')
    const write = await run(
      [
        'convert',
        join(inside, 'b.csv'),
        '--to',
        'xlsx',
        '--out',
        join(outside, 'b.xlsx'),
        '--json',
      ],
      { env: e },
    )
    expect(write.code).toBe(2)
    expect(write.json().message).toContain('refusing to write')
    expect(existsSync(join(outside, 'b.xlsx'))).toBe(false)

    const ok = await run(
      [
        'convert',
        join(inside, 'b.csv'),
        '--to',
        'xlsx',
        '--out',
        join(inside, 'sub/b.xlsx'),
        '--json',
      ],
      { env: e },
    )
    expect(ok.code).toBe(0)
    expect(existsSync(join(inside, 'sub/b.xlsx'))).toBe(true)
  })

  it.skipIf(process.platform === 'win32')('follows symlinks before comparing', async () => {
    const inside = tempDir()
    const outside = tempDir()
    writeFileSync(join(outside, 'real.csv'), 'x\n1\n')
    symlinkSync(join(outside, 'real.csv'), join(inside, 'link.csv'))
    mkdirSync(join(inside, 'escape-dir'))
    symlinkSync(outside, join(inside, 'escape'), 'dir')
    const e = env({ GLADOFFICE_ALLOWED_ROOTS: inside })
    expect((await run(['info', join(inside, 'link.csv'), '--json'], { env: e })).code).toBe(2)
    writeFileSync(join(inside, 'b.csv'), 'x\n1\n')
    const viaLink = await run(
      [
        'convert',
        join(inside, 'b.csv'),
        '--to',
        'xlsx',
        '--out',
        join(inside, 'escape/new/b.xlsx'),
      ],
      { env: e },
    )
    expect(viaLink.code).toBe(2)
    expect(realizedPath(join(inside, 'escape/new/b.xlsx'))).toBe(
      join(realizedPath(outside), 'new/b.xlsx'),
    )
  })

  it('a write to a symlink writes its target and keeps the link', async () => {
    const inside = tempDir()
    const outside = tempDir()
    writeFileSync(join(inside, 'b.csv'), 'x\n1\n')
    writeFileSync(join(inside, 'target.xlsx'), 'old')
    symlinkSync(join(inside, 'target.xlsx'), join(outside, 'link.xlsx'))
    const e = env({ GLADOFFICE_ALLOWED_ROOTS: inside })
    const out = join(outside, 'link.xlsx')
    const done = await run(
      ['convert', join(inside, 'b.csv'), '--to', 'xlsx', '--out', out, '--force'],
      { env: e },
    )
    expect(done.code, done.stderr).toBe(0)
    expect(lstatSync(out).isSymbolicLink()).toBe(true)
    expect(readFileSync(join(inside, 'target.xlsx')).subarray(0, 2).toString()).toBe('PK')
    expect(readdirSync(outside)).toEqual(['link.xlsx'])
  })

  it('keeps names that merely start with ".." inside the root', async () => {
    const inside = tempDir()
    mkdirSync(join(inside, '..hidden'))
    writeFileSync(join(inside, '..hidden', 'a.csv'), 'x\n1\n')
    const e = env({ GLADOFFICE_ALLOWED_ROOTS: inside })
    expect(
      (await run(['info', join(inside, '..hidden', 'a.csv'), '--json'], { env: e })).code,
    ).toBe(0)
  })

  it("a template file's images outside the allowed roots are refused", async () => {
    const root = tempDir()
    const inside = join(root, 'templates')
    const library = join(__dirname, '../../templates')
    const id = 'mobile-app-halfmile-dawn-run-summary-g2006'
    const image = 'halfmile-dawn-run-summary-route-map.svg'
    mkdirSync(inside)
    mkdirSync(join(root, 'assets/img'), { recursive: true })
    writeFileSync(join(inside, 't.json'), readFileSync(join(library, 'templates', `${id}.json`)))
    writeFileSync(join(root, 'assets/img', image), readFileSync(join(library, 'assets/img', image)))
    const create = (e: NodeJS.ProcessEnv, out: string) =>
      run(['design', 'create', '--template', join(inside, 't.json'), '--out', out, '--json'], {
        env: e,
      })
    const refused = await create(env({ GLADOFFICE_ALLOWED_ROOTS: inside }), join(inside, 'a.glad'))
    expect(refused.code).toBe(2)
    expect(refused.json().message).toContain('refusing to read')
    expect(existsSync(join(inside, 'a.glad'))).toBe(false)
    const ok = await create(env({ GLADOFFICE_ALLOWED_ROOTS: root }), join(inside, 'b.glad'))
    expect(ok.code, ok.stdout).toBe(0)
    expect(JSON.stringify(await readGladFile(join(inside, 'b.glad')))).toContain(
      'data:image/svg+xml',
    )
  })

  it('applies to image files referenced from slide ops', async () => {
    // a picture outside the roots is never read: it answers like a missing file
    // (docs/spec/ai.md, path checks before probing; tests/roots-probe.test.ts)
    const inside = tempDir()
    const outside = tempDir()
    writeFileSync(join(outside, 'pic.png'), Buffer.from('89504e470d0a1a0a', 'hex'))
    const e = env({ GLADOFFICE_ALLOWED_ROOTS: inside })
    const create = async (picture: string) => {
      const ops = join(inside, 'ops.json')
      const offset = { x: 0, y: 0, cx: 914400, cy: 914400 }
      writeFileSync(
        ops,
        JSON.stringify([{ op: 'addPicture', target: { slide: 0 }, bytes: picture, offset }]),
      )
      return run(
        ['create', '--type', 'pptx', '--ops', ops, '--out', join(inside, 'deck.pptx'), '--json'],
        { env: e },
      )
    }
    const there = await create(join(outside, 'pic.png'))
    const missing = await create(join(outside, 'missing.png'))
    expect(there.code).not.toBe(0)
    expect(there.code).toBe(missing.code)
    expect(there.json().message.replace('pic.png', 'missing.png')).toBe(missing.json().message)
    expect(existsSync(join(inside, 'deck.pptx'))).toBe(false)
  })

  it('does not create the output folder on a dry run', async () => {
    const dir = tempDir()
    const table = join(dir, 't.json')
    writeFileSync(
      table,
      JSON.stringify([
        ['a', 'b'],
        [1, 2],
      ]),
    )
    const xlsx = join(dir, 't.xlsx')
    expect(
      (await run(['create', '--type', 'xlsx', '--from', table, '--out', xlsx], { env: env({}) }))
        .code,
    ).toBe(0)
    const ops = join(dir, 'ops.json')
    writeFileSync(ops, JSON.stringify([{ op: 'setRange', range: 'A1', values: [['z']] }]))
    const r = await run(
      [
        'sheet',
        'apply',
        xlsx,
        '--ops',
        ops,
        '--dry-run',
        '--out',
        join(dir, 'new-dir/out.xlsx'),
        '--json',
      ],
      { env: env({}) },
    )
    expect(r.code).toBe(0)
    expect(existsSync(join(dir, 'new-dir'))).toBe(false)
  })

  it('accepts several roots separated by the platform delimiter', async () => {
    const a = tempDir()
    const b = tempDir()
    writeFileSync(join(b, 'a.csv'), 'x\n1\n')
    const e = env({
      GLADOFFICE_ALLOWED_ROOTS: [a, b].join(process.platform === 'win32' ? ';' : ':'),
    })
    expect((await run(['info', join(b, 'a.csv'), '--json'], { env: e })).code).toBe(0)
  })
})

describe('audit log', () => {
  it('redacts secret flag values in both spellings', () => {
    expect(redactArgv(['convert', 'a.pdf', '--password', 'hunter2', '--to', 'docx'])).toEqual([
      'convert',
      'a.pdf',
      '--password',
      '***',
      '--to',
      'docx',
    ])
    expect(redactArgv(['info', 'a.pdf', '--password=hunter2'])).toEqual([
      'info',
      'a.pdf',
      '--password=***',
    ])
    expect(redactArgv(['info', 'a.pdf', '--password'])).toEqual(['info', 'a.pdf', '--password'])
  })

  it('defaults under the gladoffice config folder and honours GLADOFFICE_AUDIT_LOG', () => {
    expect(auditLogPath({ GLADOFFICE_CONFIG_DIR: join('cfg', 'gladoffice') })).toBe(
      join('cfg', 'gladoffice', 'cli-audit.jsonl'),
    )
    expect(auditLogPath({ HOME: join('home', 'u') })).toMatch(
      /[\\/]gladoffice[\\/]cli-audit\.jsonl$/,
    )
    expect(auditLogPath({ GLADOFFICE_AUDIT_LOG: 'off' })).toBeNull()
    expect(auditLogPath({ GLADOFFICE_AUDIT_LOG: '/x/y.jsonl' })).toBe('/x/y.jsonl')
  })

  it('appends one line per executed command, success or failure', async () => {
    const dir = tempDir()
    const log = join(dir, 'nested/audit.jsonl')
    const csv = join(dir, 'a.csv')
    writeFileSync(csv, 'x,y\n1,2\n')
    const e = { ...process.env, GLADOFFICE_AUDIT_LOG: log }
    expect((await run(['info', csv, '--json'], { env: e })).code).toBe(0)
    expect((await run(['convert', csv, '--to', 'xlsx', '--json'], { env: e })).code).toBe(0)
    expect((await run(['info', join(dir, 'missing.csv'), '--json'], { env: e })).code).toBe(2)
    expect((await run(['help', 'info'], { env: e })).code).toBe(0)
    const lines = readFileSync(log, 'utf-8')
      .trim()
      .split('\n')
      .map((l) => JSON.parse(l))
    expect(lines).toHaveLength(3)
    expect(lines[0]).toMatchObject({
      command: 'info',
      status: 'ok',
      code: 0,
      argv: ['info', csv, '--json'],
    })
    expect(lines[1]).toMatchObject({
      command: 'convert',
      status: 'ok',
      output_path: join(dir, 'a.xlsx'),
    })
    expect(lines[2]).toMatchObject({ command: 'info', status: 'error', code: 2 })
    expect(typeof lines[0].ts).toBe('string')
    expect(typeof lines[0].ms).toBe('number')
  })
})
