// SPDX-License-Identifier: Apache-2.0
/**
 * The pitch analysis of a Record melody take off the main thread (docs/spec/music/hum.md,
 * Record melody, Analysing): steps 1 to 4, mono PCM in, the notes heard out.
 */
import { hearHum } from '@gladoffice/music-core/hum-hear'

addEventListener(
  'message',
  (event: MessageEvent<{ samples: Float32Array; sampleRate: number }>) => {
    try {
      postMessage({ notes: hearHum(event.data.samples, event.data.sampleRate).notes })
    } catch (error) {
      postMessage({ error: error instanceof Error ? error.message : String(error) })
    }
  },
)
