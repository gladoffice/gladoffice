// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// A stored shrink scale from before Korean words were kept whole (docs/spec/agent-editors.md,
// CJK line breaking).
import { flushSync, mount, unmount } from 'svelte'
import { expect, it, vi } from 'vitest'
import { createText } from '../../utils/factory'
import TextBody from './TextBody.svelte'

const onTextFit = vi.hoisted(() => vi.fn())
const drawn = vi.hoisted(() => ({ height: 72 }))
vi.mock('./bridge', async (load) => ({
  ...(await load<typeof import('./bridge')>()),
  hasRenderBridge: () => true,
  getRenderBridge: () => ({ onTextFit, onTextHeight: () => undefined }),
}))
vi.mock('./boxHeight', () => ({ boxHeight: () => drawn.height }))

function open(text: string, height: number) {
  onTextFit.mockClear()
  drawn.height = height
  const el = createText({ text, width: 138, height: 48, autoHeight: false, autofit: 'shrink' })
  const app = mount(TextBody, { target: document.body, props: { el } })
  flushSync()
  void unmount(app)
  return onTextFit.mock.calls.length
}

it('an untouched Korean box that overflows is fitted when it is shown, any other keeps its scale', () => {
  expect(open('고등학교 교과과정 안내자료', 72)).toBe(1)
  expect(open('고등학교 교과과정 안내자료', 48)).toBe(0)
  expect(open('高中课程资料', 72)).toBe(0)
  expect(open('School curriculum guide', 72)).toBe(0)
})
