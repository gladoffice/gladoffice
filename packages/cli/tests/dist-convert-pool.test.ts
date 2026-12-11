// SPDX-License-Identifier: Apache-2.0
// The batch convert's worker pool as the built package runs it (docs/spec/native-compute.md,
// Multi-core batch): workers start only from dist/, so these run the real chunks.
import { spawn, spawnSync } from 'node:child_process'
import { writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { Worker } from 'node:worker_threads'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import { beforeAll, describe, expect, it } from 'vitest'
import { tempDir } from './helpers'

const here = resolve(__dirname, '..')
const bin = join(here, 'bin', 'gladoffice')
const entry = join(here, 'dist', 'lazy-commands-convert-run.mjs')

describe('the built batch convert pool', () => {
  beforeAll(() => {
    // bin/gladoffice builds dist/ in a checkout when it is missing or stale
    const built = spawnSync(process.execPath, [bin, '--version'], { encoding: 'utf8' })
    expect(built.status, built.stderr).toBe(0)
  }, 600_000)

  it('a worker converts its file and never runs the command line itself', async () => {
    const dir = tempDir()
    writeFileSync(join(dir, 'a.md'), '# A\n')
    const worker = new Worker(entry, {
      workerData: { gladofficeConvert: true, cwd: dir, env: process.env },
      stdout: true,
      stderr: true,
    })
    let printed = ''
    worker.stdout.on('data', (chunk: Buffer) => (printed += chunk.toString()))
    worker.stderr.on('data', (chunk: Buffer) => (printed += chunk.toString()))
    try {
      const reply = await new Promise<Record<string, unknown>>((done, fail) => {
        worker.on('message', (message: Record<string, unknown>) => {
          if (!('log' in message) && !('warning' in message)) done(message)
        })
        worker.once('error', fail)
        worker.once('exit', (code) => fail(new Error(`the worker ended (${code})`)))
        worker.postMessage({
          id: 1,
          file: join(dir, 'a.md'),
          to: 'html',
          out: join(dir, 'a.html'),
          args: { positionals: [], flags: {} },
        })
      })
      expect(reply).toMatchObject({ id: 1, done: { output: join(dir, 'a.html') } })
      expect(reply.written).toEqual([join(dir, 'a.html')])
      // the CLI's main() would print its usage or a result
      expect(printed).toBe('')
    } finally {
      await worker.terminate()
    }
  }, 120_000)

  it('an HTTP MCP client gets a download link for every file the workers wrote', async () => {
    const dir = tempDir()
    const server = spawn(process.execPath, [bin, 'mcp', '--http', '0'], {
      cwd: dir,
      env: {
        ...process.env,
        GLADOFFICE_CONVERT_JOBS: '2',
        GLADOFFICE_AUDIT_LOG: 'off',
        GLADOFFICE_ALLOWED_ROOTS: '',
      },
    })
    try {
      const url = await new Promise<string>((done, fail) => {
        let said = ''
        server.stderr.on('data', (chunk: Buffer) => {
          said += chunk.toString()
          const found = /listening on (\S+)\/mcp/.exec(said)
          if (found) done(found[1]!)
        })
        server.once('exit', (code) => fail(new Error(`the server ended (${code}): ${said}`)))
      })
      const client = new Client({ name: 'test', version: '0' })
      await client.connect(new StreamableHTTPClientTransport(new URL(`${url}/mcp`)))
      try {
        const files = []
        for (const name of ['a.md', 'b.md', 'c.md']) {
          const res = await fetch(`${url}/files/${name}`, { method: 'PUT', body: `# ${name}\n` })
          expect(res.status).toBe(201)
          files.push(((await res.json()) as { url: string }).url)
        }
        const r = await client.callTool({
          name: 'convert',
          arguments: { files, to: 'html', out: 'pages' },
        })
        const text = (r.content as { type: string; text?: string }[]).find(
          (c) => c.type === 'text',
        )?.text
        expect(r.isError, text).not.toBe(true)
        const detail = JSON.parse(text!).detail as { files: string[]; file_urls: string[] }
        expect(detail.files.map((f) => f.split(/[\\/]/).pop())).toEqual([
          'a.html',
          'b.html',
          'c.html',
        ])
        expect(detail.file_urls).toHaveLength(3)
        for (const link of detail.file_urls) expect((await fetch(link)).status).toBe(200)
      } finally {
        await client.close().catch(() => undefined)
      }
    } finally {
      server.kill()
    }
  }, 300_000)
})
