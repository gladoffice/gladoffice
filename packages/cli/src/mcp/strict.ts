// SPDX-License-Identifier: Apache-2.0
// Strict tool inputs: every MCP tool advertises `additionalProperties: false`, and a call
// with a parameter the tool does not have is refused before anything runs
// (docs/spec/ai.md, Outside agents: CLI and MCP). A misspelt `dry_run` must never turn a
// trial into an edit in place.
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { z } from 'zod'
import { jsonError, type JsonError } from '../result'
import { didYouMean } from '../suggest'
import type { ResolvedTool, ZodShape } from './tools'

/**
 * The tool's input schema. The zod object lets extra keys through so the handler can answer
 * with a structured `unknown_parameter` error (the SDK's own message is plain text); the
 * advertised JSON schema is strict.
 */
export function strictInput<S extends ZodShape>(shape: S): z.ZodObject<S> {
  // typed as the plain object: the handler checks the extra keys before it reads any
  return z
    .object(shape)
    .catchall(z.unknown())
    .meta({ additionalProperties: false }) as unknown as z.ZodObject<S>
}

/** The `unknown_parameter` error for keys of `args` outside `known`, or undefined when every key is known. */
export function unknownParameters(
  tool: string,
  args: Record<string, unknown> | undefined,
  known: Iterable<string>,
): JsonError | undefined {
  const names = [...known]
  const unknown = Object.keys(args ?? {}).filter((key) => !names.includes(key))
  if (!unknown.length) return undefined
  const guess = didYouMean(unknown[0]!, names)
  const list = names.length ? names.join(', ') : 'none'
  return jsonError(
    tool,
    'unknown_parameter',
    `unknown parameter${unknown.length > 1 ? 's' : ''} for ${tool}: ${unknown.join(', ')}; nothing was run`,
    {
      suggestion: guess
        ? `did you mean \`${guess}\`? (parameters: ${list})`
        : `use only the parameters the tool lists: ${list}`,
      detail: { unknown, parameters: names },
    },
  )
}

const REFUSED = Symbol('refused arguments')

interface ToolEntry {
  inputSchema?: {
    shape?: Record<string, unknown>
    safeParse?: (value: unknown) => {
      success: boolean
      error?: { issues: { path: PropertyKey[]; message: string }[] }
    }
  }
}
/** The SDK's two steps of a tool call (@modelcontextprotocol/sdk server/mcp.js). */
interface CallSteps {
  validateToolInput(tool: ToolEntry, args: unknown, name: string): Promise<unknown>
  executeToolHandler(tool: ToolEntry, args: unknown, extra: unknown): Promise<unknown>
}

/**
 * Arguments that do not fit a tool's schema answered with the error envelope, as an unknown
 * parameter is (docs/spec/agent-connector.md, Argument errors): the SDK's own refusal is a
 * plain `-32602` text. A misnamed parameter is `unknown_parameter` first, since the required
 * one it stands for is then missing too.
 */
export function envelopeArgumentErrors(server: McpServer): void {
  const steps = server as unknown as CallSteps
  for (const step of ['validateToolInput', 'executeToolHandler'] as const)
    if (typeof steps[step] !== 'function')
      throw new Error(`the MCP SDK has no McpServer.${step}: update envelopeArgumentErrors`)
  const validate = steps.validateToolInput.bind(server)
  const execute = steps.executeToolHandler.bind(server)
  steps.validateToolInput = async (tool, args, name) => {
    const schema = tool.inputSchema
    const parsed = schema?.safeParse?.(args ?? {})
    if (!parsed || parsed.success) return validate(tool, args, name)
    const issues = parsed.error?.issues ?? []
    const params = issues.map((i) => `\`${i.path.map(String).join('.') || 'arguments'}\``)
    const refused =
      unknownParameters(
        name,
        args as Record<string, unknown> | undefined,
        Object.keys(schema?.shape ?? {}),
      ) ??
      jsonError(
        name,
        'invalid_argument',
        `${issues.map((i, n) => `${params[n]}: ${i.message}`).join('; ')}; nothing was run`,
        { suggestion: `fix ${[...new Set(params)].join(', ')} as the tool's schema describes` },
      )
    return { [REFUSED]: refused }
  }
  steps.executeToolHandler = async (tool, args, extra) => {
    const refused = (args as { [REFUSED]?: JsonError } | undefined)?.[REFUSED]
    if (!refused) return execute(tool, args, extra)
    return {
      isError: true,
      content: [{ type: 'text', text: JSON.stringify(refused) }],
      structuredContent: { ...refused },
    }
  }
}

/**
 * Parameters that are ways of giving one command option (create_docx: markdown, html or
 * from): more than one in a call is refused instead of one being dropped silently.
 */
export function rivalParameters(
  tool: ResolvedTool,
  args: Record<string, unknown> | undefined,
): JsonError | undefined {
  const given = (key: string) => args?.[key] !== undefined && args[key] !== null
  const byOption = new Map<string, string[]>()
  for (const p of tool.params) byOption.set(p.option, [...(byOption.get(p.option) ?? []), p.key])
  for (const keys of byOption.values()) {
    const both = keys.filter(given)
    if (both.length < 2) continue
    return jsonError(
      tool.name,
      'invalid_argument',
      `${tool.name} takes one of ${keys.join(', ')}; this call gave ${both.join(' and ')}; nothing was run`,
      { suggestion: `send only one of ${keys.join(', ')}`, detail: { given: both } },
    )
  }
  return undefined
}
