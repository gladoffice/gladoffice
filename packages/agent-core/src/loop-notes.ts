// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
// The agent loop's limits, notes, the tool abort race, the runtime preamble and payload redaction (loop.ts).

/**
 * Degenerate-loop guards. Weak models (BYOK/local endpoints especially) can
 * repeat the exact same turn forever or keep issuing failing tool calls; with
 * a large turn budget these must abort early instead of burning it.
 */
export const MAX_IDENTICAL_TURNS = 3
export const MAX_ALL_ERROR_TURNS = 8

/**
 * Backoff schedule for in-place same-turn retries on empty-stream errors.
 * The "(empty stream)" suffix is a cross-layer contract with the provider
 * protocols: the gateway closed the SSE stream without content, tool calls, or
 * message framing — a transient soft-failure. The turn produced nothing and
 * history is untouched, so re-sending the identical request is idempotent;
 * retrying here keeps one gateway hiccup from killing a long multi-tool run.
 */
export const EMPTY_STREAM_RETRY_DELAYS_MS = [1_000, 3_000]
/**
 * A stream that closed while a tool's arguments were still streaming (buffered
 * server-side, cut by a gateway idle timeout) never delivered a tool call, so
 * history is untouched and one replay is safe; it is billed, hence one attempt.
 */
export const TOOL_ARGS_DROP_MARK = 'while sending tool arguments'
export const TOOL_ARGS_DROP_RETRIES = 1

export const TURN_LIMIT_NOTE =
  '[System] The tool-call turn limit for this request has been reached; no more tools may be called this turn. ' +
  'Answer directly from the information already gathered; if the task is unfinished, briefly state what is done and what remains.'

export const TOOL_ABORTED_OUTPUT =
  '(the user stopped the run while this tool was still executing; its result was discarded)'

export const TOOL_ABORTED = Symbol('tool-aborted')

export async function awaitToolOrAbort<T>(
  tool: T | Promise<T>,
  signal: AbortSignal | undefined,
): Promise<T | typeof TOOL_ABORTED> {
  if (!signal) return tool
  if (signal.aborted) return TOOL_ABORTED
  const running = Promise.resolve(tool)
  return new Promise<T | typeof TOOL_ABORTED>((resolve, reject) => {
    const onAbort = (): void => {
      resolve(TOOL_ABORTED)
      running.catch(() => undefined)
    }
    signal.addEventListener('abort', onAbort, { once: true })
    running.then(
      (execution) => {
        signal.removeEventListener('abort', onAbort)
        resolve(execution)
      },
      (error: unknown) => {
        signal.removeEventListener('abort', onAbort)
        reject(error)
      },
    )
  })
}

/**
 * Terminal assistant text when tools mutated the artifact (or an edits-only
 * turn was restored) and the model returned no prose. Must be non-empty so
 * provider message converters never emit empty assistant content, which breaks
 * multi-turn follow-ups (see finishTurn / restore).
 * Exported so apps can substitute a localized / tool-derived summary in the UI.
 */
export const COMPLETED_VIA_TOOLS_TEXT = '(completed tool actions; no text reply)'

/**
 * Model-facing marker of a run the user stopped (Stop, Esc, a tab switch): the next
 * run must not take the task for done (docs/spec/ai.md, Stopping a run).
 */
export const STOPPED_NOTE = '[The user stopped this run; the task is not finished.]'
/**
 * Model-facing marker of a run that failed after it had already run tools: its calls and
 * results stay in history so the next run knows what changed.
 */
export const FAILED_NOTE =
  '[This run ended with an error before it finished; the task is not finished. The tool results above are what was done.]'

const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']

/**
 * Models default to their training-cutoff year without this (e.g. web searches
 * for "... 2024"). Spells out the year: measured against claude-opus-4-7 with the
 * docs prompt, the date alone (front or tail) still produced cutoff-year searches
 * in 6/6 runs; naming the year fixed all. It ends the system prompt, captured once
 * per run, so the prompt before it stays a cacheable prefix. The English weekday
 * keeps "this weekend" from landing a week late (a real-model evaluation, 2026-11-13).
 */
export function runtimePreamble(now = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0')
  const date = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`
  return `Today is ${WEEKDAYS[now.getDay()]}, ${date}; the current year is ${now.getFullYear()}.\n\n`
}

/**
 * Redact secret-looking tokens from an outgoing user message so accidentally
 * pasted API keys, URL credentials, and password assignments don't reach
 * remote model APIs verbatim.
 *
 * Imported from public PR #32 (BuiltByHarshil), with the credential pattern
 * narrowed to URL userinfo (scheme://user:pass@host) so ordinary "a:b@c"
 * prose is never rewritten.
 */
export function sanitizeAgentPayload(payload: string): string {
  return (
    payload
      .replace(
        /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----/g,
        '[REDACTED_PRIVATE_KEY]',
      )
      // Truncated paste: header plus base64 body lines, no END marker.
      .replace(
        /-----BEGIN [A-Z ]*PRIVATE KEY-----(?:\r?\n[A-Za-z0-9+/=]+(?=\r?\n|$))*/g,
        '[REDACTED_PRIVATE_KEY]',
      )
      .replace(/\b(?:sk-|AIza|ghp_|secret_)[A-Za-z0-9_-]{16,}/g, '[REDACTED_API_KEY]')
      .replace(/\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/g, '[REDACTED_API_KEY]')
      .replace(/\bxox[abeoprs]-[A-Za-z0-9-]{10,}/g, '[REDACTED_API_KEY]')
      // The scheme run is bounded for the same reason as the identifier prefix below:
      // an unbounded `[a-z0-9+.-]*` in front of a literal `://` is ambiguous, so every
      // start offset consumed the whole run and backtracked looking for the `://`
      // (measured: 96 KB of hex took ~12s in this regex alone, ~70s for the call).
      // A 30-char scheme covers every registered one; past it the match simply starts
      // mid-scheme, which still redacts the password — only the captured scheme
      // prefix is shorter.
      .replace(/([a-z][a-z0-9+.-]{0,30}:\/\/[^\s:@/]+):[^\s@/]+@/gi, '$1:[REDACTED_CREDENTIALS]@')
      .replace(
        /(password|passwd|secret_key|private_key)(\s*[:=]\s*)["'][^"']+["']/gi,
        '$1$2"[REDACTED_SECURE_TOKEN]"',
      )
      // Unquoted `password=abc123`: the value must be 6+ chars with a non-letter,
      // so "password: is in the vault" prose stays untouched.
      // The identifier prefix is bounded: an unbounded `\w*` in front of the
      // alternation overlaps it, so at every start offset the engine consumed the
      // whole word run and backtracked one character at a time to place the
      // keyword — quadratic in the length of an unbroken [A-Za-z0-9_] run. A user
      // pasting a hex dump or a base64url token froze the renderer for ~70s
      // (measured: 100 KB of hex, this function, one call). 64 chars is far more
      // than any real `my_password`-style prefix and keeps the match set identical.
      .replace(
        /(?<!\/)(\w{0,64}(?:password|passwd|secret_key|private_key))(\s*[:=]\s*)(?=[^\s"',;]*[^A-Za-z\s"',;])[^\s"',;]{6,}/gi,
        '$1$2[REDACTED_SECURE_TOKEN]',
      )
  )
}
