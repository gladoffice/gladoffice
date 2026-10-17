// SPDX-License-Identifier: Apache-2.0
export type Provider = 'anthropic' | 'openai' | 'gemini' | 'custom'
export interface AiConfiguration {
  provider: Provider
  apiKey: string
  model: string
  /** Only custom endpoints accept a base URL, ending at the API version, e.g. /v1. */
  baseUrl?: string
  remember: boolean
  /** Who answers decisions (docs/spec/ai.md, Decisions); absent, the chat model. */
  decisions?: DecisionProvider
}
/**
 * Jev with the user's key (same Remember and Forget): through OpenRouter, or TypeSafe's
 * own API in the desktop app only (browsers are refused there by CORS).
 */
export interface DecisionProvider {
  via: 'jev-openrouter' | 'jev-typesafe'
  apiKey: string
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
      results: {
        id: string
        name: string
        output: string
        isError?: boolean | undefined
        /** a tool's pictures (docs/spec/ai.md, Images in tool results) */
        images?: { base64: string; mime: string }[] | undefined
      }[]
    }
export interface CompletionRequest {
  system: string
  messages: Message[]
  tools?: ToolDefinition[] | undefined
  /** Force a call of this tool (a structured answer); omitted, the model chooses. */
  toolChoice?: string | undefined
  maxTokens?: number | undefined
}
/** Token counts as the provider reported them; a count it did not report is absent. */
export interface CompletionUsage {
  inputTokens?: number
  outputTokens?: number
  /** Prompt tokens read from the provider's prompt cache. */
  cacheReadTokens?: number
  /** Prompt tokens written to the cache (Anthropic only). */
  cacheWriteTokens?: number
}
export interface Completion {
  text: string
  toolCalls: ToolCall[]
  stopReason: string
  usage?: CompletionUsage
}
export const PROVIDERS: readonly Provider[] = ['anthropic', 'openai', 'gemini', 'custom']
