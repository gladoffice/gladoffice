// SPDX-License-Identifier: Apache-2.0
// Reactive stand-ins for the shell modules the dock reads.
import type { AgentSession } from '@gladoffice/ai-web/agent-session'
import type { AgentLaunchRequest, RecentFile } from '@gladoffice/platform'

export class FakeTab {
  agentSession = $state<AgentSession | undefined>()
  agentLaunch = $state<AgentLaunchRequest | undefined>()
  mounted = $state(true)
  failure = $state<string | true | undefined>()
  agentFailed = $state(false)
  agentMount:
    | {
        surface?: unknown
        available?: boolean
        attachments?: unknown
        editQueue?: unknown
        releaseSelection?(id: string): void
        abandonWriter?(): void
      }
    | undefined = undefined
  /** what the editor reported with `onAnnotate` */
  annotate = $state.raw<{ offered: boolean; active: boolean } | undefined>()
  editRev = $state(0)
  sent: unknown[] = []
  send(message: unknown) {
    this.sent.push(message)
  }
  constructor(
    readonly id: string,
    readonly kind: string,
    readonly agentSessionId: string,
  ) {}
}
export const workspace = $state<{ tabs: FakeTab[]; active: string }>({ tabs: [], active: 'home' })
export const recent = $state<{
  files: RecentFile[]
  loaded: boolean
  sort: 'date' | 'name'
  starred: string[]
}>({ files: [], loaded: false, sort: 'date', starred: [] })
export const ai = $state({ available: true })
export const activeTab = () => workspace.tabs.find((tab) => tab.id === workspace.active)
export const lang = $state({ current: 'en' })
export const theme = $state({ effective: 'light' as 'light' | 'dark' })
