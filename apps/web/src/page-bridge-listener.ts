// SPDX-License-Identifier: Apache-2.0
/**
 * The browser bridge's startup listeners (docs/spec/browser-bridge.md, Hop D, Page side
 * and Desktop endpoint). They ship in the shell bundle, so they check envelopes by hand
 * instead of loading the protocol package: same window, same origin, the marker,
 * `to-page`. The window listener answers the content script's `ext_ready` itself, hands the
 * agent host's `agent_*` envelopes to the extension's agent host (docs/spec/ai-acp.md) and
 * loads the bridge on any other envelope; the desktop one loads it on the app's first mail.
 */
import type { DesktopBridgeChannel } from '@gladoffice/platform'

/** `PAGE_MARK` of @gladoffice/bridge-protocol (a test keeps them equal). */
export const PAGE_MARK = 'gladofficeBridge'

/** A `message` event's own fields. */
export interface ListenerEvent {
  source: unknown
  origin: string
  data: unknown
}
interface ListenerWindow {
  location: { origin: string }
  postMessage(message: unknown, targetOrigin: string): void
  addEventListener(type: 'message', listener: (event: ListenerEvent) => void): void
}
/** The loaded bridge's entry for envelopes. */
export type DeliverEnvelope = (event: ListenerEvent) => void

let extensionReady = false
let agentEnvelopes: DeliverEnvelope | undefined
/** Whether the extension's content script said `ext_ready` on this page. */
export const extensionSaidReady = (): boolean => extensionReady
/**
 * Hand the `agent_*` envelopes to `deliver` from now on (the extension's agent host,
 * agent-host-extension.ts); they never load the bridge. Undefined drops them again.
 */
export function receiveAgentEnvelopes(deliver: DeliverEnvelope | undefined): void {
  agentEnvelopes = deliver
}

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
    const type = msg && typeof msg === 'object' ? msg.type : undefined
    if (type === 'ext_ready') {
      extensionReady = true
      return announce()
    }
    if (typeof type === 'string' && type.startsWith('agent_')) return agentEnvelopes?.(event)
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

/** The desktop app's side of the bridge (`desktopBridgeChannel` of @gladoffice/platform/desktop-network). */
export type DesktopChannel = DesktopBridgeChannel
/** The loaded bridge's entry for the app's mail (NDJSON bytes). */
export type DeliverMail = (bytes: Uint8Array) => void

/**
 * Tell the desktop app the page listens; `load` starts the bridge on the first mail and
 * answers its entry. Mail that arrives while it loads is queued; if it fails, the next
 * mail tries again (the queued mail is dropped, as its clients' answers would be late).
 */
export function listenForDesktopBridge(
  channel: DesktopChannel,
  load: (channel: DesktopChannel) => Promise<DeliverMail>,
): Promise<void> {
  let deliver: DeliverMail | undefined
  let queued: Uint8Array[] | undefined
  return channel.listen((bytes) => {
    if (deliver) return deliver(bytes)
    if (queued) return void queued.push(bytes)
    queued = [bytes]
    load(channel).then(
      (ready) => {
        deliver = ready
        for (const waiting of queued!) ready(waiting)
        queued = undefined
      },
      () => (queued = undefined),
    )
  })
}
