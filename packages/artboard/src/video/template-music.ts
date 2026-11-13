// SPDX-License-Identifier: Apache-2.0
// A video template's library music rendered when the template is used (docs/spec/video.md,
// 1, Templates with sound and captions): only through the lazy
// components/video/template-music.ts in the app, and the CLI's own renderer in Node.
import type { AudioClip } from '../types'
import type { ResolvedAudio } from '../agent/op-common'

/**
 * `music` rendered by `render` (the editor's: as the background music picker renders a
 * piece, MP3), each clip where the template put it; a piece that cannot be rendered is left
 * out and counted. Pure of the music library, which workers that make documents cannot load.
 */
export async function renderTemplateMusic(
  music: readonly AudioClip[],
  render: (piece: string) => Promise<ResolvedAudio>,
): Promise<{ clips: AudioClip[]; failed: number }> {
  const clips: AudioClip[] = []
  let failed = 0
  for (const clip of music) {
    try {
      const { src } = await render(clip.piece!)
      clips.push({ ...clip, src })
    } catch {
      failed++
    }
  }
  return { clips, failed }
}
