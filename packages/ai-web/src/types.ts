// SPDX-License-Identifier: Apache-2.0
import type { SealedKey } from './key-seal'
/**
 * `acp`: the user's own local agent, with no key or model (docs/spec/ai-acp.md); `prompt`:
 * every send copies a prompt for the user's own MCP-connected AI tool (docs/spec/ai-copy-prompt.md).
 */
export type Provider = 'anthropic' | 'openai' | 'gemini' | 'custom' | 'acp' | 'prompt'
export interface AiConfiguration {
  provider: Provider
  apiKey: string
  model: string
  /** Only custom endpoints accept a base URL, ending at the API version, e.g. /v1. */
  baseUrl?: string
  /**
   * DeepSeek endpoints only: true Always on, false Always off, absent Auto, where the
   * editor decides (docs/spec/ai.md, Thinking).
   */
  thinking?: boolean
  /**
   * Custom endpoints only: whether the model reads pictures, as the user ticked it (or Test
   * connection found it); absent, a known model id decides (docs/spec/ai.md, Pictures).
   */
  pictures?: boolean
  /** Local agents only: the agent list's id (`acp-agents.ts`). */
  agent?: string
  /**
   * The key passed a connection test, or the local agent's command was found, when this
   * configuration was saved: it is usable (docs/spec/ai.md, Usable configuration).
   */
  verified?: boolean
  remember: boolean
  /**
   * A remembered key encrypted with a passphrase, in storage instead of `apiKey`
   * (docs/spec/ai.md, Encrypt the API key with a passphrase); never given to an editor frame.
   */
  sealed?: SealedKey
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
  /** Cut off by the output limit: never run; the agent loop asks for smaller calls. */
  truncated?: boolean | undefined
  /** Arguments that are not valid JSON: never run; the agent loop asks for them again. */
  inputError?: string | undefined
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
  /** Whether the editor wants the model to think, when the configuration says Auto. */
  thinking?: boolean | undefined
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
  /** The turn's reasoning text, where the endpoint wants it echoed back (DeepSeek). */
  reasoning?: string
}
export const PROVIDERS: readonly Provider[] = [
  'anthropic',
  'openai',
  'gemini',
  'custom',
  'acp',
  'prompt',
]
