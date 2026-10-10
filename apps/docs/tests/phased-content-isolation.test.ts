// SPDX-License-Identifier: Apache-2.0
import { afterEach, expect, it } from 'vitest'
import {
  cancelPhasedContent,
  isPhasedContentPending,
  setContentPhased,
  waitForFullContent,
  type PhasedContentHost,
} from '@gladoffice/docs-core/phased-content'
import type { PmNode } from '@gladoffice/docs-core/editor/convert'

afterEach(() => cancelPhasedContent())
function stream() {
  const owner = {}
  const queue: (() => void)[] = []
  let count = 0
  const host: PhasedContentHost & { owner: object } = {
    owner,
    setContent: (doc) => {
      count = doc.content?.length ?? 0
    },
    appendNodes: (nodes) => {
      count += nodes.length
    },
    isDestroyed: () => false,
    resetHistory() {},
    setLoading() {},
    getDirty: () => false,
    setDirty() {},
  }
  const doc: PmNode = {
    type: 'doc',
    content: Array.from({ length: 400 }, () => ({ type: 'docParagraph' })),
  }
  setContentPhased(host, doc, (callback) => queue.push(callback))
  return {
    owner,
    get count() {
      return count
    },
    drain: () => {
      while (queue.length) queue.shift()!()
    },
  }
}
it('Docs progressive opens finish independently in different editors', async () => {
  const first = stream(),
    second = stream()
  first.drain()
  expect(first.count).toBe(400)
  expect(second.count).toBe(64)
  second.drain()
  expect(second.count).toBe(400)
  await waitForFullContent()
})
it('Docs progressive cancellation only stops the owning editor', async () => {
  const first = stream(),
    second = stream()
  cancelPhasedContent(first.owner)
  expect(isPhasedContentPending(first.owner)).toBe(false)
  expect(isPhasedContentPending(second.owner)).toBe(true)
  first.drain()
  second.drain()
  expect(first.count).toBe(64)
  expect(second.count).toBe(400)
  await waitForFullContent(second.owner)
})
