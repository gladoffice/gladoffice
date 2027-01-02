// SPDX-License-Identifier: Apache-2.0
// docs/spec/desktop.md, Offline mode: the thumbnails of the pictures in templates.
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import test from 'node:test'
import sharp from 'sharp'
import { makeThumbs, needsThumb } from '../offline-thumbs.mjs'

// its cache keeps the files it read open, and Windows then refuses to delete them
sharp.cache(false)

test('only the large pictures of templates that have no thumbnail get one', async (t) => {
  const root = mkdtempSync(join(tmpdir(), 'gladoffice-offline-thumbs-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const write = (path, data) => {
    mkdirSync(dirname(join(root, path)), { recursive: true })
    writeFileSync(join(root, path), data)
  }
  const names = ['small', 'styled', 'sea', 'unused'].map((name) => `${name}.webp`)
  write(
    'templates/a.json',
    JSON.stringify([...names.slice(0, 3), 'leaf.svg'].map((name) => ({ src: `asset:${name}` }))),
  )
  const noise = await sharp({
    create: {
      width: 900,
      height: 600,
      channels: 4,
      background: '#0000',
      noise: { type: 'gaussian', mean: 128, sigma: 60 },
    },
  })
    .webp()
    .toBuffer()
  for (const name of names) write(`assets/img/${name}`, name === 'small.webp' ? 'x' : noise)
  write('assets/img/leaf.svg', '<svg/>'.padEnd(20_000))
  write('assets/img/thumb/styled.webp', 'x')
  assert.deepEqual(needsThumb(root), ['sea.webp'])

  const out = join(root, 'assets/img/offline-thumb')
  assert.deepEqual(await makeThumbs(root, out), { made: 1, kept: 0, stale: [] })
  const { width, height, hasAlpha } = await sharp(join(out, 'sea.webp')).metadata()
  assert.deepEqual([width, height, hasAlpha], [320, 213, true])
  // a picture never changes under its name: the next run makes only what is missing
  write('assets/img/offline-thumb/gone.webp', 'x')
  assert.deepEqual(await makeThumbs(root, out), { made: 0, kept: 1, stale: ['gone.webp'] })
})
