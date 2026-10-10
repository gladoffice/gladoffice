// SPDX-License-Identifier: Apache-2.0
import type { Attachment } from 'svelte/attachments'
import { nearView } from '@gladoffice/ui/in-view'

/** How long a font list must stay still before its rows on screen show their faces. */
export const PREVIEW_REST_MS = 150

/**
 * Font previews for a long list. A row shows its own face only while it is on screen,
 * once the list has rested for PREVIEW_REST_MS after opening or scrolling: each new
 * face is a font lookup or download, and styling every row at once blocked the first
 * open for seconds. Rows that scroll away go back to the interface font.
 */
export function restedPreviews(delay = PREVIEW_REST_MS) {
  const near = new Set<string>()
  let shown = $state.raw<ReadonlySet<string>>(new Set())
  let timer: ReturnType<typeof setTimeout> | undefined
  const settle = () => {
    clearTimeout(timer)
    timer = setTimeout(() => (shown = new Set(near)), delay)
  }
  /** Attachment for the list: closing it forgets every preview. */
  const list: Attachment = () => () => {
    clearTimeout(timer)
    near.clear()
    shown = new Set()
  }
  return {
    /** Whether the row with this key shows its face now. */
    shows: (key: string) => shown.has(key),
    /** Attachment for a row: reports when it comes on screen and when it leaves. */
    row:
      (key: string): Attachment =>
      (node) => {
        const stop = nearView((isNear) => {
          if (isNear) near.add(key)
          else near.delete(key)
          settle()
        })(node)
        return () => {
          stop?.()
          near.delete(key)
        }
      },
    list,
  }
}
