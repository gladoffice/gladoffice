// SPDX-License-Identifier: Apache-2.0
// One LibreOffice per module and page (docs/spec/architecture.md, The converter).
import { afterEach, describe, expect, it, vi } from 'vitest'
import { frameRunner, IDLE_MS, type ConverterFrame, type FromFrame } from '../src/frame'

afterEach(() => {
  vi.useRealTimers()
})

/** Frames that record what they are sent; a test answers for them. */
function fakeFrames() {
  const frames: Array<
    ConverterFrame & { src: string; posted: unknown[]; removed: boolean; send(m: FromFrame): void }
  > = []
  const create = (src: string) => {
    let handler: ((m: FromFrame) => void) | null = null
    const frame = {
      src,
      posted: [] as unknown[],
      removed: false,
      post(message: unknown) {
        frame.posted.push(message)
      },
      listen(h: (m: FromFrame) => void) {
        handler = h
        return () => {
          handler = null
        }
      },
      remove() {
        frame.removed = true
      },
      send(m: FromFrame) {
        handler?.(m)
      },
    }
    frames.push(frame)
    return frame
  }
  return { frames, create }
}

const job = (to: 'docx' | 'odt' = 'docx') => ({
  bytes: new Uint8Array([1, 2, 3]),
  from: 'doc' as const,
  to,
  filter: 'MS Word 2007 XML',
})
const BASE = 'https://gladoffice.org/convert/writer.abc/'
const settle = () => new Promise((resolve) => setTimeout(resolve, 0))
/** the id of the last job a frame was sent */
const lastId = (posted: unknown[]) => (posted.at(-1) as { id: string }).id

describe('the converter frame', () => {
  it('files of one family share one converter frame, one job at a time', async () => {
    const { frames, create } = fakeFrames()
    const runner = frameRunner({ createFrame: create })
    const first = runner.run('writer', BASE, job(), {})
    const second = runner.run('writer', BASE, job('odt'), {})
    await settle()
    expect(frames).toHaveLength(1)
    expect(frames[0]!.src).toBe(`${BASE}runner.html`)
    // nothing is sent before the frame is ready
    expect(frames[0]!.posted).toHaveLength(0)
    frames[0]!.send({ type: 'ready' })
    await settle()
    // the second job waits for the first
    expect(frames[0]!.posted).toHaveLength(1)
    expect(frames[0]!.posted[0]).toMatchObject({
      type: 'job',
      to: 'docx',
      filter: 'MS Word 2007 XML',
    })
    frames[0]!.send({ type: 'done', id: lastId(frames[0]!.posted), bytes: new Uint8Array([9]) })
    expect((await first).bytes).toEqual(new Uint8Array([9]))
    await settle()
    expect(frames[0]!.posted).toHaveLength(2)
    expect(frames[0]!.posted[1]).toMatchObject({ type: 'job', to: 'odt' })
    frames[0]!.send({ type: 'done', id: lastId(frames[0]!.posted), bytes: new Uint8Array([8]) })
    expect((await second).format).toBe('odt')
    // a later file goes to the same frame, which is still ready
    const third = runner.run('writer', BASE, job(), {})
    await settle()
    expect(frames).toHaveLength(1)
    expect(frames[0]!.posted).toHaveLength(3)
    frames[0]!.send({ type: 'done', id: lastId(frames[0]!.posted), bytes: new Uint8Array([7]) })
    await third
    // another family has a frame of its own
    void runner.run('impress', 'https://gladoffice.org/convert/impress.def/', job(), {})
    await settle()
    expect(frames).toHaveLength(2)
    expect(frames[0]!.removed).toBe(false)
  })

  it('a failed or cancelled job drops the frame and the next starts afresh', async () => {
    const { frames, create } = fakeFrames()
    const runner = frameRunner({ createFrame: create })
    const failing = runner.run('writer', BASE, job(), {})
    await settle()
    frames[0]!.send({ type: 'ready' })
    await settle()
    frames[0]!.send({ type: 'error', id: lastId(frames[0]!.posted), message: 'LOWA-FAIL broken' })
    await expect(failing).rejects.toThrow('LOWA-FAIL broken')
    expect(frames[0]!.removed).toBe(true)

    const controller = new AbortController()
    const cancelled = runner.run('writer', BASE, job(), { signal: controller.signal })
    await settle()
    expect(frames).toHaveLength(2)
    frames[1]!.send({ type: 'ready' })
    await settle()
    controller.abort()
    await expect(cancelled).rejects.toMatchObject({ name: 'AbortError' })
    expect(frames[1]!.removed).toBe(true)

    // an answer for another job (another tab's LibreOffice, say) is not this job's
    const next = runner.run('writer', BASE, job(), {})
    await settle()
    frames[2]!.send({ type: 'ready' })
    await settle()
    frames[2]!.send({ type: 'done', id: 'someone-else', bytes: new Uint8Array([1]) })
    frames[2]!.send({ type: 'done', id: lastId(frames[2]!.posted), bytes: new Uint8Array([5]) })
    expect((await next).bytes).toEqual(new Uint8Array([5]))
  })

  it('an idle converter frame is dropped after ten minutes', async () => {
    vi.useFakeTimers()
    const { frames, create } = fakeFrames()
    const runner = frameRunner({ createFrame: create })
    const first = runner.run('writer', BASE, job(), {})
    await vi.advanceTimersByTimeAsync(0)
    frames[0]!.send({ type: 'ready' })
    await vi.advanceTimersByTimeAsync(0)
    frames[0]!.send({ type: 'done', id: lastId(frames[0]!.posted), bytes: new Uint8Array([1]) })
    await first
    // waiting between files is not a job that stopped responding
    await vi.advanceTimersByTimeAsync(IDLE_MS / 2)
    expect(frames[0]!.removed).toBe(false)
    // a job resets the idle clock
    const second = runner.run('writer', BASE, job(), {})
    await vi.advanceTimersByTimeAsync(0)
    frames[0]!.send({ type: 'done', id: lastId(frames[0]!.posted), bytes: new Uint8Array([1]) })
    await second
    await vi.advanceTimersByTimeAsync(IDLE_MS - 1000)
    expect(frames[0]!.removed).toBe(false)
    await vi.advanceTimersByTimeAsync(1000)
    expect(frames[0]!.removed).toBe(true)
  })
})
