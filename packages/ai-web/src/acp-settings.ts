// SPDX-License-Identifier: Apache-2.0
/**
 * The local agent's Status line in the AI settings (docs/spec/ai-acp.md, Settings): one
 * probe of the chosen command and its answer, with the install, login and setup commands
 * as lines of their own, each with Copy. A command is never inside a translated string.
 */
import type { AgentHost } from '@gladoffice/platform'
import { copyText } from '@gladoffice/platform/error-report'
import { acpAgent, agentCommand } from './acp-agents'
import type { AiPanelKey } from './locales/en'

/** Where the extension and connector are explained (opened in a new tab). */
const CONNECTOR_PAGE = 'https://gladoffice.com/connector'
/** The command that installs the connector (the browser's native host, the `gladoffice` program). */
const SETUP_COMMAND = 'npx gladoffice setup'

type AcpStatus =
  | { kind: 'none' }
  | { kind: 'found'; path: string }
  | { kind: 'missing'; install: string | null; login: readonly string[] | null }
  /** The web without the extension (and its connector). */
  | { kind: 'no-extension' }
  /** The desktop app without `gladoffice` on the PATH. */
  | { kind: 'no-connector' }

/** Look up the chosen agent's program; `web` names what is missing without a host. */
export async function probeAcpAgent(
  find: (() => AgentHost | undefined | Promise<AgentHost | undefined>) | undefined,
  agentId: string,
  custom: string,
  web: boolean,
): Promise<AcpStatus> {
  const missingHost: AcpStatus = { kind: web ? 'no-extension' : 'no-connector' }
  const host = await Promise.resolve(find?.()).catch(() => undefined)
  if (!host) return missingHost
  const command = agentCommand(agentId, custom)
  if (!command) return { kind: 'none' }
  let answer: Awaited<ReturnType<AgentHost['probe']>>
  try {
    answer = await host.probe([command.command])
  } catch {
    return missingHost
  }
  if (!answer.mcp) return { kind: 'no-connector' }
  const path = answer.found[0]
  if (path) return { kind: 'found', path }
  const agent = acpAgent(agentId)
  return { kind: 'missing', install: agent?.install ?? null, login: agent?.login ?? null }
}

/** Show a status in `box` with DOM text only (no markup from data). */
export function renderAcpStatus(
  box: HTMLElement,
  status: AcpStatus | 'checking',
  t: (key: AiPanelKey, params?: Record<string, string>) => string,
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
  box.replaceChildren(...parts)
  box.dataset.status = status === 'checking' ? 'checking' : status.kind
}
