// SPDX-License-Identifier: Apache-2.0
// Which embed the user previews (docs/spec/editors.md, Embeds): one at a time, this
// session only. Nothing else in the editor ever loads an embed's content.
import { getContext, setContext } from 'svelte'

export const embedUi = $state({ previewing: null as string | null })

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
export type EmbedPlace = 'canvas' | 'show'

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
