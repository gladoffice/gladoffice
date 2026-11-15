// SPDX-License-Identifier: Apache-2.0
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { sharedHelpers, uiShapes } from '../config/shared-helpers'

const repo = resolve(__dirname, '../../..')

describe('shared helpers in the svelte chunk', () => {
  it('the Trusted Types policy joins the svelte chunk with the other shared helpers, and none of them imports anything', () => {
    const files = [
      'packages/ui/src/scroll-into-view.ts',
      'packages/platform/src/yield-to-main.ts',
      'packages/platform/src/trusted-types.ts',
      // the worker task runner Audio, Music and Image open with: its own 1 KB chunk put
      // Audio's first open one request over its budget once the Beta editors shared it
      'packages/platform/src/worker-task.ts',
      // the menu placement every right-click menu uses: its own 3 KB chunk put Slides,
      // Design and Music one request over their budgets (and cost the shell a request)
      'packages/ui/src/menu-position.ts',
      // the design editor's capability registry (type imports only): here it adds no request
      // to Design's and Slides' first opens (architecture.md, Artboard capabilities)
      'packages/artboard/src/host/capabilities.ts',
      // the design editor's id helper: on its own once the island's entry imports the chart
      // renderer, one request more in Design's and Slides' openings
      'packages/artboard/src/utils/id.ts',
      // the reuse audit's helpers that several first opens share: each was a chunk of its
      // own, one request more in Docs, Sheets, Code, Music, Audio, PDF, SVG, Image and the
      // viewers' openings
      'packages/platform/src/escape.ts',
      'packages/platform/src/base64.ts',
      'packages/platform/src/lazy-agent-surface.ts',
      'packages/ui/src/editable-target.ts',
    ]
    for (const file of files) {
      expect(sharedHelpers.test(`/repo/${file}`)).toBe(true)
      expect(readFileSync(resolve(repo, file), 'utf8')).not.toMatch(
        /^\s*import\s(?!type\s)[^'"]*['"]/m,
      )
    }
    // the viewers' lazy dictionaries import only `@gladoffice/i18n`, which is in that chunk
    const lazyStrings = 'packages/i18n/src/lazy-strings.ts'
    expect(sharedHelpers.test(`/repo/${lazyStrings}`)).toBe(true)
    expect(
      [
        ...readFileSync(resolve(repo, lazyStrings), 'utf8').matchAll(
          /^\s*import\s(?!type\s)[^'"]*['"]([^'"]+)['"]/gm,
        ),
      ].map((match) => match[1]),
    ).toEqual(['./index'])
    // the package part path loads on use only (PowerPoint and 3D import)
    expect(sharedHelpers.test('/repo/packages/platform/src/part-path.ts')).toBe(false)
    expect(sharedHelpers.test('/repo/packages/platform/src/trusted-types.test.ts')).toBe(false)
    expect(sharedHelpers.test('/repo/packages/platform/src/timed-worker.ts')).toBe(false)
    expect(sharedHelpers.test('/repo/packages/ui/tests/menu-position.test.ts')).toBe(false)
  })
})

describe('the shapes chunk', () => {
  it('the shape gallery and its clip paths are one chunk, and nothing else joins it', () => {
    expect(uiShapes.test('/repo/packages/ui/src/shape-clip.ts')).toBe(true)
    expect(uiShapes.test('/repo/packages/ui/src/shape-library.ts')).toBe(true)
    expect(uiShapes.test('/repo/packages/ui/src/shape-library.test.ts')).toBe(false)
    expect(uiShapes.test('/repo/packages/pptx-render/src/preset-geometry.ts')).toBe(false)
    expect(sharedHelpers.test('/repo/packages/ui/src/shape-clip.ts')).toBe(false)
  })
})
