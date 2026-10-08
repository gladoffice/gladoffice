// SPDX-License-Identifier: Apache-2.0
export type Provider = 'anthropic' | 'openai' | 'gemini' | 'custom'
export interface AiConfiguration {
  provider: Provider
  apiKey: string
  model: string
  /** Only custom endpoints accept a base URL, ending at the API version, e.g. /v1. */
  baseUrl?: string
  remember: boolean
}
export interface ToolDefinition {
  name: string
  description: string
  inputSchema: Record<string, unknown>
}
export interface ToolCall {
  id: string
  name: string
  input: Record<string, unknown>
  signature?: string | undefined
}
export type Message =
  | { role: 'user'; text: string; images?: { base64: string; mime: string }[] | undefined }
  | {
      role: 'assistant'
      text: string
      toolCalls?: ToolCall[] | undefined
      reasoning?: string | undefined
    }
  | {
      role: 'tool'
      results: { id: string; name: string; output: string; isError?: boolean | undefined }[]
    }
export interface CompletionRequest {
  system: string
  messages: Message[]
  tools?: ToolDefinition[] | undefined
  maxTokens?: number | undefined
}
export interface Completion {
  text: string
  toolCalls: ToolCall[]
  stopReason: string
}
export const PROVIDERS: readonly Provider[] = ['anthropic', 'openai', 'gemini', 'custom']
