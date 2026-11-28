// SPDX-License-Identifier: Apache-2.0
// The canvas kind's decorations on the page and in the video export (docs/spec/slides-stage.md,
// 10.4 and 5): the page's loader sets their pictures, the worker's loader never imports them.
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { canvasArt, setCanvasArt } from './canvas/paint'

const source = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8')

describe('canvas art', () => {
  it('the page loads the canvas kind with its decorations, the plain loader without', async () => {
    setCanvasArt(null)
    const { loadStageKind } = await import('./load')
    await loadStageKind('canvas')
    expect(canvasArt()).toBeNull()
    const { loadStageKindWithArt } = await import('./load-art')
    await loadStageKindWithArt('canvas')
    const { canvasArt: art } = await import('./canvas/art')
    expect(canvasArt()).toBe(art)
    // the kinds' cold imports take seconds under a loaded machine
  }, 30_000)

  it("the video export's worker modules never reach the art, its page side draws the stage with it", () => {
    // the worker loads the kinds for their planes (stage.ts, run.ts); the art measures text with
    // a component, which the worker's bundle cannot hold
    expect(source('./load.ts')).not.toMatch(/canvas\/art/)
    expect(source('../export/video/stage.ts')).not.toMatch(/from '[^']*(load-art|canvas\/art)'/)
    expect(source('../export/video/run.ts')).not.toMatch(/from '[^']*(stage-picture|load-art)'/)
    // the page side: the stage's picture is the kind's still with the decorations
    expect(source('../export/video/stage-picture.ts')).toMatch(/loadStageKindWithArt/)
    expect(source('../export/video/index.ts')).toMatch(/from '\.\/stage-picture'/)
  })
})
