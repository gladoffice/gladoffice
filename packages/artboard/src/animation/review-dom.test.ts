// SPDX-License-Identifier: Apache-2.0
// Fixes from the motion code review (2026-10-22) that need a DOM.
// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createPage, createText } from '../utils/factory'
import { livePieces, type PieceStep } from './pieces'
import { buildTimeline } from './timeline'

const CTX = { width: 1920, height: 1080, seed: 'review' }

describe('text segments across paragraphs', () => {
  beforeEach(() => {
    Object.assign(HTMLElement.prototype, {
      animate: () => ({ cancel: vi.fn(), pause: vi.fn(), play: vi.fn() }),
    })
  })
  afterEach(() => delete (HTMLElement.prototype as { animate?: unknown }).animate)

  it('words do not run together across paragraphs, in the compiled step or on the page', () => {
    const el = createText({ id: 't', text: 'Alpha one\nBeta two' })
    el.animation = {
      effect: 'text-pop',
      duration: 900,
      delay: 0,
      trigger: 'auto',
      order: 0,
      split: 'word',
    }
    const step = buildTimeline({ ...createPage(), elements: [el] }, CTX).auto[0]!
    expect(step.seg?.n).toBe(4)
    // the blocks a text box draws its paragraphs in have no line break between them
    const root = document.createElement('div')
    root.innerHTML =
      '<div data-el-id="t"><div><div data-para-index="0">Alpha one</div><div data-para-index="1">Beta two</div></div></div>'
    const node = root.firstElementChild as HTMLElement
    const host = {
      css: (f: { o: number }, e: string) => ({ offset: f.o, easing: e }) as Keyframe,
      paused: () => false,
    }
    livePieces(host).mount(node, { ...(step as PieceStep), duration: 900 }, 0)
    const words = [...node.querySelectorAll('span[style*="inline-block"]')].map(
      (s) => s.textContent,
    )
    expect(words).toEqual(['Alpha', 'one', 'Beta', 'two'])
  })
})
