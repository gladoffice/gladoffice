// SPDX-License-Identifier: Apache-2.0
// The canvas kind's decorations on the page and in the video export (docs/spec/fly-through.md,
// 10.4 and 5): the page's loader sets their pictures, the worker's loader never imports them.
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { canvasArt, setCanvasArt } from './canvas/paint'

const source = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8')

describe('canvas art', () => {
  it('the page loads the canvas kind with its decorations, the plain loader without', async () => {
    setCanvasArt(null)
    const { loadFlyThroughKind } = await import('./load')
    await loadFlyThroughKind('canvas')
    expect(canvasArt()).toBeNull()
    const { loadFlyThroughKindWithArt } = await import('./load-art')
    await loadFlyThroughKindWithArt('canvas')
    const { canvasArt: art } = await import('./canvas/art')
    expect(canvasArt()).toBe(art)
    // the kinds' cold imports take seconds under a loaded machine
  }, 30_000)

  it("the video export's worker modules never reach the art, its page side draws the fly-through with it", () => {
    // the worker loads the kinds for their planes (fly-through.ts, run.ts); the art measures text with
    // a component, which the worker's bundle cannot hold
    expect(source('./load.ts')).not.toMatch(/canvas\/art/)
    expect(source('../export/video/fly-through.ts')).not.toMatch(
      /from '[^']*(load-art|canvas\/art)'/,
    )
    expect(source('../export/video/run.ts')).not.toMatch(
      /from '[^']*(fly-through-picture|load-art)'/,
    )
    // the page side: the fly-through's picture is the stills' drawing, which loads the kinds with
    // the decorations
    expect(source('../export/video/fly-through-picture.ts')).toMatch(
      /from '\.\.\/\.\.\/fly-through\/still'/,
    )
    expect(source('./still.ts')).toMatch(/loadFlyThroughKindWithArt/)
    expect(source('../export/video/index.ts')).toMatch(/from '\.\/fly-through-picture'/)
  })
})
