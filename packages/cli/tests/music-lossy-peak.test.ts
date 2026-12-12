// SPDX-License-Identifier: Apache-2.0
// A lossy music export keeps its decoded true peak under -1 dBTP (docs/spec/music/
// synthesizer.md, Master).
import { spawnSync } from 'node:child_process'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { newSong, renderMusic } from '../src/formats/music'

const hasFfmpeg = spawnSync('ffmpeg', ['-version'], { stdio: 'ignore' }).status === 0

// FFmpeg's decode resampled four times over: its sample peak is the true peak within a
// fraction of a dB (ITU-R BS.1770's oversampling)
function decodedTruePeakDb(bytes: Uint8Array): number {
  const path = join(mkdtempSync(join(tmpdir(), 'gladoffice-mp3-peak-')), 'loud.mp3')
  writeFileSync(path, bytes)
  const result = spawnSync(
    'ffmpeg',
    ['-v', 'error', '-i', path, '-af', 'aresample=176400', '-f', 'f32le', 'pipe:1'],
    { maxBuffer: 256 * 1024 * 1024 },
  )
  expect(result.status, result.stderr?.toString()).toBe(0)
  const samples = new Float32Array(Uint8Array.from(result.stdout).buffer)
  let peak = 0
  for (const x of samples) peak = Math.max(peak, Math.abs(x))
  return 20 * Math.log10(peak)
}

it.skipIf(!hasFfmpeg)(
  'a loud score exports an MP3 whose decoded true peak stays under -1 dBTP',
  async () => {
    // before the true-peak trim this decoded at +5 dBTP from samples under -1.5 dBFS
    const doc = newSong({ style: 'pop' })
    doc.master = { ...doc.master, gainDb: 12, limiter: false }
    for (const kbps of [128, 192, 320]) {
      const { bytes } = await renderMusic(doc, 'mp3', { end: 20, kbps })
      expect(decodedTruePeakDb(bytes), `${kbps} kbit/s`).toBeLessThanOrEqual(-1)
    }
  },
  120_000,
)
