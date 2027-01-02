// SPDX-License-Identifier: Apache-2.0
import type { Lang } from '@gladoffice/i18n'
import type { DocumentController } from '../renderer/document-controller.svelte'
import type { DocsAgentWriter } from '../renderer/ai/agent-writer.svelte'
import type { MarkdownKeymap } from '../renderer/markdown-keymap'
import type { DocsHost } from './host'

export interface BrowserDocsProps {
  host: DocsHost
  lang: Lang
  aiAvailable: boolean
  markdown: boolean
  /** the keys of a Markdown, text or HTML file, which load with its session */
  markdownKeymap: typeof MarkdownKeymap | undefined
  onReady(controller: DocumentController): void
  /** Shell writer progress and Keep/Discard controls for the live draft. */
  agentWriter?: DocsAgentWriter | undefined
}
