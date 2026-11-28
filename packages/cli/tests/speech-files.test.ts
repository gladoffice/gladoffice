// SPDX-License-Identifier: Apache-2.0
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { expect, it } from 'vitest'
import { speechFilesDir } from '../src/resources'

const cli = fileURLToPath(new URL('..', import.meta.url))
const files = resolve(cli, '..', 'tts', 'files')

it('the speech files are found from the sources and from the bundle', () => {
  expect(speechFilesDir({}, join(cli, 'src'))).toBe(files)
  expect(speechFilesDir({}, join(cli, 'dist'))).toBe(files)
  expect(speechFilesDir({})).toBe(files)
})

it('GLADOFFICE_TTS_DIR wins and an install outside a checkout has no default', () => {
  const installed = '/opt/gladoffice/dist'
  const dir = resolve('speech')
  for (const from of [join(cli, 'src'), join(cli, 'dist'), installed])
    expect(speechFilesDir({ GLADOFFICE_TTS_DIR: dir }, from)).toBe(dir)
  expect(speechFilesDir({}, installed)).toBeUndefined()
  expect(speechFilesDir({ GLADOFFICE_TTS_DIR: '' }, installed)).toBeUndefined()
  expect(speechFilesDir({ GLADOFFICE_TTS_DIR: '' })).toBe(files)
})
