// SPDX-License-Identifier: Apache-2.0
// The Picture tab's Replace Image through the whole Ribbon: the picked file replaces the
// selected picture in one undo step, and a cancelled pick changes nothing
// (docs/testing/coverage.md, part d).
import './helpers/lazy-parts'
import { afterEach, expect, it, vi } from 'vitest'
import { flushSync, mount, tick, unmount } from 'svelte'
import { Editor } from '@tiptap/core'
import { editorExtensions } from '@gladoffice/docs-core/editor/extensions'
import { translate } from '@gladoffice/docs-core/i18n/locale'
import type { PickImageResult } from '@gladoffice/docs-core/shared/ipc'
import { createComponentProps } from '@gladoffice/ui/svelte/component-props'
import Ribbon from '../src/web-svelte/Ribbon.svelte'
import type { RibbonProps } from '../src/renderer/ribbon-props'
import { computeFormatState } from '../src/renderer/components/ribbon-format-state'
import { ribbonProps } from './helpers/ribbon-props'

vi.mock('@gladoffice/docs-core/editor/image-actions', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@gladoffice/docs-core/editor/image-actions')>()),
  imageSizeOf: vi.fn(async () => ({ width: 40, height: 20 })),
}))

const cleanups: (() => void | Promise<void>)[] = []
afterEach(async () => {
  for (const cleanup of cleanups.splice(0)) await cleanup()
  document.body.replaceChildren()
  vi.unstubAllGlobals()
})

const ORIGINAL = 'data:image/png;base64,b3JpZ2luYWw='

function imageEditor() {
  const editor = new Editor({
    element: document.body.appendChild(document.createElement('div')),
    extensions: editorExtensions,
    content: {
      type: 'doc',
      content: [
        {
          type: 'docProtected',
          attrs: {
            blockType: 'image',
            docxIndex: 0,
            imageDataUrl: ORIGINAL,
            imageWidthPx: 200,
            imageHeightPx: 100,
            imageWrap: 'square-left',
          },
        },
        { type: 'docParagraph' },
      ],
    },
  })
  editor.commands.setNodeSelection(0)
  cleanups.push(() => {
    if (!editor.isDestroyed) editor.destroy()
  })
  return editor
}

function ribbon(editor: Editor, pickImage: () => Promise<PickImageResult | null>) {
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  )
  const props: RibbonProps = createComponentProps({
    ...ribbonProps(editor, computeFormatState(editor)),
    lang: 'en',
    documentKey: {},
    active: true,
    pickImage: vi.fn(pickImage),
    windowCommands: { openNew: vi.fn().mockResolvedValue(undefined) },
    onFind: vi.fn(),
    onReplace: vi.fn(),
    onError: vi.fn(),
  })
  const target = document.body.appendChild(document.createElement('div'))
  const component = mount(Ribbon, { target, props })
  flushSync()
  cleanups.unshift(() => unmount(component))
  const label = translate('en', 'ribbonReplacePicture')
  const replace = () =>
    [...target.querySelectorAll<HTMLButtonElement>('button')].find(
      (button) => button.textContent?.trim() === label,
    )!
  return { props, replace }
}

async function settle() {
  for (let index = 0; index < 12; index++) await tick()
}

it('Replace Image puts the picked picture in place, keeps its layout and undoes in one step', async () => {
  const editor = imageEditor()
  const before = editor.getJSON()
  const view = ribbon(editor, async () => ({
    name: 'replacement.png',
    mime: 'image/png',
    base64: 'cmVwbGFjZW1lbnQ=',
  }))
  await settle()
  view.replace().click()
  await vi.waitFor(() =>
    expect(editor.state.doc.firstChild!.attrs.imageDataUrl).toBe(
      'data:image/png;base64,cmVwbGFjZW1lbnQ=',
    ),
  )
  const attrs = editor.state.doc.firstChild!.attrs
  expect(attrs.imageWrap).toBe('square-left')
  expect(attrs.imageReplace).toMatchObject({ base64: 'cmVwbGFjZW1lbnQ=', mime: 'image/png' })
  expect(view.props.pickImage).toHaveBeenCalledOnce()
  expect(editor.commands.undo()).toBe(true)
  expect(editor.getJSON()).toEqual(before)
})

it('Replace Image with no file picked changes nothing', async () => {
  const editor = imageEditor()
  const before = editor.getJSON()
  const view = ribbon(editor, async () => null)
  await settle()
  view.replace().click()
  await settle()
  expect(view.props.pickImage).toHaveBeenCalledOnce()
  expect(editor.getJSON()).toEqual(before)
})
