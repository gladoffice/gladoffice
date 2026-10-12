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
