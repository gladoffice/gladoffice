// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// The long actions stay out of the first open; the document queue that runs them is in it
// (docs/spec/image-editor.md, Busy and Budgets: build-24 tier move).
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const source = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8')

describe('Busy out of the first open', () => {
  it('the first open defers the Layers column', () => {
    const editor = source('../src/ImageEditor.svelte')
    expect(editor.match(/from '.*LayersColumn.svelte'/)).toBeNull()
    expect(editor).toContain("import('./editor/LayersColumn.svelte')")
  })

  it('the chunk of the Layers column never waits for the codec', () => {
    for (const file of ['../src/paste.ts', '../src/editor/long-actions.ts'])
      expect(source(file).match(/from '.*\/codec'/), file).toBeNull()
  })

  it('the first open reaches the long actions only through import()', () => {
    for (const file of [
      '../src/editor/pointer.ts',
      '../src/editor/context.ts',
      '../src/editor/actions.ts',
      '../src/ImageEditor.svelte',
    ])
      expect(source(file), file).not.toMatch(/from '\.\/(?:editor\/)?long-actions'/)
    expect(source('../src/editor/pointer.ts')).toMatch(/import\('\.\/long-actions'\)/)
  })
})
