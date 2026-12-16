// SPDX-License-Identifier: Apache-2.0
// Which embed the user previews (docs/spec/editors.md, Embeds): one at a time, this
// session only. Nothing else in the editor ever loads an embed's content.
import { getContext, setContext } from 'svelte'
import { embedPreviewEnded, embedPreviewed } from '@gladoffice/platform/desktop-window'

export const embedUi = $state({ previewing: null as string | null })

/**
 * Whether an element can be previewed: a crafted file's `null` id would otherwise equal
 * "nothing previewed" and load its frame on open (a read receipt).
 */
export const previewable = (id: unknown): id is string => typeof id === 'string' && id !== ''
export const isPreviewing = (id: unknown): boolean => previewable(id) && embedUi.previewing === id

/**
 * Shows a Preview's frame through `show` (which returns its removal) once the desktop app's
 * guard has heard of it, at once elsewhere. The returned function removes it and reports the
 * end, as does closing the editor (its frame removed, so no cleanup of ours runs). A refused
 * Preview goes back to the placeholder.
 */
export function guardedPreview(frame: string | null, show: () => () => void): () => void {
  let remove: (() => void) | undefined
  let gone = false
  let id: number | undefined
  const end = () => {
    if (id !== undefined) void embedPreviewEnded(id)?.catch(() => {})
    id = undefined
  }
  const reported = embedPreviewed(frame)
  if (!reported) remove = show()
  else
    reported.then(
      (started) => {
        id = started
        if (gone) return end()
        remove = show()
        addEventListener('pagehide', end)
      },
      (error: unknown) => {
        console.warn('GladOffice: the Preview was refused', error)
        if (!gone) embedUi.previewing = null
      },
    )
  return () => {
    gone = true
    remove?.()
    removeEventListener('pagehide', end)
    end()
  }
}

const LIVE = Symbol('artboard-embed-live')
/**
 * the editing canvas and the show draw embeds with their Preview button; everywhere else
 * (thumbnails, galleries, pictures, PDF, the HTML export's renderer) they are only their
 * placeholder
 */
export const provideEmbedLive = (where: EmbedPlace) => setContext(LIVE, where)
export const embedPlace = (): EmbedPlace | undefined => getContext(LIVE)
/** the same, as a `mount` context (tests) */
export const embedLiveContext = (where: EmbedPlace = 'canvas') => new Map([[LIVE, where]])
/** the editing canvas, or the slide show (which draws over the canvas) */
type EmbedPlace = 'canvas' | 'show'

/**
 * Whether this browser can show another site's frame in the editor. The editor's page is
 * cross-origin isolated (COEP `require-corp`, for the converters' threads): a frame of a
 * site that does not opt in loads only as a `credentialless` frame (Chromium). Elsewhere
 * the Preview says so and offers the address in a new tab.
 */
export function canPreviewEmbeds(): boolean {
  if (typeof window === 'undefined') return false
  if (!window.crossOriginIsolated) return true
  return typeof HTMLIFrameElement !== 'undefined' && 'credentialless' in HTMLIFrameElement.prototype
}
