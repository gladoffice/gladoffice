// SPDX-License-Identifier: Apache-2.0
import test from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { offlineList } from './offline-list.mjs'

const sha = (text) => createHash('sha256').update(text).digest('hex')

test('the offline list pins every served file of the sites and the models with size and SHA-256', () => {
  const root = mkdtempSync(join(tmpdir(), 'gladoffice-offline-list-'))
  try {
    const write = (path, body) => {
      mkdirSync(join(root, path, '..'), { recursive: true })
      writeFileSync(join(root, path), body)
    }
    write('dist-img/cat.webp', 'cat')
    write('dist-img/thumb/cat.webp', 'c')
    write('dist-img/_headers', '/*')
    write('dist-font/bangers/font.css', 'css')
    // Chromium fetches these itself and keeps them in the profile
    write('dist-font/dict/en-us-10-2.bdic', 'bdic')
    // a download the style prompts name for other tools: the app never asks for it
    write('dist-font/bangers/bangers-400.zip', 'zip')
    write('dist-tmpl/svg/library/star.svg', '<svg/>')
    const model = { url: 'models/0123456789abcdef/colorize.onnx', size: 9, sha256: 'f'.repeat(64) }
    write(
      'dist/cutout/abc/downloads.json',
      JSON.stringify({
        'colorize.onnx': [model],
        // downloaded only when asked for: not part of Download for offline use
        'larger/big.onnx': [{ ...model, url: 'models/fedcba9876543210/larger/big.onnx' }],
      }),
    )
    const list = offlineList({
      dist: join(root, 'dist'),
      sites: {
        templates: 'https://tmpl0.gladoffice.com/',
        images: ['https://img0.gladoffice.com/'],
        fonts: ['https://font0.gladoffice.com/'],
        models: 'https://gladoffice.com/',
      },
    })
    assert.deepEqual(list, {
      version: 1,
      pictures: ['https://img0.gladoffice.com'],
      files: {
        'https://tmpl0.gladoffice.com/svg/library/star.svg': [6, sha('<svg/>')],
        'https://img0.gladoffice.com/cat.webp': [3, sha('cat')],
        'https://img0.gladoffice.com/thumb/cat.webp': [1, sha('c')],
        'https://font0.gladoffice.com/bangers/font.css': [3, sha('css')],
        'https://gladoffice.com/models/0123456789abcdef/colorize.onnx': [9, 'f'.repeat(64)],
      },
    })
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})
