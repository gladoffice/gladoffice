// SPDX-License-Identifier: Apache-2.0
/**
 * The local agent's Status line in the AI settings (docs/spec/ai-acp.md, Settings): one
 * probe of the host (the agents the user ticked, outside the page) and the chosen agent's
 * answer, with the install, login and setup commands as lines of their own, each with
 * Copy. A command is never inside a translated string.
 */
import type { AgentHost } from '@gladoffice/platform'
import { copyText } from '@gladoffice/platform/error-report'
import { acpAgent } from './acp-agents'
import type { AiPanelKey } from './locales/en'

/** Where the extension and connector are explained (opened in a new tab). */
export const CONNECTOR_PAGE = 'https://gladoffice.com/connector'
/**
 * A conversation that belongs to no document (the shell's, on Home): where the user is and
 * the live workspace tools, for a copied prompt and a local agent's first prompt (English:
 * the model reads it). `connect` is how to call live_connect.
 */
export const noDocumentLines = (where: string, connect: string): string[] => [
  'The user works in GladOffice, an office suite, and asks about the app itself; no document is involved.',
  where,
  `Use the \`gladoffice\` MCP server: call live_status, then ${connect}; live_find_control and live_show_control point the user at a control, and the other live_ workspace tools (live_tabs_list, live_file_open…) open documents and tabs.`,
]
/** The command that installs the connector (the browser's native host, the `gladoffice` program). */
const SETUP_COMMAND = 'npx gladoffice setup'

type AcpStatus =
  | { kind: 'found'; path: string }
  | { kind: 'missing'; install: string | null; login: readonly string[] | null }
  /** The web without the extension (and its connector). */
  | { kind: 'no-extension' }
  /** The desktop app without `gladoffice` on the PATH. */
  | { kind: 'no-connector' }
  /** Local agents are switched off (the extension's or the app's settings). */
  | { kind: 'off' }
  /** On, with no agent ticked. */
  | { kind: 'none-ticked' }

/** One probe of the host: the ticked agents and their paths, or why none can run. */
export interface AcpProbe {
  host?: AgentHost
  found: { entry: string; path: string | null }[]
  /** Set when no agent can run now. */
  problem?: AcpStatus
}

/** Ask the host which agents the user ticked; `web` names what is missing without a host. */
export async function probeAcpAgents(
  find: (() => AgentHost | undefined | Promise<AgentHost | undefined>) | undefined,
  web: boolean,
): Promise<AcpProbe> {
  const missingHost: AcpStatus = { kind: web ? 'no-extension' : 'no-connector' }
  const host = await Promise.resolve(find?.()).catch(() => undefined)
  if (!host) return { found: [], problem: missingHost }
  let answer: Awaited<ReturnType<AgentHost['probe']>>
  try {
    answer = await host.probe()
  } catch {
    return { host, found: [], problem: missingHost }
  }
  if (!answer.enabled) return { host, found: [], problem: { kind: 'off' } }
  const found = answer.found.filter((f) => acpAgent(f.entry))
  if (!answer.mcp) return { host, found, problem: { kind: 'no-connector' } }
  return found.length ? { host, found } : { host, found, problem: { kind: 'none-ticked' } }
}

/** The status line of one ticked agent (the first when `entry` is not ticked). */
export function acpStatusFor(probe: AcpProbe, entry: string): AcpStatus {
  const agent = probe.found.find((f) => f.entry === entry) ?? probe.found[0]
  if (probe.problem || !agent) return probe.problem ?? { kind: 'none-ticked' }
  if (agent.path) return { kind: 'found', path: agent.path }
  const known = acpAgent(agent.entry)
  return { kind: 'missing', install: known?.install ?? null, login: known?.login ?? null }
}

/**
 * Show a status in `box` with DOM text only (no markup from data); `openSettings` (the
 * extension's options page) adds its button to `off` and `none-ticked`.
 */
export function renderAcpStatus(
  box: HTMLElement,
  status: AcpStatus | 'checking',
  t: (key: AiPanelKey, params?: Record<string, string>) => string,
  openSettings?: () => void,
): void {
  const doc = box.ownerDocument
  const line = (text: string) => {
    const p = doc.createElement('p')
    p.textContent = text
    return p
  }
  /** A command line with Copy; `copy` is what Copy puts on the clipboard. */
  const command = (text: string, copy = text) => {
    const p = doc.createElement('p')
    p.className = 'acp-line'
    const code = doc.createElement('code')
    code.dir = 'ltr'
    code.textContent = text
    const button = doc.createElement('button')
    button.type = 'button'
    button.className = 'acp-copy'
    button.textContent = t('copyCommand')
    button.addEventListener('click', () => {
      void copyText(copy).then((copied) => {
        if (copied) button.textContent = t('commandCopied')
      })
    })
    p.append(code, ' ', button)
    return p
  }
  const parts: Node[] = []
  if (status === 'checking') parts.push(line(t('acpChecking')))
  else if (status.kind === 'found') parts.push(line(t('acpFound', { path: status.path })))
  else if (status.kind === 'missing') {
    parts.push(line(t('acpNotFound')))
    if (status.install) parts.push(command(status.install))
    if (status.login)
      parts.push(line(t('acpLogin')), command(status.login.join(' → '), status.login[0]))
  } else if (status.kind === 'no-extension') {
    const link = doc.createElement('a')
    link.href = CONNECTOR_PAGE
    link.target = '_blank'
    link.rel = 'noopener noreferrer'
    link.textContent = t('acpConnectorLink')
    const p = line(`${t('acpNeedsExtension')} `)
    p.append(link)
    parts.push(p, line(t('acpSetup')), command(SETUP_COMMAND))
  } else if (status.kind === 'no-connector')
    parts.push(line(t('acpNeedsConnector')), command(SETUP_COMMAND))
  else {
    parts.push(line(t(status.kind === 'off' ? 'acpOff' : 'acpNoneTicked')))
    if (openSettings) {
      const button = doc.createElement('button')
      button.type = 'button'
      button.className = 'acp-open-settings'
      button.textContent = t('acpOpenSettings')
      button.addEventListener('click', openSettings)
      parts.push(button)
    }
  }
  box.replaceChildren(...parts)
  box.dataset.status = status === 'checking' ? 'checking' : status.kind
}
