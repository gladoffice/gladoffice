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

type Render = Parameters<typeof renderTemplateMusic>[1]

/** a library piece as the background music picker renders it, the music library loaded on use */
const libraryPiece: Render = async (piece, score) =>
  (await import('../../agent/video-audio')).libraryPieceAudio(piece, undefined, score)

/** `music` rendered for the editor (by the music library, else `render`) */
export const editorTemplateMusic = (music: readonly AudioClip[], render: Render = libraryPiece) =>
  renderTemplateMusic(music, render)

/**
 * `music` rendered (by the music library, else `render`) and added to the document as
 * `apply` left it (`base`, read when the template was applied; `token`, from
 * `templateApplied`).
 */
export async function addTemplateMusic(
  music: readonly AudioClip[],
  apply: { token: number; base: ArtboardDocument },
  render?: Render,
): Promise<void> {
  if (!music.length) return
  // the history as the apply left it: a sync without an undo step (text measured after the
  // first draw, noHistory) replaces `base` without a step, and the clips then join the state
  // it became, as long as no step was made or undone since
  const depth = editor.past.length
  const before = editor.past.at(-1)
  const { clips, failed } = await editorTemplateMusic(music, render)
  const join = (d: ArtboardDocument) => {
    // each clip once, whatever amends this state already
    const have = new Set((d.audio ?? []).map((c) => c.id))
    const add = clips.filter((c) => !have.has(c.id))
    if (add.length) d.audio = [...(d.audio ?? []), ...add]
  }
  if (clips.length && latestTemplateApply(apply.token)) {
    const untouched = editor.past.length === depth && editor.past.at(-1) === before
    // a document made from the template, not edited yet: the music is part of opening it,
    // no edit (docs/spec/video.md, 1, Templates with sound and captions); its new stamp
    // keeps a save already writing from marking the document saved without it
    if (untouched && !depth && !editor.dirty && editor.neverSaved)
      editor.mapDocument(
        (d) => {
          join(d)
          d.updatedAt = Math.max(Date.now(), d.updatedAt + 1)
        },
        { noHistory: true },
      )
    else if (!editor.amendFrom(apply.base, join) && untouched) editor.amendFrom(editor.doc, join)
  }
  if (failed) toast(t('The music could not be added.'))
}
