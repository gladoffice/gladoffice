// SPDX-License-Identifier: Apache-2.0
import { expect, it, vi } from 'vitest'
import { isPlatformCancellation } from '../src/errors'
import { runWorkerTask, untilAborted, wholePercents } from '../src/worker-task'

/** a stand-in Worker the test answers by hand */
function fakeWorker() {
  const worker = {
    onmessage: null as ((event: MessageEvent) => void) | null,
    onerror: null as ((event: ErrorEvent) => void) | null,
    onmessageerror: null as (() => void) | null,
    postMessage: vi.fn(),
    terminate: vi.fn(),
    reply(data: unknown) {
      worker.onmessage?.({ data } as MessageEvent)
    },
  }
  return worker
}

it('a worker task passes its progress on and resolves with the answer', async () => {
  const worker = fakeWorker()
  const shares: number[] = []
  const job = runWorkerTask<{ bytes: number }>(worker as unknown as Worker, 'go', {
    progress: (share) => shares.push(share),
  })
  expect(worker.postMessage).toHaveBeenCalledWith('go', [])
  worker.reply({ progress: 0.4 })
  worker.reply({ bytes: 7 })
  await expect(job).resolves.toEqual({ bytes: 7 })
  expect(shares).toEqual([0.4])
  expect(worker.terminate).toHaveBeenCalledOnce()
})

it('a worker task rejects with its error', async () => {
  const worker = fakeWorker()
  const job = runWorkerTask(worker as unknown as Worker, 'go')
  worker.reply({ error: 'bad input' })
  await expect(job).rejects.toThrow('bad input')
  expect(worker.terminate).toHaveBeenCalledOnce()
})

it('cancelling a worker task terminates the worker and rejects as a cancellation', async () => {
  const worker = fakeWorker()
  const abort = new AbortController()
  const job = runWorkerTask(worker as unknown as Worker, 'go', { signal: abort.signal })
  abort.abort()
  const error = await job.catch((e: unknown) => e)
  expect(isPlatformCancellation(error)).toBe(true)
  expect(worker.terminate).toHaveBeenCalledOnce()
  // a late answer changes nothing
  worker.reply({ bytes: 1 })
})

it('a worker task already cancelled never starts', async () => {
  const worker = fakeWorker()
  const abort = new AbortController()
  abort.abort()
  const error = await runWorkerTask(worker as unknown as Worker, 'go', {
    signal: abort.signal,
  }).catch((e: unknown) => e)
  expect(isPlatformCancellation(error)).toBe(true)
  expect(worker.postMessage).not.toHaveBeenCalled()
})

it('whole percents pass on only a new whole percent', () => {
  const heard: number[] = []
  const hear = wholePercents((share) => heard.push(share))
  ;[0, 0.001, 0.4, 0.404, 0.41, 1].forEach(hear)
  expect(heard).toEqual([0, 0.4, 0.41, 1])
})

it('work that cannot stop is dropped when cancelled', async () => {
  const abort = new AbortController()
  let finish!: (value: number) => void
  const job = untilAborted(new Promise<number>((resolve) => (finish = resolve)), abort.signal)
  abort.abort()
  const error = await job.catch((e: unknown) => e)
  expect(isPlatformCancellation(error)).toBe(true)
  finish(1)
  await expect(untilAborted(Promise.resolve(2), new AbortController().signal)).resolves.toBe(2)
})
