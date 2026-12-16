// SPDX-License-Identifier: Apache-2.0
import { mkdirSync, symlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { localFile } from '../src/formats/diagrams'
import { tempDir } from './helpers'

it('a secure page reads the local files of its folder by localFile, never outside their folder', () => {
  const root = tempDir()
  const dir = join(root, 'fonts')
  mkdirSync(join(dir, 'sub'), { recursive: true })
  writeFileSync(join(dir, 'a.woff2'), 'font')
  writeFileSync(join(dir, 'sub', 'b.ttf'), 'nested')
  writeFileSync(join(root, 'secret.txt'), 'outside')

  expect(localFile(dir, 'a.woff2')).toMatchObject({ type: 'font/woff2' })
  expect(new TextDecoder().decode(localFile(dir, 'sub/b.ttf')!.bytes)).toBe('nested')
  for (const rel of [
    '../secret.txt',
    'sub/../../secret.txt',
    join(root, 'secret.txt'),
    '',
    'sub',
    'missing.woff2',
  ])
    expect(localFile(dir, rel), rel).toBeUndefined()
  expect(localFile(null, 'a.woff2')).toBeUndefined()
})

it('a symlink inside the folder that points outside it is not read; a symlinked folder still is', () => {
  const root = tempDir()
  const real = join(root, 'packs')
  mkdirSync(real)
  writeFileSync(join(real, 'a.woff2'), 'font')
  writeFileSync(join(root, 'secret.txt'), 'outside')
  symlinkSync(join(root, 'secret.txt'), join(real, 'escape.woff2'))
  symlinkSync(root, join(real, 'up'))
  const linked = join(root, 'fonts')
  symlinkSync(real, linked)

  for (const dir of [real, linked]) {
    expect(new TextDecoder().decode(localFile(dir, 'a.woff2')!.bytes), dir).toBe('font')
    expect(localFile(dir, 'escape.woff2'), dir).toBeUndefined()
    expect(localFile(dir, 'up/secret.txt'), dir).toBeUndefined()
  }
})
