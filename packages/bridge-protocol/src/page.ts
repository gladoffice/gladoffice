// SPDX-License-Identifier: Apache-2.0
// Hop D (docs/spec/browser-bridge.md): the content script and the page exchange
// `window.postMessage({ gladofficeBridge: 1, dir, msg }, location.origin)`.
import { PAGE_MARK } from './constants'
import { parseMessage, type BridgeMessage, type ParseResult } from './messages'

/** `to-page`: content script → page; `to-ext`: page → content script. */
export type PageDirection = 'to-page' | 'to-ext'
export interface PageEnvelope {
  [PAGE_MARK]: 1
  dir: PageDirection
  msg: BridgeMessage
}

/** The envelope to post: `window.postMessage(pageEnvelope('to-ext', msg), location.origin)`. */
export const pageEnvelope = (dir: PageDirection, msg: BridgeMessage): PageEnvelope => ({
  [PAGE_MARK]: 1,
  dir,
  msg,
})

/** A `message` event's own fields, so this works without the DOM's types. */
export interface WindowMessageEvent {
  source: unknown
  origin: string
  data: unknown
}
export interface OwnWindow {
  location: { origin: string }
}

/**
 * The bridge message in a `message` event meant for this side (`dir`), or undefined when
 * the event is not one: it must come from this very window and its own origin (never a
 * frame or another site), carry the marker and go in this direction. A malformed message
 * inside a real envelope comes back as a failure, to answer with `replyToInvalid`.
 */
export function readPageEvent(
  event: WindowMessageEvent,
  dir: PageDirection,
  win: OwnWindow,
): ParseResult | undefined {
  if (event.source !== win || event.origin !== win.location.origin) return undefined
  const data = event.data as Partial<PageEnvelope> | null
  if (!data || typeof data !== 'object' || data[PAGE_MARK] !== 1 || data.dir !== dir)
    return undefined
  return parseMessage(data.msg)
}
