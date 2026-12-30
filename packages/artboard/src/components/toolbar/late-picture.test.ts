// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// A picture or an icon's drawing that arrives after another element was selected goes into the
// element it was chosen for (docs/spec/quality.md, Late results).
import { render } from '@testing-library/svelte'
import { flushSync } from 'svelte'
import { afterEach, beforeAll, expect, it, vi } from 'vitest'

const h = vi.hoisted(() => ({ config: undefined as unknown }))
vi.mock('../config', async (original) => ({
  ...(await original<object>()),
  getEditorConfig: () => h.config,
}))

import { loadSelect } from '@gladoffice/ui/svelte/lazy-select'
import { editor, findElement } from '../../store/editorStore.svelte'
import { createDocument, createImage } from '../../utils/factory'
import { createIconImage } from '../../utils/generated'
import type { ImageElement } from '../../types'
import { createMedia } from '../../media/media'
import { fillWithVideo } from '../canvas/placeholders'
import { iconMarkup } from '../../icons/library'
import { loadLazyParts } from '../lazy-parts'
import { closeEditor, stubBrowser } from '../test-editor'
import { pick } from '../../../tests/select'
import ContextToolbar from './ContextToolbar.svelte'

beforeAll(() => loadLazyParts(), 120_000)
beforeAll(async () => void (await loadSelect()))
beforeAll(stubBrowser)
// the weight's drawings are a big module: fetched before the test's clock starts
beforeAll(async () => void (await iconMarkup('phosphor', 'star', 'bold')), 120_000)
afterEach(() => {
  h.config = undefined
  vi.unstubAllGlobals()
  closeEditor()
})
const PNG = 'data:image/png;base64,AA=='
const get = (id: string) => findElement(editor.page, id) as ImageElement
/** the toolbar as the editor shows it, on a page of `list` with the first one selected */
function toolbar(list: ImageElement[]) {
  editor.loadDoc(createDocument({ width: 1280, height: 720 }))
  editor.addElements(list)
  editor.select([list[0]!.id])
  const view = render(ContextToolbar)
  flushSync()
  return view.container
}
/** the person clicks another element */
const select = (id: string) => {
  editor.select([id])
  flushSync()
}

it('icon weight changes the icon it was chosen for', async () => {
  const icon = (id: string, name: string) =>
    ({
      ...createIconImage({
        name,
        library: 'phosphor',
        weight: 'regular',
        markup: `<path d="M0 0" class="${name}"/>`,
        color: '#ff0000',
      } as never),
      id,
    }) as ImageElement
  const bar = toolbar([icon('star', 'star'), icon('heart', 'heart')])
  const field = bar.querySelector<HTMLElement>('[data-icon-weight]')!
  const box = field.matches('[role="combobox"]') ? field : field.querySelector('[role="combobox"]')!
  pick(box, 'bold')
  select('heart')
  const weights = () =>
    ['star', 'heart'].map((id) => (get(id).generated as { weight?: string }).weight)
  await vi.waitFor(() => expect(weights()).toContain('bold'))
  expect(weights()).toEqual(['bold', 'regular'])
})

it('a picture or a video for a frame goes into it, also when another page is shown by then', () => {
  toolbar([
    createImage({ id: 'one', src: '', width: 100, height: 100 }),
    createImage({ id: 'two', src: '', x: 300, width: 100, height: 100 }),
  ])
  editor.addPage()
  editor.apart(() => editor.setImageSource(['one'], PNG, 1))
  const src = 'data:video/mp4;base64,AA=='
  fillWithVideo('two', createMedia({ kind: 'video', src, mimeType: 'video/mp4' }))
  const [one, two] = editor.doc.pages[0]!.elements
  expect(one).toMatchObject({ id: 'one', src: PNG })
  expect(two).toMatchObject({ id: 'two', type: 'media' })
  expect(editor.pageIndex).toBe(1)
})

it('a library picture replaces the picture it was chosen for', async () => {
  let answer: ((r: unknown) => void) | undefined
  vi.stubGlobal('fetch', () => new Promise((r) => (answer = r)))
  h.config = {
    templates: {
      index: [],
      loadCategory: async () => [],
      pictures: {
        choose: async () => [],
        candidates: async () => [{ name: 'lake.webp', aspect: 1.5, textSide: 'none' }],
        url: (name: string) => `https://img.example/${name}`,
      },
    },
  }
  const bar = toolbar([
    createImage({ id: 'one', src: `${PNG}#one`, width: 100, height: 100 }),
    createImage({ id: 'two', src: `${PNG}#two`, x: 300, width: 100, height: 100 }),
  ])
  bar.querySelector<HTMLElement>('[data-replace-picture]')!.click()
  const choice = await vi.waitFor(() => {
    const b = document.querySelector<HTMLElement>('[data-suggested-picture="lake.webp"]')
    if (!b) throw new Error('no suggestion yet')
    return b
  })
  choice.click()
  await vi.waitFor(() => expect(answer).toBeTypeOf('function'))
  select('two')
  const blob = new Blob(['x'], { type: 'image/webp' })
  answer!({ ok: true, blob: async () => blob })
  await vi.waitFor(() => expect([get('one').picture, get('two').picture]).toContain('lake.webp'))
  expect(get('one').picture).toBe('lake.webp')
  expect(get('two').src).toBe(`${PNG}#two`)
})
