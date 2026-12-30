// SPDX-License-Identifier: Apache-2.0
// The Trusted Types report collector of the production preview (docs/spec/architecture.md,
// Trusted Types, step 2). Only `vite preview` with GLADOFFICE_TT_REPORT=<file> uses it; it
// never reaches the bundle or dist/.
import { appendFileSync } from 'node:fs'
import type { IncomingMessage, ServerResponse } from 'node:http'

export const REPORT_PATH = '/__tt-report'
const HEADER = 'Content-Security-Policy'

/**
 * The policies `_headers` gave a response (a comma between two), sending their reports to the
 * collector.
 * No `'report-sample'`: Chromium rejects it in `require-trusted-types-for` and puts the sink
 * and the first 40 characters into every Trusted Types report anyway.
 */
export function withReportUri(policy: string): string {
  return policy
    .split(',')
    .map((one) => `${one.trim().replace(/;$/, '')}; report-uri ${REPORT_PATH}`)
    .join(', ')
}

/** One JSON line per violation, from a `report-uri` body or a Reporting API batch. */
export function reportLines(body: string, time = new Date().toISOString()): string[] {
  let parsed: unknown
  try {
    parsed = JSON.parse(body)
  } catch {
    return []
  }
  const raw = Array.isArray(parsed)
    ? parsed.map((entry) => (entry as { body?: unknown })?.body)
    : [(parsed as { 'csp-report'?: unknown })?.['csp-report']]
  return raw
    .filter((r): r is Record<string, unknown> => !!r && typeof r === 'object')
    .map((r) =>
      JSON.stringify({
        time,
        document: r['document-uri'] ?? r.documentURL,
        directive: r['violated-directive'] ?? r.effectiveDirective,
        blocked: r['blocked-uri'] ?? r.blockedURL,
        source: r['source-file'] ?? r.sourceFile,
        line: r['line-number'] ?? r.lineNumber,
        column: r['column-number'] ?? r.columnNumber,
        sample: r['script-sample'] ?? r.sample,
        disposition: r.disposition,
      }),
    )
}

type Next = () => void

/**
 * Middleware for the preview server, after the `_headers` one: adds the collector to every
 * policy and appends the POSTed reports to `file`.
 */
export function ttReportCollector(file: string) {
  return (request: IncomingMessage, response: ServerResponse, next: Next): void => {
    const pathname = new URL(request.url ?? '/', 'http://localhost').pathname
    if (pathname === REPORT_PATH && request.method === 'POST') {
      let body = ''
      request.setEncoding('utf8')
      request.on('data', (chunk: string) => (body += chunk))
      request.on('end', () => {
        const lines = reportLines(body)
        if (lines.length) appendFileSync(file, `${lines.join('\n')}\n`)
        response.statusCode = 204
        response.end()
      })
      return
    }
    const policy = response.getHeader(HEADER)
    if (typeof policy === 'string') response.setHeader(HEADER, withReportUri(policy))
    next()
  }
}
