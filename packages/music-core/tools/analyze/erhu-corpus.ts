// SPDX-License-Identifier: Apache-2.0
/** Correct the old phrase-sized erhu cuts to actual single-note references (all CC0). */
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { CORPUS, SAMPLES, readAudio, SR, writeWav, type CorpusNote } from './audio'
import { biquad, fadeIn } from '../../src/synth/instruments/voice'

const free = join(SAMPLES, 'free/erhu')
const archived = join(SAMPLES, 'erhu-analysis/original-corpus')
const notes: [number, string, number, number][] = [
  [62, join(free, '569841._1_Erhu_D3.hq.ogg'), 0, 4.6],
  [64, join(archived, 'mf-64.wav'), 0.96, 1.91],
  [66, join(archived, 'mf-66.wav'), 0.4, 0.83],
  [68, join(free, '569840._2_Erhu_G_3.hq.ogg'), 0, 4.95],
  [69, join(archived, 'mf-69.wav'), 0, 0.38],
  [71, join(archived, 'mf-71.wav'), 1.78, 2.94],
  [72, join(archived, 'mf-72.wav'), 0, 0.72],
  [76, join(free, '569838._4_Erhu_E4.hq.ogg'), 0, 4.13],
]
const dir = join(CORPUS, 'erhu')
mkdirSync(dir, { recursive: true })
const index: CorpusNote[] = notes.map(([midi, path, from, to]) => {
  const audio = readAudio(path).slice(Math.round(from * SR), Math.round(to * SR))
  biquad(audio, 'highpass', 50, Math.SQRT1_2, SR)
  audio.reverse()
  biquad(audio, 'highpass', 50, Math.SQRT1_2, SR)
  audio.reverse()
  fadeIn(audio, SR, 0.005)
  const file = `mf-${midi}.wav`
  writeWav(join(dir, file), audio)
  const id = path.includes('569841')
    ? '569841'
    : path.includes('569840')
      ? '569840'
      : path.includes('569838')
        ? '569838'
        : midi === 72
          ? '477169'
          : '748144'
  return {
    midi,
    dynamic: 'mf',
    file,
    source: `Freesound CC0 #${id}, single-note excerpt ${from.toFixed(2)}–${to.toFixed(2)} s${path.startsWith(archived) ? ' of original corpus cut' : ''}`,
  }
})
writeFileSync(join(dir, 'index.json'), JSON.stringify(index, null, 2) + '\n')
console.log('8 single-note references; original phrase-sized cuts remain in', archived)
