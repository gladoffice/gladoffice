// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// Showing a page never changes its boxes' stored scale, so that a page nobody visited exports
// like one that was visited (docs/spec/agent-editors.md, CJK line breaking).
import { flushSync, mount, unmount } from 'svelte'
import { expect, it, vi } from 'vitest'
import { createText } from '../../utils/factory'
import TextBody from './TextBody.svelte'

const onTextFit = vi.hoisted(() => vi.fn())
vi.mock('./bridge', async (load) => ({
  ...(await load<typeof import('./bridge')>()),
  hasRenderBridge: () => true,
  getRenderBridge: () => ({ onTextFit, onTextHeight: () => undefined }),
}))
vi.mock('./boxHeight', () => ({ boxHeight: () => 72 }))

it('a stored Korean box that overflows keeps its scale when it is shown', () => {
  const el = createText({
    text: '고등학교 교과과정 안내자료',
    width: 138,
    height: 48,
    autoHeight: false,
    autofit: 'shrink',
  })
  const app = mount(TextBody, { target: document.body, props: { el } })
  flushSync()
  void unmount(app)
  expect(onTextFit).not.toHaveBeenCalled()
})
