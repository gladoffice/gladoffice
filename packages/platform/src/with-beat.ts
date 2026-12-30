// SPDX-License-Identifier: Apache-2.0

/** well inside the shell's 120 s capture timeout (apps/web/src/lib/workspace/save.ts) */
const BEAT_MS = 20_000

/**
 * `work`, with `onProgress` called every 20 s until it ends: a step that counts nothing (the
 * MP3 encoder's one call, a dialog waiting for an answer) keeps the shell's save alive
 * (EditorSaveOptions.onProgress; docs/spec/audio.md, Long actions)
 */
export async function withBeat<T>(
  onProgress: (() => void) | undefined,
  work: () => Promise<T>,
): Promise<T> {
  const beat = onProgress && setInterval(onProgress, BEAT_MS)
  try {
    return await work()
  } finally {
    clearInterval(beat)
  }
}
