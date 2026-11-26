// SPDX-License-Identifier: Apache-2.0
// A video template's library music rendered when the template is used (docs/spec/video.md,
// 1, Templates with sound and captions): only through the lazy
// components/video/template-music.ts in the app, and the CLI's own renderer in Node. Each
// clip takes its piece's tempo from the renderer. A template's sound file is read the same
// way, by the caller's reader.
import type { AudioClip } from '../types'
import type { ResolvedAudio } from '../agent/op-common'

/**
 * `music` rendered by `render` (the editor's: as the background music picker renders a
 * piece, MP3), each clip where the template put it, and a template's sound file
 * (template-semantics.md, Sound file) read by `file` as a data URL, each piece's clip with
 * the score it rendered (`score`, video.md 1, Score snapshot); a piece that cannot be
 * rendered, or a file that cannot be read, is left out and counted. Pure of the music
 * library, which workers that make documents cannot load.
 */
export async function renderTemplateMusic(
  music: readonly AudioClip[],
  render: (piece: string, score?: string) => Promise<ResolvedAudio>,
  file: (src: string) => Promise<string> = () => Promise.reject(new Error('no file reader')),
): Promise<{ clips: AudioClip[]; failed: number }> {
  const clips: AudioClip[] = []
  let failed = 0
  for (const clip of music) {
    try {
      if (!clip.piece) {
        clips.push({ ...clip, src: await file(clip.src) })
        continue
      }
      // a clip's own score renders it, else the library's piece (video.md, 1, Score snapshot)
      const { src, bpm, beatsPerBar, score } = await render(clip.piece, clip.score)
      // the piece's tempo (the beat grid, video.md 3) unless the template gives one; the
      // score it rendered goes with it, so the document keeps the music as it is now
      clips.push({
        ...(bpm !== undefined ? { bpm } : {}),
        ...(beatsPerBar !== undefined ? { beatsPerBar } : {}),
        ...clip,
        ...(score ? { score } : {}),
        src,
      })
    } catch {
      failed++
    }
  }
  return { clips, failed }
}
