// SPDX-License-Identifier: Apache-2.0
import { spawnSync } from 'node:child_process'
import * as fs from 'node:fs'
import { join } from 'node:path'
import { expect, it, vi } from 'vitest'
import { readInput, withWrites, writeOutput } from '../src/fs'
import { makeWorkbook, run, tempDir } from './helpers'

vi.mock('node:fs', async (original) => {
  const real = await original<typeof fs>()
  return {
    ...real,
    readFileSync: vi.fn(real.readFileSync),
    fsyncSync: vi.fn(real.fsyncSync),
    linkSync: vi.fn(real.linkSync),
    renameSync: vi.fn(real.renameSync),
    writeFileSync: vi.fn(real.writeFileSync),
  }
})

it('a locked CLI output keeps the original intact and explains how to save', async () => {
  const real = await vi.importActual<typeof fs>('node:fs')
  const dir = tempDir()
  const file = await makeWorkbook(dir)
  const original = real.readFileSync(file)
  const ops = join(dir, 'ops.json')
  real.writeFileSync(
    ops,
    JSON.stringify([{ op: 'setCell', sheet: 'Sales', address: 'B2', value: 9 }]),
  )
  const before = real.readdirSync(dir).sort()
  vi.mocked(fs.renameSync).mockImplementation(() => {
    throw Object.assign(new Error('locked rename'), { code: 'EPERM' })
  })
  vi.mocked(fs.writeFileSync).mockImplementation((path, data, options) => {
    if (path === file) {
      real.writeFileSync(file, 'partial')
      throw Object.assign(new Error('disk write failed'), { code: 'EIO' })
    }
    return real.writeFileSync(path, data, options)
  })
  try {
    const result = await run(['sheet', 'apply', file, '--ops', ops, '--json'])
    expect(result.code).not.toBe(0)
    expect(real.readFileSync(file).equals(original)).toBe(true)
    expect(real.readdirSync(dir).sort()).toEqual(before)
    expect(result.json().suggestion).toContain('--out')
    expect(result.json().suggestion).toContain('close')
  } finally {
    vi.mocked(fs.renameSync).mockImplementation(real.renameSync)
    vi.mocked(fs.writeFileSync).mockImplementation(real.writeFileSync)
  }
})

it('a file locked while it is compared with what was read is tried again', async () => {
  const real = await vi.importActual<typeof fs>('node:fs')
  const dir = tempDir()
  const file = join(dir, 'a.txt')
  real.writeFileSync(file, 'one')
  await withWrites(async () => {
    readInput(file)
    vi.mocked(fs.readFileSync).mockImplementationOnce(() => {
      throw Object.assign(new Error('locked read'), { code: 'EBUSY' })
    })
    writeOutput(file, 'two')
  })
  expect(real.readFileSync(file, 'utf8')).toBe('two')
})

it('an output is on the disk before it takes the name; a sync that fails leaves the old file', async () => {
  const real = await vi.importActual<typeof fs>('node:fs')
  const dir = tempDir()
  const file = join(dir, 'a.txt')
  real.writeFileSync(file, 'one')
  const fails = (code: string) =>
    vi.mocked(fs.fsyncSync).mockImplementationOnce(() => {
      expect(real.readFileSync(file, 'utf8')).toBe('one')
      throw Object.assign(new Error(code), { code })
    })
  fails('EIO')
  expect(() => writeOutput(file, 'two')).toThrow('EIO')
  expect(real.readFileSync(file, 'utf8')).toBe('one')
  expect(real.readdirSync(dir)).toEqual(['a.txt'])
  // a network share that knows no sync takes the save
  fails('EINVAL')
  writeOutput(file, 'two')
  expect(real.readFileSync(file, 'utf8')).toBe('two')
})

it('a new output on a volume without hard links appears whole, or not at all', async () => {
  const real = await vi.importActual<typeof fs>('node:fs')
  const dir = tempDir()
  const file = join(dir, 'a.txt')
  const exists = () => new Error('exists')
  vi.mocked(fs.linkSync).mockImplementation(() => {
    throw Object.assign(new Error('no links'), { code: 'EPERM' })
  })
  // what the name holds until the whole file takes it: nothing of the new document
  const before: string[] = []
  vi.mocked(fs.renameSync).mockImplementation((from, to) => {
    before.push(real.readFileSync(to, 'utf8'))
    real.renameSync(from, to)
  })
  try {
    writeOutput(file, 'one', exists)
    expect(before).toEqual([''])
    expect(real.readdirSync(dir)).toEqual(['a.txt'])
    expect(() => writeOutput(file, 'two', exists)).toThrow('exists')
    expect(real.readFileSync(file, 'utf8')).toBe('one')
    real.rmSync(file)
    vi.mocked(fs.renameSync).mockImplementation(() => {
      throw Object.assign(new Error('EIO'), { code: 'EIO' })
    })
    expect(() => writeOutput(file, 'three', exists)).toThrow('EIO')
    expect(real.readdirSync(dir)).toEqual([])
    // another program writes the file while a refused rename is tried again
    vi.mocked(fs.renameSync).mockImplementation((_, to) => {
      real.writeFileSync(to, 'theirs')
      throw Object.assign(new Error('EBUSY'), { code: 'EBUSY' })
    })
    expect(() => writeOutput(file, 'four', exists)).toThrow('exists')
    expect(real.readFileSync(file, 'utf8')).toBe('theirs')
    expect(real.readdirSync(dir)).toEqual(['a.txt'])
  } finally {
    vi.mocked(fs.linkSync).mockImplementation(real.linkSync)
    vi.mocked(fs.renameSync).mockImplementation(real.renameSync)
  }
})

it('sheet refuses a folder as a regular file', async () => {
  const dir = tempDir()
  const folder = join(dir, 'folder.xlsx')
  fs.mkdirSync(folder)
  const read = await run(['sheet', 'read', folder, '--json'])
  expect.soft(read.json()).toMatchObject({ code: 'invalid_file', exit_code: 2 })
  expect(read.code).toBe(2)
  const file = await makeWorkbook(dir)
  const ops = join(dir, 'ops.json')
  fs.writeFileSync(
    ops,
    JSON.stringify([{ op: 'setCell', sheet: 'Sales', address: 'B2', value: 9 }]),
  )
  const save = await run([
    'sheet',
    'apply',
    file,
    '--ops',
    ops,
    '--out',
    folder,
    '--force',
    '--json',
  ])
  expect(save.json()).toMatchObject({ code: 'not_writable', exit_code: 2 })
  expect(save.code).toBe(2)
  expect(fs.readdirSync(folder)).toEqual([])
})

it('a full disk leaves the workbook intact and reports the output path', async () => {
  const dir = tempDir()
  const file = await makeWorkbook(dir)
  const ops = join(dir, 'ops.json')
  fs.writeFileSync(
    ops,
    JSON.stringify([{ op: 'setCell', sheet: 'Sales', address: 'B2', value: 9 }]),
  )
  const original = fs.readFileSync(file)
  const before = fs.readdirSync(dir).sort()
  vi.mocked(fs.writeFileSync).mockImplementationOnce((fd) => {
    fs.writeSync(fd as number, 'partial')
    throw Object.assign(new Error('ENOSPC'), { code: 'ENOSPC' })
  })
  const save = await run(['sheet', 'apply', file, '--ops', ops, '--json'])
  expect(fs.readFileSync(file).equals(original)).toBe(true)
  expect(fs.readdirSync(dir).sort()).toEqual(before)
  expect(save.json()).toMatchObject({
    code: 'not_writable',
    exit_code: 2,
    message: expect.stringContaining(file),
  })
  expect(save.code).toBe(2)
})

const source = ['--import', 'tsx', '--input-type=module', '-e']
it.runIf(process.platform === 'linux')('a signal during a save leaves no temporary file', () => {
  const dir = tempDir()
  for (const signal of ['SIGINT', 'SIGTERM']) {
    const script = `
      import fs from 'node:fs'
      import { syncBuiltinESMExports } from 'node:module'
      import { writeOutput } from './src/fs.ts'
      const sync = fs.fsyncSync
      fs.fsyncSync = fd => { sync(fd); process.kill(process.pid, '${signal}') }
      syncBuiltinESMExports()
      writeOutput(process.argv[1], 'saved')
    `
    const child = spawnSync(process.execPath, [...source, script, join(dir, 'a.txt')])
    expect(child.signal).toBe(signal)
    expect(fs.readdirSync(dir)).toEqual(['a.txt'])
  }
})
it.runIf(process.platform === 'linux')('a closed pipe ends quietly', () => {
  const help = "import {main} from './src/cli.ts'; main(['--help'])"
  const pipe = ['-o', 'pipefail', '-c', '"$@" | head -n 0', 'bash']
  const child = spawnSync('bash', [...pipe, process.execPath, ...source, help])
  expect(child.stderr.toString()).toBe('')
  expect(child.status).toBe(141)
})
