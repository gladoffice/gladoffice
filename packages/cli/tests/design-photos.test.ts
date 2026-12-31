// SPDX-License-Identifier: Apache-2.0
// Photos and a sound file to a video in the CLI (docs/spec/photo-film.md).
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { writeWav } from '@gladoffice/audio-core/wav'
import { encodePng } from '@gladoffice/platform/png'
import type { ImageElement } from '@gladoffice/artboard/types'
import { readGladFile, run, tempDir } from './helpers'

const RATE = 22_050

/** a drum every half second: 120 beats a minute */
function drums(seconds: number): Float32Array {
  const out = new Float32Array(seconds * RATE)
  for (let i = 0; i < out.length; i++) {
    const t = (i % (RATE / 2)) / RATE
    out[i] = 0.8 * Math.sin(2 * Math.PI * 80 * t) * Math.exp(-30 * t)
  }
  return out
}

function picture(w: number, h: number): Uint8Array {
  const data = new Uint8Array(w * h * 4)
  for (let i = 0; i < w * h; i++) data.set([40, 90, 160, 255], i * 4)
  return encodePng(w, h, data)
}

it('design apply makes a film of photo files and a sound file', async () => {
  const cwd = tempDir()
  writeFileSync(join(cwd, 'wide.png'), picture(64, 36))
  writeFileSync(join(cwd, 'tall.png'), picture(40, 60))
  writeFileSync(join(cwd, 'song.wav'), writeWav([drums(30)], RATE))
  const photos = ['wide.png', 'tall.png', 'tall.png', 'wide.png'].map((src) => ({ src }))
  const op = { op: 'addPhotos', photos, title: 'Our week', file: 'song.wav' }
  writeFileSync(join(cwd, 'ops.json'), JSON.stringify([op]))
  const created = await run(
    ['design', 'create', '--kind', 'video', '--out', 'film.glad', '--json'],
    { cwd },
  )
  expect(created.code, created.stdout).toBe(0)
  const applied = await run(['design', 'apply', 'film.glad', '--ops', 'ops.json', '--json'], {
    cwd,
  })
  expect(applied.code, applied.stdout).toBe(0)
  const doc = await readGladFile(join(cwd, 'film.glad'))
  expect(doc.pages).toHaveLength(3)
  expect(doc.audio[0].bpm).toBeCloseTo(120, 0)
  const [left, right] = doc.pages[1].elements as ImageElement[]
  expect(left!.x).toBe(0)
  expect(right!.x + right!.width).toBe(doc.width)
  // cut on the drum
  for (const page of doc.pages.slice(0, -1)) {
    const off = page.advanceAfter % 500
    expect(Math.min(off, 500 - off)).toBeLessThan(30)
  }

  writeFileSync(join(cwd, 'gone.json'), JSON.stringify([{ ...op, file: 'gone.wav' }]))
  const refused = await run(['design', 'apply', 'film.glad', '--ops', 'gone.json', '--json'], {
    cwd,
  })
  expect(refused.code).not.toBe(0)
  expect(refused.stdout).toContain('addPhotos')
})
