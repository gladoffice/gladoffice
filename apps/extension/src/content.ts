// SPDX-License-Identifier: Apache-2.0
// The content script (docs/spec/browser-bridge.md, Hop D): it forwards between the page
// (`window.postMessage` envelopes) and the background (a `page` port), and tells the
// background the tab's title and focus. Nothing else. It connects only after the page
// announced `page_ready`, so a GladOffice page without the bridge costs nothing.
import {
  chunkMessage,
  createReassembler,
  message,
  pageEnvelope,
  parseMessage,
  readPageEvent,
  replyToInvalid,
  type BridgeMessage,
  type WindowMessageEvent,
} from '@gladoffice/bridge-protocol'
import { PAGE_PORT, type PagePortMessage, type PageState, type Port } from './browser'

export interface ContentApi {
  /** The page's window itself (`readPageEvent` compares `event.source` with it). */
  window: {
    location: { origin: string }
    postMessage(message: unknown, targetOrigin: string): void
    addEventListener(type: 'message', listener: (event: WindowMessageEvent) => void): void
  }
  connect(name: string): Port
  /** False once the extension was updated, disabled or removed (`runtime.id` is gone). */
  alive(): boolean
  state(): PageState
  /** Calls back when the title, focus or visibility may have changed. */
  onStateChange(listener: () => void): void
  visible(): boolean
}

/** A lost background (its worker stopped) is reconnected after this delay, when visible. */
export const RECONNECT_MS = 1000

export function createContentScript(api: ContentApi) {
  const win = api.window
  let ready = false
  let port: Port | undefined
  let reassembler = createReassembler()
  let lastState = ''
  let reconnectTimer: ReturnType<typeof setTimeout> | undefined

  const toPage = (msg: BridgeMessage) =>
    win.postMessage(pageEnvelope('to-page', msg), win.location.origin)

  function post(value: PagePortMessage): boolean {
    if (!port) return false
    try {
      port.postMessage(value)
      return true
    } catch {
      // the extension went away under us
      port = undefined
      return false
    }
  }

  function sendState(force = false) {
    const state = api.state()
    const text = JSON.stringify(state)
    if (!force && text === lastState) return
    lastState = text
    post({ state })
  }

  function connect() {
    if (port || !ready || !api.alive()) return
    let opened: Port
    try {
      opened = api.connect(PAGE_PORT)
    } catch {
      return
    }
    port = opened
    reassembler = createReassembler()
    opened.onMessage.addListener((value) => {
      if (port !== opened) return
      const parsed = parseMessage(value)
      if (!parsed.ok) return
      const whole = reassembler.push(parsed.message)
      if (whole?.ok) toPage(whole.message)
    })
    opened.onDisconnect.addListener(() => {
      if (port !== opened) return
      port = undefined
      reassembler.clear()
      scheduleReconnect()
    })
    sendState(true)
    post({ msg: message({ type: 'page_ready' }) })
  }

  /** The background's worker stopped: come back when the tab is seen again. */
  function scheduleReconnect() {
    if (reconnectTimer !== undefined || !api.alive() || !api.visible()) return
    reconnectTimer = setTimeout(() => {
      reconnectTimer = undefined
      connect()
    }, RECONNECT_MS)
  }

  win.addEventListener('message', (event) => {
    const read = readPageEvent(event, 'to-ext', win)
    if (!read) return
    if (!read.ok) {
      const answer = replyToInvalid(read)
      if (answer) toPage(answer)
      return
    }
    const msg = read.message
    if (msg.type === 'page_ready') {
      ready = true
      connect()
      return
    }
    if (msg.type === 'ext_ready' || !ready) return
    connect()
    let parts: BridgeMessage[]
    try {
      parts = chunkMessage(msg)
    } catch {
      return
    }
    for (const part of parts) if (!post({ msg: part })) return
  })

  api.onStateChange(() => {
    if (port) sendState()
    else if (ready && api.visible()) scheduleReconnect()
  })

  // the page may have started first: it answers with page_ready
  toPage(message({ type: 'ext_ready' }))
}
