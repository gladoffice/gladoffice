// SPDX-License-Identifier: Apache-2.0
/**
 * A long-lived engine child (`engine.mjs --serve`) of one run.mjs worker. Loading the editor's 19 MB
 * bundle and the wasm engine costs more than most workbooks, so the child serves many of them, one at
 * a time over its IPC channel. A job that outlasts its time, a child that dies, and a child that has
 * served `RECYCLE_JOBS` workbooks or grown past `RECYCLE_RSS` are replaced by a fresh one, so that no
 * file inherits another's state for long and a kill by pid still ends a runaway.
 */
import { spawn } from 'node:child_process'

const RECYCLE_JOBS = 40
const RECYCLE_RSS = 2.5 * 1024 ** 3
const READY_MS = 60_000

export class EngineHost {
  /** `script`: engine.mjs; `env`: the child's environment. */
  constructor(script, env) {
    this.script = script
    this.env = env
    this.child = null
    this.jobs = 0
    this.rss = 0
    this.nextId = 0
  }

  /** Starts a child and resolves when it says it is ready. */
  async start() {
    const child = spawn(process.execPath, ['--max-old-space-size=6144', this.script, '--serve'], {
      detached: true,
      stdio: ['ignore', 'ignore', 'pipe', 'ipc'],
      env: this.env,
    })
    child.stderr.on('data', (chunk) => {
      child.log = `${child.log ?? ''}${chunk}`.slice(-4000)
    })
    child.exited = false
    child.on('exit', () => {
      child.exited = true
    })
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('engine child did not start')), READY_MS)
      child.once('message', () => {
        clearTimeout(timer)
        resolve()
      })
      child.once('exit', (code) => {
        clearTimeout(timer)
        reject(
          new Error(`engine child exited ${code}: ${(child.log ?? '').trim().split('\n').pop()}`),
        )
      })
    })
    this.child = child
    this.jobs = 0
    this.rss = 0
  }

  /** Kills the child's process group by pid. */
  stop() {
    const child = this.child
    this.child = null
    if (!child || child.exited) return
    try {
      process.kill(-child.pid, 'SIGKILL')
    } catch {
      // gone already
    }
  }

  /**
   * Runs one workbook: `{ file, outDir, options }`. Resolves with how it ended, `null` when the child
   * answered: a message for a timeout, a crash or an abort (the files it wrote stay).
   */
  async run(job, { timeout, signal }) {
    if (!this.child || this.child.exited || this.jobs >= RECYCLE_JOBS || this.rss > RECYCLE_RSS) {
      this.stop()
      await this.start()
    }
    const child = this.child
    const id = ++this.nextId
    return new Promise((resolve) => {
      const finish = (ended) => {
        clearTimeout(timer)
        signal?.removeEventListener('abort', abort)
        child.off('message', onMessage)
        child.off('exit', onExit)
        resolve(ended)
      }
      const kill = (message) => {
        this.stop()
        finish(message)
      }
      const abort = () => kill('engine aborted')
      const timer = setTimeout(() => kill(`engine killed after ${timeout} ms`), timeout)
      const onMessage = (message) => {
        if (message.id !== id) return
        this.jobs++
        this.rss = message.rss ?? 0
        finish(null)
      }
      const onExit = (code) => {
        const log = (child.log ?? '').trim().split('\n')
        const line = log.find((l) => /error|trap|unreachable|memory/i.test(l)) ?? log[0] ?? ''
        this.child = null
        finish(`engine exited ${code}: ${line}`)
      }
      child.on('message', onMessage)
      child.on('exit', onExit)
      if (signal?.aborted) abort()
      else signal?.addEventListener('abort', abort, { once: true })
      child.send({ id, ...job })
    })
  }
}
