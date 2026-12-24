// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import { newerFormatOf } from '@gladoffice/platform/newer-format'

/** Process exit codes; the JSON error envelope carries the same number as `exit_code`. */
export const EXIT = {
  ok: 0,
  usage: 1,
  file: 2,
  conversion: 3,
  /** needs something this installation lacks: a browser, the app, a model, a library, an add-on */
  unavailable: 4,
  /** a checker run with --fail-on found an issue at that level; the output is the success envelope */
  issues: 5,
} as const

export type ExitCode = (typeof EXIT)[keyof typeof EXIT]

/**
 * The stable error code, finer than the exit code: a program branches on `code`, a person
 * reads `message`. Each code has exactly one exit code (EXIT_CODES); the table is the
 * contract in docs/spec/agent-connector.md (Results and errors), so add sparingly and keep
 * the names stable.
 */
export type ErrorReason = keyof typeof EXIT_CODES

/** Every error code with the one exit code it gives (docs/spec/agent-connector.md, Results and errors). */
export const EXIT_CODES = {
  unknown_command: EXIT.usage,
  unknown_option: EXIT.usage,
  unknown_parameter: EXIT.usage,
  missing_argument: EXIT.usage,
  invalid_argument: EXIT.usage,
  invalid_json: EXIT.usage,
  invalid_usage: EXIT.usage,
  unknown_op: EXIT.usage,
  unknown_field: EXIT.usage,
  op_rejected: EXIT.usage,
  unresolved_placeholder: EXIT.usage,
  target_not_found: EXIT.usage,
  out_of_range: EXIT.usage,
  sheet_not_found: EXIT.usage,
  unsupported: EXIT.usage,
  file_open_in_app: EXIT.usage,
  live_refused: EXIT.usage,
  setup_failed: EXIT.usage,
  file_not_found: EXIT.file,
  invalid_file: EXIT.file,
  newer_format: EXIT.file,
  output_exists: EXIT.file,
  outside_allowed_roots: EXIT.file,
  resource_limit: EXIT.file,
  stale: EXIT.file,
  not_writable: EXIT.file,
  conversion_failed: EXIT.conversion,
  restart_required: EXIT.conversion,
  unavailable: EXIT.unavailable,
  live_unavailable: EXIT.unavailable,
} as const satisfies Record<string, ExitCode>

/**
 * What an `unavailable` error needs (docs/spec/agent-connector.md, Results and errors):
 * a local browser, the GladOffice app, a model, a library, an add-on or a feature switch.
 */
export type Needs =
  | 'browser'
  | 'app'
  | 'model'
  | `library:${'templates' | 'pictures' | 'music' | 'styles' | 'models' | 'svg-assets'}`
  | `addon:${string}`
  | `feature:${string}`

export interface ErrorHints {
  reason?: ErrorReason
  /** one sentence on what to do next, imperative, no trailing period */
  suggestion?: string
}

const DEFAULT_REASON: Record<ExitCode, ErrorReason> = {
  [EXIT.ok]: 'invalid_usage',
  [EXIT.usage]: 'invalid_usage',
  [EXIT.file]: 'file_not_found',
  [EXIT.conversion]: 'conversion_failed',
  [EXIT.unavailable]: 'unavailable',
  // never an error: a checker's findings with --fail-on
  [EXIT.issues]: 'invalid_usage',
}

export class CliError extends Error {
  readonly reason: ErrorReason
  /** the process exit code: always EXIT_CODES[reason] */
  readonly exitCode: ExitCode
  readonly suggestion?: string

  /**
   * `exit` only picks the default code when `hints.reason` is missing; with a reason the
   * exit code comes from EXIT_CODES, so a code never sits under two exit codes.
   */
  constructor(
    exit: ExitCode,
    message: string,
    readonly detail?: Record<string, unknown>,
    hints: ErrorHints = {},
  ) {
    super(message)
    this.name = 'CliError'
    this.reason = hints.reason ?? DEFAULT_REASON[exit]
    this.exitCode = EXIT_CODES[this.reason]
    if (hints.suggestion) this.suggestion = hints.suggestion
  }

  /** the error code, as the envelope's `code` says it (the same as `reason`) */
  get code(): ErrorReason {
    return this.reason
  }
}

/**
 * The `unavailable` error: what the call needs that this installation lacks, how to get it
 * (`install_hint`) and, where the open app can do it, `run_in: "live_tab_execute"`.
 */
export function unavailable(
  message: string,
  needs: Needs,
  opts: {
    suggestion?: string
    install_hint?: string
    run_in?: 'live_tab_execute'
    detail?: Record<string, unknown>
  } = {},
): CliError {
  return new CliError(
    EXIT.unavailable,
    message,
    {
      ...opts.detail,
      needs,
      ...(opts.install_hint ? { install_hint: opts.install_hint } : {}),
      ...(opts.run_in ? { run_in: opts.run_in } : {}),
    },
    { reason: 'unavailable', ...(opts.suggestion ? { suggestion: opts.suggestion } : {}) },
  )
}

/**
 * A file made with a newer GladOffice (a newer major version of its format;
 * docs/format/README.md, Versions and extensions) as the `newer_format` error, or undefined
 * for any other error. Every format's reader gives it, so a command wraps it first.
 */
export function newerFormatError(err: unknown): CliError | undefined {
  const newer = newerFormatOf(err)
  if (!newer) return undefined
  return new CliError(
    EXIT.file,
    err instanceof Error && err.message ? err.message : 'made with a newer GladOffice',
    { format: newer.format, file_schema: newer.fileSchema, app_schema: newer.appSchema },
    {
      reason: 'newer_format',
      suggestion: 'update GladOffice (the CLI and the MCP server) to read this file',
    },
  )
}

/** How to get a local browser, said the same way by every command that needs one. */
export const BROWSER_INSTALL_HINT = 'install Chrome, Chromium or Edge, or set CHROME_PATH to one'

/** Something a program should know about a result that still succeeded. */
export interface Warning {
  code: string
  message: string
  suggestion?: string
}

export interface CommandResult {
  /** `partial`: the file was written but a batch lost ops (see detail.batch / detail.failures) */
  status?: 'ok' | 'partial'
  summary: string
  outputPath?: string
  detail?: Record<string, unknown>
  warnings?: Warning[]
  /** human output: the summary says it all (a table), the detail is for --json */
  summaryOnly?: true
}

/**
 * The success envelope (docs/spec/agent-connector.md, Results and errors). `tool` is the
 * MCP tool's name over MCP and the command path (`slides apply`) on the command line.
 */
export interface JsonOk {
  status: 'ok' | 'partial'
  tool: string
  summary: string
  output_path?: string
  warnings?: Warning[]
  detail?: Record<string, unknown>
}

/** The error envelope: `code` is the stable string, `exit_code` its number (EXIT_CODES). */
export interface JsonError {
  status: 'error'
  tool: string | null
  code: ErrorReason
  exit_code: ExitCode
  message: string
  suggestion?: string
  detail?: Record<string, unknown>
}

export function toJsonOk(tool: string, r: CommandResult): JsonOk {
  return {
    status: r.status ?? 'ok',
    tool,
    summary: r.summary,
    ...(r.outputPath ? { output_path: r.outputPath } : {}),
    ...(r.warnings?.length ? { warnings: r.warnings } : {}),
    ...(r.detail ? { detail: r.detail } : {}),
  }
}

export function toJsonError(tool: string | null, err: CliError): JsonError {
  return jsonError(tool, err.reason, err.message, {
    ...(err.suggestion ? { suggestion: err.suggestion } : {}),
    ...(err.detail ? { detail: err.detail } : {}),
  })
}

/** An error envelope built without a CliError (MCP-side refusals, live app errors). */
export function jsonError(
  tool: string | null,
  code: ErrorReason,
  message: string,
  rest: { suggestion?: string; detail?: Record<string, unknown> } = {},
): JsonError {
  return {
    status: 'error',
    tool,
    code,
    exit_code: EXIT_CODES[code],
    message,
    ...(rest.suggestion ? { suggestion: rest.suggestion } : {}),
    ...(rest.detail ? { detail: rest.detail } : {}),
  }
}

export function formatHuman(r: CommandResult): string {
  const lines = [r.status === 'partial' ? `partial: ${r.summary}` : r.summary]
  if (r.outputPath) lines.push(`  output: ${r.outputPath}`)
  for (const w of r.warnings ?? []) {
    lines.push(`  warning: ${w.message}${w.suggestion ? ` (${w.suggestion})` : ''}`)
  }
  if (r.detail && !r.summaryOnly) {
    for (const [key, value] of Object.entries(r.detail)) {
      if (key === 'batch') {
        lines.push(batchLine(value))
        continue
      }
      const text =
        value !== null && typeof value === 'object' ? JSON.stringify(value) : String(value)
      lines.push(`  ${key}: ${text}`)
    }
  }
  return lines.join('\n')
}

export function formatHumanError(err: CliError): string {
  const lines = [`gladoffice: ${err.message}`]
  if (err.suggestion) lines.push(`  hint: ${err.suggestion}`)
  if (err.detail) {
    const { batch, ...rest } = err.detail
    if (batch !== undefined) lines.push(batchLine(batch))
    if (Object.keys(rest).length) lines.push(`  ${JSON.stringify(rest)}`)
  }
  return lines.join('\n')
}

function batchLine(value: unknown): string {
  const b = value as {
    total: number
    applied: number
    failed: number
    skipped: number
    noop?: number
  }
  const noop = b.noop ? `, ${b.noop} changed nothing` : ''
  return `  batch: ${b.applied} of ${b.total} ops applied${noop}, ${b.failed} failed, ${b.skipped} skipped`
}
