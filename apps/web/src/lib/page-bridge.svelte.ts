// SPDX-License-Identifier: Apache-2.0
// The browser bridge in the shell (docs/spec/browser-bridge.md, Page side): the header's
// indicator state and the wiring of the lazily loaded bridge to the control and the prompt.
import { version } from '../brand'
import type { DeliverEnvelope, DeliverMail, DesktopChannel } from '../page-bridge-listener'
import type { BridgeTransport, BridgeWindow, PageBridge } from '../page-bridge'
import { askBridgeApproval } from './dialogs.svelte'

/**
 * The clients connected now, for the header's "Outside AI connected" indicator; `finishing`
 * while released outside sessions finish their last call.
 */
export const pageBridge = $state<{ clients: string[]; finishing: boolean }>({
  clients: [],
  finishing: false,
})

/** Running bridges (the window's, and the desktop app's own), their clients and whether finishing. */
const bridges = new Map<PageBridge, { names: string[]; finishing: boolean }>()
const publish = () => {
  const all = [...bridges.values()]
  pageBridge.clients = [...new Set(all.flatMap((bridge) => bridge.names))]
  pageBridge.finishing = all.some((bridge) => bridge.finishing)
}
const releaseAll = () => {
  for (const bridge of bridges.keys()) bridge.release('in-app-ai')
}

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
    { createPageBridge, panelRuns },
    { CONTROL_VERSION },
    { ai, workspace },
    { platform },
    { aiInUse, chooseAi, onAppChosen },
  ] = await Promise.all([
    import('../page-bridge'),
    import('../control'),
    // its part, not the workspace barrel (music-library.svelte.ts, `openLibraryPiece`); static,
    // it pulled the version into a chunk every first open loads
    import('./workspace/state.svelte'),
    import('@gladoffice/platform'),
    import('./ai-in-use.svelte'),
  ])
  const bridge: PageBridge = createPageBridge({
    transport,
    version: version.slice(0, 64),
    controlVersion: CONTROL_VERSION,
    createControl: () =>
      import('./control-host.svelte').then((host) => host.createShellControl({ caller: 'bridge' })),
    ask: askBridgeApproval,
    // Copy prompt hands its work to an outside AI (docs/spec/ai.md, One AI at a time)
    refuses: () => aiInUse() === 'app' && !ai.prompt,
    onAllowed: () => {
      if (!ai.prompt) chooseAi('outside')
    },
    panelRuns,
    // the real path each tab knows: an outside tool's, or the desktop app's file handle
    tabPaths: () =>
      workspace.tabs.map((tab) => {
        const path = tab.agentPath ?? (tab.file ? platform.files.path?.(tab.file.id) : undefined)
        return { tabId: tab.id, title: tab.title, dirty: tab.dirty, ...(path ? { path } : {}) }
      }),
    caselessPaths: /Win|Mac/i.test(navigator.platform || navigator.userAgent),
    onClients(names, finishing) {
      bridges.set(bridge, { names, finishing })
      publish()
    },
  })
  bridges.set(bridge, { names: [], finishing: false })
  onAppChosen(releaseAll)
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
