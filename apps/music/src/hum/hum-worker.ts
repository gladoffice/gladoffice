// SPDX-License-Identifier: Apache-2.0
/**
 * The pitch analysis of a hummed take off the main thread (docs/spec/music/hum.md, Record
 * melody, Analysing; Agent and command line): steps 1 to 4, the notes heard out. A Record
 * melody take, or a file the browser decoded on the page, comes as mono PCM; an attached WAV
 * or FLAC for the AI panel as its bytes, read to mono here (its length checked before its
 * samples are held). The share done is posted as `{ progress }`.
 */
import { hearHum, MAX_HUM_SAMPLES, MAX_HUM_SECONDS } from '@gladoffice/music-core/hum-hear'
// static, not on first use: the offline download holds a Worker's own chunk, not what it
// loads later (a microphone take does not need the reader, but carries it)
import { readHumAudio, tooLong } from '@gladoffice/audio-core/hum-audio'

type Job =
  | { samples: Float32Array; sampleRate: number; bpm?: number }
  | { file: Uint8Array; name: string; bpm?: number }

addEventListener('message', (event: MessageEvent<Job>) => {
  try {
    const job = event.data
    const progress = (share: number) => postMessage({ progress: share })
    if ('file' in job) {
      const { samples, sampleRate } = readHumAudio(job.file, job.name, {
        maxSeconds: MAX_HUM_SECONDS,
        maxSamples: MAX_HUM_SAMPLES,
      })
      if (samples.length > MAX_HUM_SECONDS * sampleRate) throw tooLong(job.name, MAX_HUM_SECONDS)
      const notes = hearHum(samples, sampleRate, progress, job.bpm).notes
      postMessage({ notes })
    } else postMessage({ notes: hearHum(job.samples, job.sampleRate, progress, job.bpm).notes })
  } catch (error) {
    postMessage({ error: error instanceof Error ? error.message : String(error) })
  }
})
