// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// The Other viewers/editors page (docs/spec/viewers.md, Shell).
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { flushSync, mount, unmount } from 'svelte'
import { fireEvent, within } from '@testing-library/dom'

vi.mock('../../src/lib/workspace.svelte', () => ({
  createTab: vi.fn(),
  openFilesIn: vi.fn(async () => {}),
  activate: vi.fn(),
}))

import ViewersPage from '../../src/components/ViewersPage.svelte'
import { activate, createTab, openFilesIn } from '../../src/lib/workspace.svelte'
import { setLanguage } from '../../src/i18n/runtime.svelte'
import { ui } from '../../src/lib/ui.svelte'

let component: ReturnType<typeof mount> | undefined
beforeEach(() => {
  vi.clearAllMocks()
  ui.page = 'viewers'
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

it('the Other viewers/editors page lists the Subtitle editor, then the eleven viewers, with their names and extensions', () => {
  const target = show()
  expect(within(target).getByRole('heading', { name: 'Other viewers/editors' })).toBeTruthy()
  const back = within(target).getByRole('link', { name: 'Back to Home' })
  expect(back.getAttribute('href')).toBe('#/home')
  const entries = [...target.querySelectorAll<HTMLElement>('.viewers-grid > *')]
  expect(entries.map((entry) => entry.textContent!.replace(/\s+/g, ' ').trim())).toEqual([
    'Subtitle editor .srt .vtt .ass .ssa .sbv .ttml .dfxp .lrc New Subtitles Open file',
    'E-book .epub .mobi .azw3 .azw .fb2 .fbz .cbz',
    'Archive .zip .7z .tar .gz .tgz',
    'Font .ttf .otf .woff .woff2 .ttc .otc',
    'Email .eml .msg',
    'Calendar & Contacts .ics .vcf',
    'Notebook .ipynb',
    'Video .mp4 .webm .mov .m4v',
    '3D Model .glb .gltf .obj .stl',
    'DjVu & XPS .djvu .djv .xps .oxps',
    'CAD drawing .dxf',
    // no formats of its own: any file opens as hex (conversions.md, Unknown files)
    'Hex editor Open a file as hex',
  ])
  // each with its tile; nothing else on the page
  for (const entry of entries) expect(entry.querySelector('svg.file-tile')).not.toBeNull()
  expect(target.querySelectorAll('a, button, input, select, textarea')).toHaveLength(14)
  // a modified click on Back is the browser's; a plain one goes Home
  const ctrl = new MouseEvent('click', { bubbles: true, cancelable: true, ctrlKey: true })
  back.dispatchEvent(ctrl)
  expect(ctrl.defaultPrevented).toBe(false)
  expect(activate).not.toHaveBeenCalled()
  fireEvent.click(back)
  expect(activate).toHaveBeenCalledWith('home')
  expect(ui.page).toBeUndefined()
})

it('the Subtitle editor on the page starts new subtitles and opens a file', () => {
  const target = show()
  const entry = within(target).getByRole('group', { name: 'Subtitle editor' })
  const make = within(entry).getByRole('link', { name: 'New Subtitles' })
  expect(make.getAttribute('href')).toBe('#/new/subtitles')
  // a modified click is the browser's
  const ctrl = new MouseEvent('click', { bubbles: true, cancelable: true, ctrlKey: true })
  make.dispatchEvent(ctrl)
  expect(ctrl.defaultPrevented).toBe(false)
  expect(createTab).not.toHaveBeenCalled()
  fireEvent.click(make)
  expect(createTab).toHaveBeenCalledExactlyOnceWith('subtitles')
  expect(openFilesIn).not.toHaveBeenCalled()
  fireEvent.click(within(entry).getByRole('button', { name: 'Open file' }))
  expect(openFilesIn).toHaveBeenCalledExactlyOnceWith('subtitles')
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
  expect(ui.page).toBe('viewers')
})

it('the Other viewers/editors page has no Batch convert button', () => {
  // batch conversion is its own Home card and page (docs/spec/viewers.md, Shell)
  const target = show()
  expect(within(target).queryByRole('button', { name: /batch|convert/i })).toBeNull()
  expect(target.querySelector('.viewers-tool')).toBeNull()
})

it('each viewer button asks for a file of its own kind', () => {
  const target = show()
  const choices: [RegExp, string][] = [
    [/^E-book/, 'ebook'],
    [/^Archive/, 'archive'],
    [/^Font/, 'font'],
    [/^Email/, 'email'],
    [/^Calendar & Contacts/, 'calendar'],
    [/^Notebook/, 'notebook'],
    [/^Video/, 'video'],
    [/^3D Model/, 'model'],
    [/^DjVu & XPS/, 'paged'],
    [/^CAD drawing/, 'cad'],
    [/^Hex/, 'hex'],
  ]
  for (const [name, kind] of choices) {
    fireEvent.click(within(target).getByRole('button', { name }))
    expect(openFilesIn).toHaveBeenLastCalledWith(kind)
  }
  expect(openFilesIn).toHaveBeenCalledTimes(choices.length)
})
