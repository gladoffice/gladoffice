// SPDX-License-Identifier: Apache-2.0
// The browser bridge in the shell (docs/spec/browser-bridge.md, Page side): the header's
// indicator state and the wiring of the lazily loaded bridge to the control and the prompt.
import { version } from '../brand'
import type { DeliverEnvelope, DeliverMail, DesktopChannel } from '../page-bridge-listener'
import type { BridgeTransport, BridgeWindow, PageBridge } from '../page-bridge'
import { askBridgeApproval } from './dialogs.svelte'

/** The clients connected now, for the header's "Outside AI connected" indicator. */
export const pageBridge = $state<{ clients: string[] }>({ clients: [] })

/** The tab's allowed outside AI names, kept across reloads of this tab only. */
const ALLOWED_KEY = 'gladoffice-bridge-allowed'
const allowedNames = {
  load(): string[] {
    try {
      const names: unknown = JSON.parse(sessionStorage.getItem(ALLOWED_KEY) ?? '[]')
      return Array.isArray(names) ? names.filter((n): n is string => typeof n === 'string') : []
    } catch {
      return []
    }
  },
  save(names: string[]): void {
    try {
      if (names.length) sessionStorage.setItem(ALLOWED_KEY, JSON.stringify(names))
      else sessionStorage.removeItem(ALLOWED_KEY)
    } catch {
      // storage unavailable: the approvals last this page load
    }
  },
}

/** Running bridges (the window's, and the desktop app's own) and their clients. */
const bridges = new Map<PageBridge, string[]>()
const publish = () => (pageBridge.clients = [...new Set([...bridges.values()].flat())])

/** The header's Disconnect. */
export function disconnectPageBridge(): void {
  for (const bridge of bridges.keys()) bridge.disconnect()
}

/**
 * Start a bridge over `transport`: hop D in a browser (`loadWindowBridge`), the app's
 * endpoint in the desktop app (`loadDesktopBridge`).
 */
async function startPageBridge(transport: BridgeTransport): Promise<PageBridge> {
  const [
    { createPageBridge, panelAgentWelcome },
    { CONTROL_VERSION },
    { workspace },
    { platform },
  ] = await Promise.all([
    import('../page-bridge'),
    import('../control'),
    // its part, not the workspace barrel (music-library.svelte.ts, `openLibraryPiece`)
    import('./workspace/state.svelte'),
    import('@gladoffice/platform'),
  ])
  const bridge: PageBridge = createPageBridge({
    transport,
    version: version.slice(0, 64),
    controlVersion: CONTROL_VERSION,
    createControl: () =>
      import('./control-host.svelte').then((host) => host.createShellControl({ caller: 'bridge' })),
    ask: askBridgeApproval,
    allowedNames,
    welcomes: panelAgentWelcome,
    // the real path each tab knows: an outside tool's, or the desktop app's file handle
    tabPaths: () =>
      workspace.tabs.map((tab) => {
        const path = tab.agentPath ?? (tab.file ? platform.files.path?.(tab.file.id) : undefined)
        return { tabId: tab.id, title: tab.title, dirty: tab.dirty, ...(path ? { path } : {}) }
      }),
    caselessPaths: /Win|Mac/i.test(navigator.platform || navigator.userAgent),
    onClients(names) {
      bridges.set(bridge, names)
      publish()
    },
  })
  bridges.set(bridge, [])
  addEventListener('pagehide', () => bridge.close())
  return bridge
}

/** Hop D: the bridge over this window's messages, for the startup listener. */
export async function loadWindowBridge(win: BridgeWindow = window): Promise<DeliverEnvelope> {
  const { createWindowTransport } = await import('../page-bridge')
  const transport = createWindowTransport(win)
  await startPageBridge(transport)
  return transport.deliver
}

/** The desktop app's endpoint: the bridge over its channel, for the startup listener. */
export async function loadDesktopBridge(channel: DesktopChannel): Promise<DeliverMail> {
  const { createDesktopTransport } = await import('../page-bridge')
  const transport = createDesktopTransport(channel.send)
  await startPageBridge(transport)
  return transport.deliver
}
