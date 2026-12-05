// SPDX-License-Identifier: Apache-2.0
import type { Lang } from '@gladoffice/i18n'
import type { DocumentController } from '../renderer/document-controller.svelte'
import type { DocsAgentWriter } from '../renderer/ai/agent-writer.svelte'
import type { DocsHost } from './host'

export interface BrowserDocsProps {
  host: DocsHost
  lang: Lang
  aiAvailable: boolean
  markdown: boolean
  /** unsaved as the shell hears it, from the save counter (Quick Access's Save) */
  unsaved?: boolean
  onReady(controller: DocumentController): void
  /** Shell writer progress and Keep/Discard controls for the live draft. */
  agentWriter?: DocsAgentWriter | undefined
}
