// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
import { fireEvent, render } from '@testing-library/svelte'
import { flushSync } from 'svelte'
import { afterEach, beforeAll, expect, it } from 'vitest'
import { setLang } from '../../i18n'
import { editor } from '../../store/editorStore.svelte'
import { createDocument, createText } from '../../utils/factory'
import LayersPanel from './LayersPanel.svelte'
import PagesBar from './PagesBar.svelte'
import LayoutGrid from '../pickers/LayoutGrid.svelte'

beforeAll(() => {
  Element.prototype.scrollIntoView = () => {}
})
afterEach(async () => {
  await setLang('en')
  document.body.replaceChildren()
})

it('renamed layers and imported section and layout names stay literal after a language switch', async () => {
  const doc = { ...createDocument({ width: 1920, height: 1080 }), kind: 'deck' as const }
  doc.pages[0]!.elements = [createText({ id: 'layer', text: 'Original layer' })]
  doc.sections = [{ id: 'section', name: 'Default Section', start: doc.pages[0]!.id }]
  doc.layouts = [{ id: 'title-slide', name: 'Title Slide', placeholders: [] }]
  editor.loadDoc(doc)
  const layers = render(LayersPanel)
  await fireEvent.dblClick(layers.getByText('Original layer'))
  await fireEvent.input(layers.getByRole('textbox'), { target: { value: 'Copy' } })
  await fireEvent.keyDown(layers.getByRole('textbox'), { key: 'Enter' })
  const pages = render(PagesBar, { vertical: true })
  const layouts = render(LayoutGrid, {
    layouts: editor.doc.layouts!,
    width: 1920,
    height: 1080,
    onPick() {},
  })
  await setLang('fr')
  flushSync()
  expect(layers.getByText('Copy').textContent?.trim()).toBe('Copy')
  expect(pages.container.querySelector('[data-section]')?.textContent).toContain('Default Section')
  expect(layouts.getByRole('button', { name: 'Title Slide' }).title).toBe('Title Slide')
  await fireEvent.dblClick(layers.getByText('Copy'))
  expect((layers.getByRole('textbox') as HTMLInputElement).value).toBe('Copy')
  layers.unmount()
  pages.unmount()
  layouts.unmount()
})
