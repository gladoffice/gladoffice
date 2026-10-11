// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// Templates inside the editor (docs/spec/editors.md, Design: Templates).
import { afterEach, expect, it } from 'vitest'
import { editor } from '../../store/editorStore.svelte'
import type { Template } from '../../types'
import { createDocument, createPage } from '../../utils/factory'
import { overlays } from '../overlays.svelte'
import { chooseAndApply } from './templates'

afterEach(() => {
  overlays.toast = null
})

const template = (category: string): Template => ({
  id: category,
  name: category,
  category,
  tags: [],
  width: 1080,
  height: 1080,
  palette: [],
  pages: [createPage()],
})

it('replacing the whole design keeps a deck in Slides and a design out of it', async () => {
  // an empty deck takes the template as a whole
  editor.loadDoc({ ...createDocument({ width: 1920, height: 1080 }), kind: 'deck' })
  await chooseAndApply(template('instagram-post'))
  expect(editor.doc.kind).toBe('deck')
  expect(editor.doc.width).toBe(1080)

  editor.loadDoc({ ...createDocument({ width: 1080, height: 1080 }), kind: 'design' })
  await chooseAndApply(template('presentation'))
  expect(editor.doc.kind).toBe('design')
  // within Design, a website template makes a website
  await chooseAndApply(template('website'))
  expect(editor.doc.kind).toBe('site')
})
