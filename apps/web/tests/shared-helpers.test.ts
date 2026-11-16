// SPDX-License-Identifier: Apache-2.0
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { editorHelpers, sharedHelpers, uiShapes } from '../config/shared-helpers'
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
    ]
    for (const file of files) {
      expect(sharedHelpers.test(`/repo/${file}`)).toBe(true)
      expect(readFileSync(resolve(repo, file), 'utf8')).not.toMatch(
        /^\s*import\s(?!type\s)[^'"]*['"]/m,
      )
    }
    expect(sharedHelpers.test('/repo/packages/platform/src/trusted-types.test.ts')).toBe(false)
    expect(sharedHelpers.test('/repo/packages/platform/src/timed-worker.ts')).toBe(false)
    expect(sharedHelpers.test('/repo/packages/ui/tests/menu-position.test.ts')).toBe(false)
  })
})

describe("the editors' shared helpers", () => {
  it("join the FileMenu chunk the editors open with, not the shell's initial svelte chunk", () => {
    // the reuse audit's helpers: each was a chunk of its own (one request more in many
    // first opens), and in the svelte chunk they cost the shell's first load 0.7 KB Brotli
    const files = [
      'packages/platform/src/escape.ts',
      'packages/platform/src/base64.ts',
      'packages/platform/src/lazy-agent-surface.ts',
      'packages/ui/src/editable-target.ts',
      'packages/i18n/src/lazy-strings.ts',
      // the toast bus Docs and Sheets open with, and the loader of first-use parts (Docs, the
      // artboard editor) that reports to it: each a chunk of its own otherwise
      'packages/ui/src/toast-bus.ts',
      'packages/ui/src/svelte/lazy-part.svelte.ts',
      // the preset shape path data Docs' shapes (first open) and the shapes chunk share
      'packages/ui/src/shape-path.ts',
      // the linked-tab opener Docs' and Sheets' pictures load on use
      'packages/ui/src/linked-picture.ts',
      // the Roman and letter numbering Docs (notes, page numbers) and the design editor's
      // list markers open with
      'packages/i18n/src/numbering.ts',
      // the modal dialog action every editor's dialogs use, and its Tab wrap
      'packages/ui/src/modal.ts',
      'packages/ui/src/dialog-tab.ts',
      // the hex, HSL and HSV colour helpers of Sheets, the PDF, SVG, Music and design editors
      'packages/ui/src/color.ts',
      // the face loader from font bytes Docs and the PDF editor open documents with
      'packages/fonts/src/face.ts',
    ]
    for (const file of files) {
      expect(editorHelpers.test(`/repo/${file}`)).toBe(true)
      expect(sharedHelpers.test(`/repo/${file}`)).toBe(false)
      expect(sharedLibraryChunk(`/repo/${file}`)).toBe('FileMenu')
      // nothing outside @gladoffice/i18n and Svelte, which are in the svelte chunk, and the
      // Tab wrap, which is in this one
      const imports = [
        ...readFileSync(resolve(repo, file), 'utf8').matchAll(
          /^\s*import\s(?!type\s)[^'"]*['"]([^'"]+)['"]/gm,
        ),
      ].map((match) => match[1])
      expect(
        imports.every((name) =>
          ['./index', '@gladoffice/ui/toast-bus', './dialog-tab', 'svelte/events'].includes(name!),
        ),
      ).toBe(true)
    }
    // the package part path loads on use only (PowerPoint and 3D import)
    expect(editorHelpers.test('/repo/packages/platform/src/part-path.ts')).toBe(false)
    expect(editorHelpers.test('/repo/packages/platform/tests/escape.test.ts')).toBe(false)
  })
})

describe("the shell's language helpers", () => {
  it('the OCR language map joins the svelte chunk with the i18n core it imports', () => {
    expect(sharedLibraryChunk('/repo/packages/i18n/src/ocr-languages.ts')).toBe('svelte')
    expect(sharedLibraryChunk('/repo/packages/i18n/src/index.ts')).toBe('svelte')
    const imports = [
      ...readFileSync(resolve(repo, 'packages/i18n/src/ocr-languages.ts'), 'utf8').matchAll(
        /^\s*import\s(?!type\s)[^'"]*['"]([^'"]+)['"]/gm,
      ),
    ].map((match) => match[1])
    expect(imports).toEqual(['./index'])
    expect(sharedLibraryChunk('/repo/packages/i18n/tests/ocr-languages.test.ts')).not.toBe('svelte')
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
