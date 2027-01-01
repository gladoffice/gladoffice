// SPDX-License-Identifier: Apache-2.0
// docs/spec/translate-offline.md, The worker.
import { expect, it, vi } from 'vitest'
import type { OfflineRequest } from '../src/api'
import { translateHandler, type TranslateReply } from '../src/protocol'

const folders = { folder: 'https://app.example/cutout/1/', site: 'https://app.example/' }
const request = (route: string[], ...texts: string[]): OfflineRequest => ({
  route,
  texts: texts.map((text) => ({ text, html: false })),
})
function worker(translate = (text: string) => text.toUpperCase()) {
  const replies: TranslateReply[] = []
  const open = vi.fn(async () => ({
    translate: ({ text }: { text: string }) => translate(text),
  }))
  const handle = translateHandler(open, (reply) => replies.push(reply))
  const send = (id: number, asked: OfflineRequest) =>
    handle({ type: 'translate', id, request: asked, ...folders })
  return { replies, open, handle, send }
}

it('keeps the engine of a route, and opens another for another', async () => {
  const { send, open, replies } = worker()
  await Promise.all([send(1, request(['fr-en'], 'a', 'b')), send(2, request(['fr-en'], 'c'))])
  expect(open).toHaveBeenCalledTimes(1)
  await send(3, request(['fr-en', 'en-de'], 'd'))
  expect(open).toHaveBeenCalledTimes(2)
  expect(replies).toEqual([
    { type: 'result', id: 1, texts: ['A', 'B'] },
    { type: 'result', id: 2, texts: ['C'] },
    { type: 'result', id: 3, texts: ['D'] },
  ])
})

it('a cancel stops between two texts and keeps the engine', async () => {
  const { send, handle, open, replies } = worker((text) => {
    if (text === 'stop') void handle({ type: 'cancel', id: 1 })
    if (text === 'never') throw new Error('went on')
    return text
  })
  await send(1, request(['fr-en'], 'stop', 'never'))
  await send(2, request(['fr-en'], 'again'))
  expect(replies).toEqual([
    { type: 'error', id: 1, message: 'AbortError' },
    { type: 'result', id: 2, texts: ['again'] },
  ])
  expect(open).toHaveBeenCalledTimes(1)
})

it('models that did not open are asked for again', async () => {
  const { send, open, replies } = worker()
  open.mockRejectedValueOnce(new Error('offline'))
  await send(1, request(['fr-en'], 'a'))
  await send(2, request(['fr-en'], 'a'))
  expect(replies).toEqual([
    { type: 'error', id: 1, message: 'offline' },
    { type: 'result', id: 2, texts: ['A'] },
  ])
})
