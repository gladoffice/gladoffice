// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// The Other viewers page (docs/spec/viewers.md, Shell).
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { flushSync, mount, unmount } from 'svelte'
import { fireEvent, within } from '@testing-library/dom'

vi.mock('../../src/lib/workspace.svelte', () => ({
  openFilesIn: vi.fn(async () => {}),
  activate: vi.fn(),
  exportFromEditor: vi.fn(async () => true),
}))
vi.mock('@gladoffice/image-editor/batch', () => ({ openBatch: vi.fn() }))

import ViewersPage from '../../src/components/ViewersPage.svelte'
import { activate, exportFromEditor, openFilesIn } from '../../src/lib/workspace.svelte'
import { openBatch } from '@gladoffice/image-editor/batch'
import { setLanguage } from '../../src/i18n/runtime.svelte'
import { ui } from '../../src/lib/ui.svelte'

let component: ReturnType<typeof mount> | undefined
beforeEach(() => {
  vi.clearAllMocks()
  ui.viewers = true
})
afterEach(async () => {
  if (component) await unmount(component)
  component = undefined
  document.body.replaceChildren()
  await setLanguage('en')
})

function show(): HTMLElement {
  const target = document.createElement('div')
  document.body.append(target)
  component = mount(ViewersPage, { target })
  flushSync()
  return target
}

it('the Other viewers page lists the eleven viewers with their names and extensions', () => {
  const target = show()
  expect(within(target).getByRole('heading', { name: 'Other viewers' })).toBeTruthy()
  const back = within(target).getByRole('link', { name: 'Back to Home' })
  expect(back.getAttribute('href')).toBe('#/home')
  const buttons = [...target.querySelectorAll<HTMLElement>('.viewers-grid button')]
  expect(buttons.map((button) => button.textContent!.replace(/\s+/g, ' ').trim())).toEqual([
    'E-book .epub .mobi .azw3 .azw .fb2 .fbz .cbz',
    'Archive .zip .7z .tar .gz .tgz',
    'Font .ttf .otf .woff .woff2',
    'Email .eml .msg',
    'Calendar & Contacts .ics .vcf',
    'Notebook .ipynb',
    'Video .mp4 .webm .mov .m4v',
    '3D Model .glb .gltf .obj .stl',
    'DjVu & XPS .djvu .djv .xps .oxps',
    'CAD drawing .dxf',
    // no formats of its own: any file opens as hex (conversions.md, Unknown files)
    'Hex Open a file as hex',
  ])
  // each with its tile; nothing else on the page but the Batch convert images tool
  for (const button of buttons) expect(button.querySelector('svg.file-tile')).not.toBeNull()
  expect(target.querySelectorAll('a, button, input, select, textarea')).toHaveLength(13)
  expect(within(target).getAllByRole('button').at(-1)!.textContent!.trim()).toBe(
    'Batch convert images',
  )
  // a modified click on Back is the browser's; a plain one goes Home
  const ctrl = new MouseEvent('click', { bubbles: true, cancelable: true, ctrlKey: true })
  back.dispatchEvent(ctrl)
  expect(ctrl.defaultPrevented).toBe(false)
  expect(activate).not.toHaveBeenCalled()
  fireEvent.click(back)
  expect(activate).toHaveBeenCalledWith('home')
  expect(ui.viewers).toBe(false)
})

it('choosing a viewer asks for a file of its formats and opens it in that viewer', () => {
  const target = show()
  fireEvent.click(within(target).getByRole('button', { name: /^E-book/ }))
  expect(openFilesIn).toHaveBeenCalledExactlyOnceWith('ebook')
  fireEvent.click(within(target).getByRole('button', { name: /^3D Model/ }))
  expect(openFilesIn).toHaveBeenLastCalledWith('model')
  fireEvent.click(within(target).getByRole('button', { name: /^Hex/ }))
  expect(openFilesIn).toHaveBeenLastCalledWith('hex')
  // the page stays until a file opens (cancelling leaves it as it was)
  expect(ui.viewers).toBe(true)
})

it('Batch convert images opens the picture batch dialog without a Picture tab', async () => {
  const target = show()
  fireEvent.click(within(target).getByRole('button', { name: 'Batch convert images' }))
  await vi.waitFor(() => expect(openBatch).toHaveBeenCalledTimes(1))
  const [options] = vi.mocked(openBatch).mock.calls[0]!
  // the UI language, read live, and the shell's export, which picks the destination
  expect(options.lang()).toBe('en')
  expect(options.exportFile).toBe(exportFromEditor)
  expect(openFilesIn).not.toHaveBeenCalled()
  expect(ui.viewers).toBe(true)
})
