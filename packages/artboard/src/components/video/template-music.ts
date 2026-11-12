// SPDX-License-Identifier: Apache-2.0
// A video template's library music, rendered after the video is made from it
// (docs/spec/video.md, 1, Templates with sound and captions): each clip joins the
// document when its piece is ready, without an undo step; one that cannot be rendered is
// left out and the editor says so. Loaded only for a template with library music.
import type { AudioClip } from '../../types'
import { t } from '../../i18n'
import { editor } from '../../store/editorStore.svelte'
import { renderTemplateMusic } from '../../video/template-sound'
import { toast } from '../overlays.svelte'

export async function addTemplateMusic(music: readonly AudioClip[]): Promise<void> {
  if (!music.length) return
  const doc = editor.doc
  const { libraryPieceAudio } = await import('../../agent/video-audio')
  const { clips, failed } = await renderTemplateMusic(music, libraryPieceAudio)
  // the same video still open (another file or template would not want it)
  if (clips.length && editor.doc.id === doc.id)
    editor.mapDocument((d) => void (d.audio = [...(d.audio ?? []), ...clips]), { noHistory: true })
  if (failed) toast(t('The music could not be added.'))
}
