// SPDX-License-Identifier: Apache-2.0
// A video template's library music, rendered after the video is made from it
// (docs/spec/video.md, 1, Templates with sound and captions): each clip joins the step that
// applied the template when its piece is ready (undoing that step takes it away too),
// unless that step was undone or another template was applied since; one that cannot be
// rendered is left out and the editor says so. Loaded only for a template with library music.
import type { ArtboardDocument, AudioClip } from '../../types'
import { t } from '../../i18n'
import { editor } from '../../store/editorStore.svelte'
import { latestTemplateApply } from '../../utils/template-sound'
import { renderTemplateMusic } from '../../video/template-music'
import { toast } from '../overlays.svelte'

/**
 * `music` rendered (by the music library, else `render`) and added to the document as
 * `apply` left it (`base`, read when the template was applied; `token`, from
 * `templateApplied`).
 */
export async function addTemplateMusic(
  music: readonly AudioClip[],
  apply: { token: number; base: ArtboardDocument },
  render?: Parameters<typeof renderTemplateMusic>[1],
): Promise<void> {
  if (!music.length) return
  render ??= (await import('../../agent/video-audio')).libraryPieceAudio
  const { clips, failed } = await renderTemplateMusic(music, render)
  if (clips.length && latestTemplateApply(apply.token))
    editor.amendFrom(apply.base, (d) => {
      // each clip once, whatever amends this state already
      const have = new Set((d.audio ?? []).map((c) => c.id))
      const add = clips.filter((c) => !have.has(c.id))
      if (add.length) d.audio = [...(d.audio ?? []), ...add]
    })
  if (failed) toast(t('The music could not be added.'))
}
