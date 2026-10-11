// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
export interface PickImageResult {
  /** raw image bytes, base64 encoded */
  base64: string
  mime: string
  name: string
}

// ---- agent protocol: canonical types live in @gladoffice/agent-core ----

export type {
  AgentMessage,
  AgentToolCall,
  AgentToolDef,
  AgentToolResult,
} from '@gladoffice/agent-core'

/** an open docs tab, for View → Switch Tab */
export interface DocsTabInfo {
  id: string
  title: string
  focused: boolean
}

export type ZoteroCommand =
  'addEditCitation' | 'addEditBibliography' | 'refresh' | 'setDocPrefs' | 'removeCodes'

export type ZoteroCommandErrorCode =
  'connection-refused' | 'unsupported-command' | 'operation-failed'

export interface ZoteroCommandResult {
  ok: boolean
  errorCode?: ZoteroCommandErrorCode
  error?: string
}

export interface ZoteroRendererRequest {
  requestId: string
  command: string
  args: unknown[]
}

export interface ZoteroRendererResponse {
  requestId: string
  ok: boolean
  result?: unknown
  error?: string
}
