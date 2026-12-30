// SPDX-License-Identifier: Apache-2.0
// docs/spec/architecture.md, Trusted Types (step 2, the collection run)
import { describe, expect, it } from 'vitest'
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { REPORT_PATH, reportLines, ttReportCollector, withReportUri } from '../config/tt-report'

const POLICY = "require-trusted-types-for 'script'; trusted-types svelte-html"
const REPORT = {
  'csp-report': {
    'document-uri': 'http://127.0.0.1:4174/editor.html',
    'violated-directive': 'require-trusted-types-for',
    'blocked-uri': 'trusted-types-sink',
    'line-number': 1,
    'column-number': 53,
    'source-file': 'http://127.0.0.1:4174/assets/docs-AbC123.js',
    'script-sample': 'Element innerHTML|<b>x</b>',
    disposition: 'report',
  },
}

describe('Trusted Types collector', () => {
  it('sends the policy to the collector and keeps the rest as it is', () => {
    expect(withReportUri(POLICY)).toBe(`${POLICY}; report-uri /__tt-report`)
    // the converter's files have two policies
    expect(withReportUri(`${POLICY}, connect-src 'self';`)).toBe(
      `${POLICY}; report-uri /__tt-report, connect-src 'self'; report-uri /__tt-report`,
    )
  })

  it('writes one line per report, from report-uri and from the Reporting API', () => {
    const [line] = reportLines(JSON.stringify(REPORT), 't')
    expect(JSON.parse(line!)).toEqual({
      time: 't',
      document: 'http://127.0.0.1:4174/editor.html',
      directive: 'require-trusted-types-for',
      blocked: 'trusted-types-sink',
      source: 'http://127.0.0.1:4174/assets/docs-AbC123.js',
      line: 1,
      column: 53,
      sample: 'Element innerHTML|<b>x</b>',
      disposition: 'report',
    })
    const batch = [
      { type: 'csp-violation', body: { effectiveDirective: 'trusted-types', sample: 'x' } },
    ]
    expect(JSON.parse(reportLines(JSON.stringify(batch))[0]!).sample).toBe('x')
    expect(reportLines('not json')).toEqual([])
  })

  it('in the preview, adds the endpoint to pages and stores what is POSTed to it', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'gladoffice-tt-'))
    const file = join(dir, 'tt.jsonl')
    const collector = ttReportCollector(file)
    const server = createServer((request: IncomingMessage, response: ServerResponse) => {
      // the _headers middleware runs first
      if (request.url !== '/frame') response.setHeader('Content-Security-Policy', POLICY)
      collector(request, response, () => response.end('page'))
    })
    await new Promise<void>((done) => server.listen(0, '127.0.0.1', done))
    const { port } = server.address() as { port: number }
    try {
      const page = await fetch(`http://127.0.0.1:${port}/editor.html`)
      expect(page.headers.get('content-security-policy')).toBe(withReportUri(POLICY))
      // a path whose rule detaches the policy gets none
      const frame = await fetch(`http://127.0.0.1:${port}/frame`)
      expect(frame.headers.get('content-security-policy')).toBeNull()
      const posted = await fetch(`http://127.0.0.1:${port}${REPORT_PATH}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/csp-report' },
        body: JSON.stringify(REPORT),
      })
      expect(posted.status).toBe(204)
      const lines = readFileSync(file, 'utf8').trim().split('\n')
      expect(lines).toHaveLength(1)
      expect(JSON.parse(lines[0]!).sample).toBe('Element innerHTML|<b>x</b>')
    } finally {
      server.close()
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it('only the preview configuration uses it, so nothing of it reaches the bundle', () => {
    const walk = (dir: string): string[] =>
      readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
        e.isDirectory() ? walk(join(dir, e.name)) : [join(dir, e.name)],
      )
    for (const path of walk(resolve('src')))
      expect(readFileSync(path, 'utf8'), path).not.toContain('tt-report')
    expect(readFileSync(resolve('config/production-preview-headers.ts'), 'utf8')).toContain(
      'GLADOFFICE_TT_REPORT',
    )
  })
})
