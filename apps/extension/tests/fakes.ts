// SPDX-License-Identifier: Apache-2.0
// Fake WebExtension ports and runtime for the background and content script tests.
import {
  createReassembler,
  message,
  parseMessage,
  type BridgeMessage,
  type Unversioned,
} from '@gladoffice/bridge-protocol'
import { createBackground, type BackgroundApi } from '../src/background'
import { PAGE_PORT, POPUP_PORT, type PageState, type Port, type Status } from '../src/browser'

type Listener<A extends unknown[]> = (...args: A) => void

export class FakePort implements Port {
  readonly sent: unknown[] = []
  disconnected = false
  error: { message: string } | null = null
  private readonly messageListeners: Listener<[unknown, Port]>[] = []
  private readonly disconnectListeners: Listener<[Port]>[] = []
  readonly onMessage = {
    addListener: (l: Listener<[unknown, Port]>) => this.messageListeners.push(l),
  }
  readonly onDisconnect = { addListener: (l: Listener<[Port]>) => this.disconnectListeners.push(l) }
  constructor(
    readonly name: string,
    readonly sender?: { tab?: { id?: number }; url?: string },
  ) {}
  postMessage(value: unknown) {
    if (this.disconnected) throw new Error('Attempting to use a disconnected port object')
    // the browser clones what crosses a port
    this.sent.push(structuredClone(value))
  }
  /** Our own side closes: like Chrome, no onDisconnect for the closing side. */
  disconnect() {
    this.disconnected = true
  }
  /** The other side sends `value`. */
  receive(value: unknown) {
    for (const listener of this.messageListeners) listener(structuredClone(value), this)
  }
  /** The other side goes away, with the browser's error text if any. */
  close(error?: string) {
    this.disconnected = true
    this.error = error ? { message: error } : null
    for (const listener of this.disconnectListeners) listener(this)
  }
  /** The bridge messages sent so far, reassembled from chunks, and forget them. */
  take(): BridgeMessage[] {
    return reassemble(this.sent.splice(0))
  }
}

/** Bridge messages (maybe chunks) as whole messages. */
export function reassemble(values: unknown[]): BridgeMessage[] {
  const reassembler = createReassembler()
  const out: BridgeMessage[] = []
  for (const value of values) {
    const parsed = parseMessage(value)
    if (!parsed.ok) throw new Error(`not a bridge message: ${JSON.stringify(value)}`)
    const whole = reassembler.push(parsed.message)
    if (whole && !whole.ok) throw new Error(whole.message)
    if (whole) out.push(whole.message)
  }
  return out
}

export const msg = <M extends BridgeMessage>(fields: Unversioned<M>): M => message<M>(fields)

/** Local agents on with the custom agent ticked, as the options page saves them. */
export const AGENTS_ON = {
  enabled: true,
  agents: ['custom', 'opencode'],
  custom: '/usr/bin/node /opt/fake-acp-agent.mjs',
}

/** Where the fake GladOffice tabs are, unless a test says otherwise. */
export const APP_URL = 'https://gladoffice.com/editor.html'

export function setup(options: { agentSettings?: unknown; pageOrigins?: string[] } = {}) {
  const natives: FakePort[] = []
  let connect: ((port: Port) => void) | undefined
  let lastError: string | undefined
  let agentSettings: unknown = options.agentSettings
  const settingsListeners: (() => void)[] = []
  let optionsOpened = 0
  const api: BackgroundApi = {
    agentSettings: async () => structuredClone(agentSettings),
    onAgentSettingsChange: (listener) => settingsListeners.push(listener),
    openOptions: () => optionsOpened++,
    connectNative: (name) => {
      const port = new FakePort(name)
      natives.push(port)
      return port
    },
    onConnect: (listener) => {
      connect = listener
    },
    lastError: () => lastError,
    pageOrigins: options.pageOrigins ?? ['https://gladoffice.com'],
  }
  createBackground(api)
  const fire = (port: FakePort) => {
    if (!connect) throw new Error('the background did not listen')
    connect(port)
  }
  return {
    natives,
    /** The options page saves new local agent settings. */
    saveAgentSettings(value: unknown) {
      agentSettings = value
      for (const listener of settingsListeners) listener()
    },
    get optionsOpened() {
      return optionsOpened
    },
    /** The native port the background uses now. */
    get native(): FakePort {
      const port = natives.at(-1)
      if (!port || port.disconnected) throw new Error('no open native port')
      return port
    },
    /** A port connects to the background. */
    connect: fire,
    /** Chrome's `runtime.lastError` while the next disconnect fires. */
    setLastError(text: string | undefined) {
      lastError = text
    },
    /** A GladOffice tab whose page announced `page_ready`. */
    openPage(
      tabId: number,
      state: PageState = { title: `Tab ${tabId}`, focused: false },
      url = APP_URL,
    ) {
      const port = new FakePort(PAGE_PORT, { tab: { id: tabId }, url })
      fire(port)
      port.receive({ state })
      port.receive({ msg: msg({ type: 'page_ready' }) })
      return port
    },
    openPopup() {
      const port = new FakePort(POPUP_PORT, {})
      fire(port)
      return port
    },
  }
}

/** Let the background's queued agent work (it reads the settings first) finish. */
export const settle = async () => {
  for (let i = 0; i < 100; i++) await Promise.resolve()
}

/** The popup's latest status. */
export const lastStatus = (popup: FakePort): Status => popup.sent.at(-1) as Status
