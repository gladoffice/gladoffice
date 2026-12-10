// SPDX-License-Identifier: Apache-2.0
// The CLI's batch convert on several cores (docs/spec/native-compute.md, Multi-core batch).
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { MessageChannel } from 'node:worker_threads'
import { describe, expect, it } from 'vitest'
import { parseArgs } from '../src/args'
import { runBatch, type BatchRunner, type ConvertFile } from '../src/commands/convert-batch'
import { BATCH_BYTES } from '@gladoffice/platform/map-limited'
import { jobWeight, serveConversions, workerRunner } from '../src/commands/convert-pool'
import { resolveOutput, withWrites, writeOutput } from '../src/fs'
import type { CommandContext } from '../src/registry'
import { CliError, EXIT } from '../src/result'
import { tempDir } from './helpers'

const wait = (ms: number) => new Promise((done) => setTimeout(done, ms))

function context(cwd: string) {
  const logs: string[] = []
  const ctx: CommandContext = {
    cwd,
    env: process.env,
    log: (line) => logs.push(line),
    warn: () => {},
  }
  return { ctx, logs }
}

/** a runner that converts up to `limit` files at once in this thread */
function parallel(convert: ConvertFile, limit: number, seen: { running: number; most: number }) {
  return {
    run: async (jobs, each) => {
      const results = new Array(jobs.length)
      let next = 0
      await Promise.all(
        Array.from({ length: limit }, async () => {
          while (next < jobs.length) {
            const i = next++
            results[i] = await each(jobs[i]!)
          }
        }),
      )
      return results
    },
    convert: async (...call) => {
      seen.most = Math.max(seen.most, ++seen.running)
      try {
        return await convert(...call)
      } finally {
        seen.running--
      }
    },
  } satisfies BatchRunner
}

describe('the batch convert on several cores', () => {
  it('the report keeps the input order when files finish in another order', async () => {
    const dir = tempDir()
    for (const name of ['a.md', 'b.md', 'bad.md', 'c.md']) writeFileSync(join(dir, name), '# x\n')
    // the first files take longest; bad.md fails
    const convert: ConvertFile = async (file, _to, out) => {
      const name = file.split(/[\\/]/).pop()!
      await wait({ 'a.md': 40, 'b.md': 25, 'bad.md': 10, 'c.md': 1 }[name]!)
      if (name === 'bad.md')
        throw new CliError(EXIT.conversion, 'damaged', undefined, { reason: 'invalid_file' })
      return { output: out!, detail: {} }
    }
    const seen = { running: 0, most: 0 }
    const { ctx, logs } = context(dir)
    const args = parseArgs(['a.md', 'b.md', 'bad.md', 'c.md', '--to', 'html', '--out', 'out'])
    const result = await runBatch(args, ctx, parallel(convert, 3, seen))
    expect(seen.most).toBe(3)
    const detail = result.detail as {
      converted: { output: string }[]
      skipped: { input: string; code: string }[]
    }
    expect(detail.converted.map((c) => c.output.split(/[\\/]/).pop())).toEqual([
      'a.html',
      'b.html',
      'c.html',
    ])
    expect(detail.skipped).toMatchObject([{ code: 'invalid_file', message: 'damaged' }])
    expect(result.status).toBe('partial')
    // progress counts the files started
    expect(logs).toEqual(['1 of 4: a.md', '2 of 4: b.md', '3 of 4: bad.md', '4 of 4: c.md'])
  })

  it("a worker's answer and error reach the batch as the file's result", async () => {
    const { port1, port2 } = new MessageChannel()
    const convert: ConvertFile = async (file, to, out, _args, ctx) => {
      ctx.log(`converting ${file}`)
      if (file === 'bad')
        throw new CliError(EXIT.usage, 'no route', { supported: [] }, { reason: 'unsupported' })
      if (file === 'odd') throw new Error('broken')
      return { output: out!, detail: { to } }
    }
    serveConversions(port2, { gladofficeConvert: true, cwd: '/', env: {} }, convert)
    const ask = (id: number, file: string) =>
      new Promise<unknown>((resolve) => {
        const hear = (reply: { id: number; log?: string }) => {
          if (reply.id !== id || reply.log) return
          port1.off('message', hear)
          resolve(reply)
        }
        port1.on('message', hear)
        port1.postMessage({ id, file, to: 'pdf', out: `/o/${file}.pdf`, args: parseArgs([]) })
      })
    expect(await ask(1, 'good')).toEqual({
      id: 1,
      done: { output: '/o/good.pdf', detail: { to: 'pdf' } },
      written: [],
    })
    expect(await ask(2, 'bad')).toEqual({
      id: 2,
      error: { message: 'no route', reason: 'unsupported', detail: { supported: [] } },
      written: [],
    })
    expect(await ask(3, 'odd')).toMatchObject({
      id: 3,
      error: { message: 'broken', reason: 'conversion_failed' },
    })
    port1.close()
  })

  it('two files that run at once never overwrite one output, and the written files are reported', async () => {
    const dir = tempDir()
    const { port1, port2 } = new MessageChannel()
    // both resolve the missing output, then both write it: the second must be refused
    let resolved = 0
    let bothResolved: () => void
    const ready = new Promise<void>((done) => (bothResolved = done))
    const convert: ConvertFile = async (_file, _to, out, _args, ctx) => {
      const output = resolveOutput(out, ctx, { fresh: true })
      if (++resolved === 2) bothResolved()
      await ready
      writeOutput(output, 'x')
      return { output, detail: {} }
    }
    serveConversions(port2, { gladofficeConvert: true, cwd: dir, env: {} }, convert)
    const out = join(dir, 'scan-01.png')
    const replies: unknown[] = []
    const all = new Promise<void>((done) =>
      port1.on('message', (reply) => {
        replies.push(reply)
        if (replies.length === 2) done()
      }),
    )
    for (const id of [1, 2])
      port1.postMessage({ id, file: 'f', to: 'png', out, args: parseArgs([]) })
    await all
    port1.close()
    expect(replies).toEqual(
      expect.arrayContaining([
        { id: expect.any(Number), done: { output: out, detail: {} }, written: [out] },
        {
          id: expect.any(Number),
          error: expect.objectContaining({ reason: 'output_exists' }),
          written: [],
        },
      ]),
    )
  })

  it('a picture or a Word PDF weighs at least half the bytes budget: two browsers at once', () => {
    const dir = tempDir()
    const docx = join(dir, 'a.docx')
    writeFileSync(docx, 'x')
    expect(jobWeight(docx, 'pdf')).toBe(BATCH_BYTES / 2)
    expect(jobWeight(docx, 'html')).toBe(1)
    expect(jobWeight(join(dir, 'missing.png'), 'webp')).toBe(BATCH_BYTES / 2)
  })

  it('the worker pool runs up to its size at once and a crashed worker fails only its file', async () => {
    const dir = tempDir()
    // a stand-in worker: answers after the time in the file's name; "crash" ends the worker
    const entry = join(dir, 'worker.mjs')
    writeFileSync(
      entry,
      `import { parentPort } from 'node:worker_threads'
parentPort.on('message', ({ id, file, out }) => {
  if (file === 'crash') throw new Error('out of memory')
  if (file === 'exit') process.exit(3)
  setTimeout(() => parentPort.postMessage({ id, done: { output: out, detail: {} }, written: [out] }), Number(file))
})`,
    )
    const { ctx } = context(dir)
    const runner = workerRunner(pathToFileURL(entry), ctx, 2)
    const written = new Set<string>()
    try {
      const started = Date.now()
      const results = await withWrites(
        () =>
          runner.run(['60', '60', '60', 'crash', 'exit', '1'], (file) =>
            runner.convert(file, 'pdf', `/o/${file}`, parseArgs([]), ctx).then(
              (done) => done.output,
              (error: Error) => `failed: ${error.message}`,
            ),
          ),
        written,
      )
      expect(results).toEqual([
        '/o/60',
        '/o/60',
        '/o/60',
        'failed: out of memory',
        "failed: the conversion's worker ended (3)",
        '/o/1',
      ])
      // the workers' files are the command's own: an HTTP client gets a link to each
      expect([...written].sort()).toEqual(['/o/1', '/o/60'])
      // two at once: three 60 ms files take two rounds, not one and not three
      const took = Date.now() - started
      expect(took).toBeGreaterThanOrEqual(110)
    } finally {
      await runner.close?.()
    }
  })
})
