// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// The pages bar's fold (docs/spec/video.md, 2, The pages bar starts folded).
import { describe, expect, it } from 'vitest'
import { ui } from './uiState.svelte'

describe('the pages bar fold', () => {
  it('a video starts with its pages bar folded, a design and a deck do not', () => {
    expect(ui.pagesFolded(true)).toBe(true)
    expect(ui.pagesFolded(false)).toBe(false)
    // each kind keeps its own: unfolding a video's leaves a design's as it was
    ui.togglePages(true)
    expect([ui.pagesFolded(true), ui.pagesFolded(false)]).toEqual([false, false])
    ui.togglePages(false)
    expect([ui.pagesFolded(true), ui.pagesFolded(false)]).toEqual([false, true])
    expect(localStorage.getItem('gladoffice.video.scenesCollapsed')).toBe('0')
    expect(localStorage.getItem('gladoffice.artboard.pagesCollapsed')).toBe('1')
  })
})
