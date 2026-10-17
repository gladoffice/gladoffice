// SPDX-License-Identifier: Apache-2.0
/**
 * The browser bridge's startup listener (docs/spec/browser-bridge.md, Hop D and Page
 * side). It ships in the shell bundle, so it checks envelopes by hand instead of loading
 * the protocol package: same window, same origin, the marker, `to-page`. It answers the
 * content script's `ext_ready` itself and loads the bridge on any other envelope.
 */

/** `PAGE_MARK` of @gladoffice/bridge-protocol (a test keeps them equal). */
export const PAGE_MARK = 'gladofficeBridge'

/** A `message` event's own fields. */
export interface ListenerEvent {
  source: unknown
  origin: string
  data: unknown
}
export interface ListenerWindow {
  location: { origin: string }
  postMessage(message: unknown, targetOrigin: string): void
  addEventListener(type: 'message', listener: (event: ListenerEvent) => void): void
}
/** The loaded bridge's entry for envelopes. */
export type DeliverEnvelope = (event: ListenerEvent) => void

/**
 * Announce `page_ready` and listen; `load` starts the bridge once and answers its entry.
 * Envelopes that arrive while it loads are queued; if it fails, the next envelope tries again.
 */
export function listenForBridge(win: ListenerWindow, load: () => Promise<DeliverEnvelope>): void {
  const announce = () =>
    win.postMessage(
      { [PAGE_MARK]: 1, dir: 'to-ext', msg: { v: 1, type: 'page_ready' } },
      win.location.origin,
    )
  let deliver: DeliverEnvelope | undefined
  let queued: ListenerEvent[] | undefined
  win.addEventListener('message', (event) => {
    if (event.source !== win || event.origin !== win.location.origin) return
    const data = event.data as { [PAGE_MARK]?: unknown; dir?: unknown; msg?: unknown } | null
    if (!data || typeof data !== 'object' || data[PAGE_MARK] !== 1 || data.dir !== 'to-page') return
    const msg = data.msg as { type?: unknown } | null
    if (msg && typeof msg === 'object' && msg.type === 'ext_ready') return announce()
    if (deliver) return deliver(event)
    if (queued) return void queued.push(event)
    queued = [event]
    load().then(
      (ready) => {
        deliver = ready
        for (const waiting of queued!) ready(waiting)
        queued = undefined
      },
      () => (queued = undefined),
    )
  })
  announce()
}
