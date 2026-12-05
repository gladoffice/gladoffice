// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// The fit each kind comes up with on a new file, an opened file and a template taken again
// (docs/spec/editors/design-editing.md, The fit a document comes up with). jsdom's canvas has
// no size, so the fit stays pending and `editor.fitMode` names it.
import { flushSync } from 'svelte'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { mountEditor, type ArtboardEditorContext } from '../mount'
import { editor } from '../store/editorStore.svelte'
import type { DocKind, Template } from '../types'
import { createDocument, createPage, createShape } from '../utils/factory'
import { closeEditor, stubBrowser } from './test-editor'
import { chooseAndApply } from './panels/templates'

beforeAll(stubBrowser)
afterEach(closeEditor)

const KINDS: { kind: DocKind; name: string; fit: 'page' | 'viewport'; category: string }[] = [
  { kind: 'design', name: 'design', fit: 'page', category: 'poster' },
  { kind: 'deck', name: 'slides deck', fit: 'page', category: 'presentation' },
  { kind: 'video', name: 'video', fit: 'page', category: 'poster' },
  { kind: 'site', name: 'website', fit: 'viewport', category: 'website' },
  { kind: 'app', name: 'app', fit: 'viewport', category: 'mobile-app' },
]
const FIT_NAME = { page: 'fit width & height', viewport: 'fit viewport' }

async function mount(kind: DocKind) {
  const host = document.body.appendChild(document.createElement('div'))
  const handle = await mountEditor(host, {
    platform: { settings: { get: async (_: string, d: unknown) => d, set: async () => {} } },
    lang: 'en',
    onDirty: vi.fn(),
    onTitle: vi.fn(),
    request: vi.fn(),
    blank: { width: 794, height: 1123, kind },
  } as unknown as ArtboardEditorContext)
  flushSync()
  return handle
}

/** a zoom the user chose: no fit is pending or kept */
function zoomByHand() {
  editor.setViewport(0.37, { x: 3, y: 4 })
  expect(editor.isFitted()).toBe(false)
}

describe('the fit a document comes up with', () => {
  for (const { kind, name, fit, category } of KINDS) {
    it(`a new ${name} comes up with ${FIT_NAME[fit]}`, async () => {
      const handle = await mount(kind)
      expect(editor.doc.kind ?? 'design').toBe(kind)
      expect(editor.isFitted()).toBe(true)
      expect(editor.fitMode).toBe(fit)
      handle.dispose()
    })

    it(`an opened ${name} comes up with ${FIT_NAME[fit]}`, async () => {
      const handle = await mount(kind)
      zoomByHand()
      // a long page: a design and a website no longer fit its width
      const doc = { ...createDocument({ width: 1000, height: 4000 }), kind }
      doc.pages[0]!.elements = [createShape({ shapeId: 'rect' })]
      editor.loadDoc(doc)
      flushSync()
      expect(editor.isFitted()).toBe(true)
      expect(editor.fitMode).toBe(fit)
      handle.dispose()
    })

    it(`${kind === 'app' ? 'an' : 'a'} ${name} that takes a template again comes up with ${FIT_NAME[fit]}`, async () => {
      const handle = await mount(kind)
      zoomByHand()
      const template: Template = {
        id: `t-${kind}`,
        name: 't',
        category,
        tags: [],
        width: 794,
        height: 1123,
        palette: [],
        pages: [{ ...createPage(), elements: [createShape({ shapeId: 'rect' })] }],
      }
      await chooseAndApply(template)
      flushSync()
      expect(editor.doc.kind ?? 'design').toBe(kind)
      expect(editor.isFitted()).toBe(true)
      expect(editor.fitMode).toBe(fit)
      handle.dispose()
    })
  }
})
