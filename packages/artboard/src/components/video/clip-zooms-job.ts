// SPDX-License-Identifier: Apache-2.0
// Zoom in where things happen, from a clip's menu (docs/spec/video.md, 15, A clip recorded
// elsewhere): its file is watched behind the editor, then its zooms land as one undo step.
import { blobOf } from '@gladoffice/platform/base64'
import { t } from '../../i18n'
import { editor, findElement } from '../../store/editorStore.svelte'
import type { ArtboardDocument, MediaElement } from '../../types'
import { zoomClip } from '../../video/clip-zooms'
import { watchClip } from '../../video/watch-clip'
import { toastWithUndo } from '../actions'
import { errorToast, toast } from '../overlays.svelte'
import { runJob } from './background-job.svelte'

export function zoomClipInBackground(
  { id, src }: MediaElement,
  closed: AbortSignal | undefined,
): Promise<void> {
  /** the clip as it is now, unless it was deleted or has another file */
  const clipIn = (doc: ArtboardDocument) => {
    for (const page of doc.pages) {
      const el = findElement(page, id)
      if (el?.type === 'media' && el.src === src) return { el, page }
    }
    return null
  }
  return runJob({ closed }, null, async (job, signal) => {
    job.step = 'watch'
    try {
      const watched = await watchClip(await blobOf(src), {
        signal,
        progress: (share) => (job.percent = Math.floor(share * 100)),
      })
      if (signal.aborted || !clipIn(editor.doc)) return
      let zoomed = false
      editor.mapApart((doc) => {
        const { el, page } = clipIn(doc)!
        zoomed = zoomClip(el, page, watched)
      })
      if (zoomed) toastWithUndo(t('Zooms were added where things happen in the recording.'))
      else toast(t('Nothing to zoom in on was found in the recording.'))
    } catch (error) {
      if (!signal.aborted) errorToast(t('This browser cannot decode the video.'), error)
    }
  })
}
