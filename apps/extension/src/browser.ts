// SPDX-License-Identifier: Apache-2.0
// The small part of the WebExtension API the extension uses, as plain interfaces, so the
// background and the content script run against fakes in tests. Chrome and Firefox both
// provide it as `chrome.*`; only the entry files touch that global.
import type { PageInfo } from '@gladoffice/bridge-protocol'

export interface Event<Listener> {
  addListener(listener: Listener): void
}

/** `runtime.Port`: a content script, popup or native host connection. */
export interface Port {
  readonly name: string
  /** `url`: the sender frame's address, from the browser (never from the page) */
  readonly sender?: { tab?: { id?: number }; url?: string } | undefined
  /** Firefox: why the port closed. Chrome reports it in `runtime.lastError` instead. */
  readonly error?: { message?: string } | null
  postMessage(message: unknown): void
  disconnect(): void
  readonly onMessage: Event<(message: unknown, port: Port) => void>
  readonly onDisconnect: Event<(port: Port) => void>
}

/** The content script's port to the background. */
export const PAGE_PORT = 'page'
/** The popup's port to the background. */
export const POPUP_PORT = 'popup'

/** What a GladOffice tab tells the background about itself (hop D's page is not asked). */
export interface PageState {
  title: string
  focused: boolean
}
/**
 * Content script → background on the `page` port: a bridge message from the page (maybe a
 * chunk) or the tab's state. Background → content script: bridge messages (maybe chunks).
 */
export type PagePortMessage = { msg: unknown } | { state: PageState }

/**
 * Where the native host (the agent connector) stands: `idle` (no GladOffice tab, not
 * tried), `installed` (a probe reached it), `connecting`, `connected`, `missing` (not
 * installed), `forbidden` (installed for other extension ids), `outdated` (it speaks
 * another bridge protocol version) or `failed` (it exited or could not start).
 */
export type HostState =
  | 'idle'
  | 'installed'
  | 'connecting'
  | 'connected'
  | 'missing'
  | 'forbidden'
  | 'outdated'
  | 'failed'

/** Background → popup on the `popup` port, whenever it changes. */
export interface Status {
  host: HostState
  /** The browser's own error text for `failed`. */
  detail?: string
  pages: PageInfo[]
  /** Outside AI clients the pages have welcomed. */
  clients: number
}
/** Popup → background: try to reach the host again now. */
export interface RetryRequest {
  retry: true
}

/** Where the popup sends users to install or update the connector (a new tab). */
export const CONNECTOR_URL = 'https://gladoffice.com/connector'
/** The developers' command the popup shows beside the download; never translated. */
export const SETUP_COMMAND = 'npx gladoffice setup'
