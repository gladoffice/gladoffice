// SPDX-License-Identifier: Apache-2.0
// The real tesseract.js in Node: a start that fails reading its language data ends its thread,
// so the command line exits (docs/spec/pdf-agent.md, OCR without the app).
import { subscribe, unsubscribe } from 'node:diagnostics_channel'
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { Worker } from 'node:worker_threads'
import { expect, it } from 'vitest'
import { createOcrWorker } from '../src/index'

it('a worker whose language data cannot be read is terminated', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'ocr-start-'))
  // a folder where the file should be: reading it fails inside tesseract.js's thread
  mkdirSync(join(dir, 'eng.traineddata.gz'))
  const threads: Worker[] = []
  const spawned = (message: unknown) => threads.push((message as { worker: Worker }).worker)
  subscribe('worker_threads', spawned)
  try {
    await expect(createOcrWorker(['eng'], { langPath: dir, cacheMethod: 'none' })).rejects.toThrow(
      'EISDIR',
    )
    expect(threads).toHaveLength(1)
    await new Promise((resolve) => threads[0]!.once('exit', resolve))
  } finally {
    unsubscribe('worker_threads', spawned)
    rmSync(dir, { recursive: true, force: true })
  }
}, 20_000)
