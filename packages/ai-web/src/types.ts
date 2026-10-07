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
export const PROVIDER_HELP: Record<Provider, string> = {
  anthropic:
    'Direct requests include Anthropic’s required direct-browser-access header. Your key and chosen text go only to api.anthropic.com.',
  openai:
    'Direct requests go to api.openai.com. OpenAI recommends keeping keys server-side; personal BYOK in a browser exposes your key to scripts and extensions. CORS may vary by endpoint or account.',
  gemini:
    'Direct requests go to generativelanguage.googleapis.com, with the key in a header, never in the URL. Google recommends keeping production keys server-side.',
  custom:
    'Use an endpoint you trust. It must support POST /chat/completions and OPTIONS preflight with your origin, Content-Type, and Authorization allowed. GladOffice cannot bypass CORS. HTTP is allowed only for localhost or 127.0.0.1, subject to browser local-network permissions.',
}
