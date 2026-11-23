// SPDX-License-Identifier: Apache-2.0
// The compact .gladmusic text (docs/spec/music/format-ops.md, File format): every score in
// the repository reads back to the same model and writes back to the same bytes.
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { parseMusicFile } from '@gladoffice/music-core'
import { readMusicText, writeMusicText } from '@gladoffice/music-core/file-text'

const PACKAGE = join(import.meta.dirname, '..')
const FOLDERS = [join(PACKAGE, 'library', 'pieces'), join(PACKAGE, '..', '..', 'fixtures', 'music')]

const scores = FOLDERS.flatMap((folder) =>
  readdirSync(folder, { recursive: true, encoding: 'utf8' })
    .filter((name) => name.endsWith('.gladmusic'))
    .map((name) => join(folder, name)),
)

describe('compact .gladmusic format', () => {
  it('every library piece and fixture reads back deep-equal from its own text', () => {
    expect(scores.length).toBeGreaterThan(1500)
    for (const path of scores) {
      const text = readFileSync(path, 'utf8')
      const doc = parseMusicFile(text)
      const written = writeMusicText(doc)
      expect(readMusicText(written), path).toEqual(doc)
      expect(written === text, path).toBe(true)
    }
  }, 300_000)
})
