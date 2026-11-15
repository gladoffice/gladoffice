// SPDX-License-Identifier: Apache-2.0
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { sharedHelpers, uiShapes } from '../config/shared-helpers'
import { sharedLibraryChunk } from '../config/shared-library-chunk'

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
      // the reuse audit's helpers that several first opens share: each was a chunk of its
      // own, one request more in Docs, Sheets, Code, Music, Audio, PDF, SVG, Image and the
      // viewers' openings
      'packages/platform/src/escape.ts',
      'packages/platform/src/base64.ts',
      'packages/platform/src/lazy-agent-surface.ts',
      'packages/ui/src/editable-target.ts',
      // the toast bus Docs and Sheets open with: shared with the loader of first-use parts,
      // it became a chunk of its own, one request more in both
      'packages/ui/src/toast-bus.ts',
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
    // the loader of first-use parts (Docs, the artboard editor) imports only Svelte and the
    // toast bus, both in that chunk
    const lazyPart = 'packages/ui/src/svelte/lazy-part.svelte.ts'
    expect(sharedHelpers.test(`/repo/${lazyPart}`)).toBe(true)
    expect(
      [
        ...readFileSync(resolve(repo, lazyPart), 'utf8').matchAll(
          /^\s*import\s(?!type\s)[^'"]*['"]([^'"]+)['"]/gm,
        ),
      ].map((match) => match[1]),
    ).toEqual(['@gladoffice/ui/toast-bus'])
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

describe('the design editor in the export-fonts chunk', () => {
  it('the capability registry and the id helper join a chunk Design and Slides open with, never the shell', () => {
    for (const file of [
      'packages/artboard/src/host/capabilities.ts',
      'packages/artboard/src/utils/id.ts',
    ]) {
      expect(sharedLibraryChunk(`/repo/${file}`)).toBe('export-fonts')
      expect(sharedHelpers.test(`/repo/${file}`)).toBe(false)
      // no imports but types: a manual chunk takes in what its modules import
      expect(readFileSync(resolve(repo, file), 'utf8')).not.toMatch(
        /^\s*import\s(?!type\s)[^'"]*['"]/m,
      )
    }
    expect(sharedLibraryChunk('/repo/packages/artboard/src/utils/factory.ts')).toBeUndefined()
  })
})
