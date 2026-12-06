// SPDX-License-Identifier: Apache-2.0
/**
 * Export label ranges: a ZIP of one WAV per range label (docs/spec/audio.md, Labels). One
 * chunk with the label splitter, loaded on use: in the editor's module it weighed on Audio's
 * first open (docs/spec/audio.md, Budgets).
 */
import { zipSync, type Zippable } from 'fflate'
import type { AudioDoc } from '@gladoffice/audio-core'
import { labelParts } from '@gladoffice/audio-core/label-parts'
import { writeWav } from '@gladoffice/audio-core/wav'

/**
 * `tagged`: the editor's one Info writer (mount.svelte.ts), which needs its tag parts loaded;
 * each part carries the project's Info a WAV holds, read back, as a saved sound does; what it
 * cannot hold is named (Tags)
 */
export function labelZip(
  doc: AudioDoc,
  bits: 16 | 24,
  tagged: (bytes: Uint8Array, meta: AudioDoc['meta']) => { bytes: Uint8Array; dropped: string[] },
): { bytes: Uint8Array; count: number; dropped: string[] } {
  const parts = labelParts(doc)
  const files: Zippable = {}
  const dropped: string[] = []
  for (const part of parts) {
    const out = tagged(writeWav(part.channels, doc.sampleRate, bits), doc.meta)
    dropped.push(...out.dropped)
    files[`${part.name}.wav`] = [out.bytes, { level: 0 }]
  }
  return { bytes: zipSync(files), count: parts.length, dropped }
}
