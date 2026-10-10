// SPDX-License-Identifier: Apache-2.0
import type { Lang } from '@gladoffice/i18n'
import type { DesktopApi } from '@gladoffice/docs-core/shared/ipc'
import type { DocumentController } from '../renderer/document-controller.svelte'
import type { DocsAgentWriter } from '../renderer/ai/agent-writer.svelte'
import type { DocsWebHost } from './host'

export interface BrowserDocsProps {
  host: DesktopApi
  webHost: DocsWebHost
  lang: Lang
  aiAvailable: boolean
  markdown: boolean
  onReady(controller: DocumentController): void
  /** Shell writer progress and Keep/Discard controls for the live draft. */
  agentWriter?: DocsAgentWriter | undefined
}
