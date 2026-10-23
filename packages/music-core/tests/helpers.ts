// SPDX-License-Identifier: Apache-2.0
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { parseMusicFile, type MusicDoc } from '../src'

export const samplePath = fileURLToPath(
  new URL('../../../fixtures/music/morning-light.gladmusic', import.meta.url),
)
export const sampleBytes = () => new Uint8Array(readFileSync(samplePath))
export const sample = (): MusicDoc => parseMusicFile(sampleBytes())
