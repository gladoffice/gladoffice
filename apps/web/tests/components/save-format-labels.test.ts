// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// Save as type labels (docs/spec/viewers.md, Shell): `saveFormat_<id>`, a kind's own first.
import { afterEach, expect, it } from 'vitest'
import { flushSync, mount, unmount } from 'svelte'
import Dialogs from '../../src/components/Dialogs.svelte'
import { askSaveFormat, dialogs } from '../../src/lib/dialogs.svelte'

HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
  this.open = true
}
HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) {
  this.open = false
}

let component: ReturnType<typeof mount> | undefined
/** the Save as type entries: the shared menu, opened and closed again */
function formatLabels(target: HTMLElement): (string | null)[] {
  const trigger = target.querySelector<HTMLButtonElement>(
    '#save-format-dialog .menu-select > button',
  )!
  trigger.click()
  flushSync()
  const labels = [...target.querySelectorAll('#save-format-dialog [role="option"]')].map((o) =>
    o.textContent!.trim(),
  )
  trigger.click()
  flushSync()
  return labels
}
afterEach(async () => {
  dialogs.saveFormat?.answer(undefined)
  if (component) await unmount(component)
  component = undefined
  document.body.replaceChildren()
})

it("a viewer's GIF is an animated GIF; other formats keep the shared labels", async () => {
  const target = document.body.appendChild(document.createElement('div'))
  component = mount(Dialogs, { target })
  const formats = [
    { id: 'webm', extensions: ['webm'], mimeType: 'video/webm' },
    { id: 'gif', extensions: ['gif'], mimeType: 'image/gif' },
    { id: 'new', extensions: ['xyz'], mimeType: 'application/octet-stream' },
  ]
  void askSaveFormat('clip.mp4', formats, undefined, 'video').catch(() => {})
  flushSync()
  const options = () => formatLabels(target)
  expect(options()).toEqual(['WebM Video (.webm)', 'Animated GIF (.gif)', '.xyz'])
  dialogs.saveFormat!.answer(undefined)
  void askSaveFormat('photo.png', [formats[1]!], undefined, 'image').catch(() => {})
  flushSync()
  expect(options()).toEqual(['GIF Image, Layers as Frames (.gif)'])
})

it("the Beta viewers' formats have labels: SVG, PNG and PDF", async () => {
  const target = document.body.appendChild(document.createElement('div'))
  component = mount(Dialogs, { target })
  const formats = [
    { id: 'svg', extensions: ['svg'], mimeType: 'image/svg+xml' },
    { id: 'png', extensions: ['png'], mimeType: 'image/png' },
    { id: 'pdf', extensions: ['pdf'], mimeType: 'application/pdf' },
  ]
  void askSaveFormat('plan.dxf', formats, undefined, 'cad').catch(() => {})
  flushSync()
  expect(formatLabels(target)).toEqual([
    'SVG Image (.svg)',
    'PNG Image (.png)',
    'PDF Document (.pdf)',
  ])
})

it("a lossy type's notice names what it loses: text, picture, sound, video or 3D scene", async () => {
  const target = document.body.appendChild(document.createElement('div'))
  component = mount(Dialogs, { target })
  const notice = (name: string, kind: string, id: string, mimeType: string) => {
    dialogs.saveFormat?.answer(undefined)
    const format = { id, extensions: [id], mimeType, notice: 'lossy' as const }
    void askSaveFormat(name, [format], undefined, kind).catch(() => {})
    flushSync()
    return target.querySelector('.save-format-notice')?.textContent?.trim()
  }
  expect(notice('a.docx', 'docs', 'md', 'text/markdown')).toBe(
    'This format keeps the text and basic structure only. Other formatting, layout and some objects are lost.',
  )
  for (const [kind, id, mime] of [
    ['image', 'jpeg', 'image/jpeg'],
    ['image', 'gif', 'image/gif'],
    ['image', 'ico', 'image/x-icon'],
    ['video', 'gif', 'image/gif'],
  ])
    expect(notice('a', kind!, id!, mime!)).toBe('Some image quality is lost in this format.')
  for (const [id, mime] of [
    ['mp3', 'audio/mpeg'],
    ['m4a', 'audio/mp4'],
    ['ogg', 'audio/ogg'],
  ])
    expect(notice('a.wav', 'audio', id!, mime!)).toBe('Some sound quality is lost in this format.')
  for (const [id, mime] of [
    ['webm', 'video/webm'],
    ['mp4', 'video/mp4'],
  ])
    expect(notice('a.mov', 'video', id!, mime!)).toBe(
      'Some image and sound quality is lost in this format.',
    )
  for (const [id, mime] of [
    ['obj', 'model/obj'],
    ['stl', 'model/stl'],
  ])
    expect(notice('a.glb', 'scene3d', id!, mime!)).toBe(
      'Only the shapes are kept. Materials, lights, cameras, sliders and animation are lost.',
    )
})

it("Audio's 24-bit FLAC has its own label beside the 24-bit WAV", async () => {
  const target = document.body.appendChild(document.createElement('div'))
  component = mount(Dialogs, { target })
  const formats = ['wav', 'wav24', 'flac', 'flac24'].map((id) => ({
    id,
    extensions: [id.replace('24', '')],
    mimeType: `audio/${id.replace('24', '')}`,
  }))
  void askSaveFormat('take.wav', formats, undefined, 'audio').catch(() => {})
  flushSync()
  expect(formatLabels(target)).toEqual([
    'WAV Audio, 16-bit (.wav)',
    'WAV Audio, 24-bit (.wav)',
    'FLAC Audio, 16-bit (.flac)',
    'FLAC Audio, 24-bit (.flac)',
  ])
})

it('Save as type is the shared menu: a pick sets the type; Save is the kind colour', async () => {
  const target = document.body.appendChild(document.createElement('div'))
  component = mount(Dialogs, { target })
  const formats = ['docx', 'md', 'html'].map((id) => ({
    id,
    extensions: [id],
    mimeType: 'application/octet-stream',
  }))
  const chosen = askSaveFormat('a.docx', formats, undefined, 'docs')
  flushSync()
  const dialog = target.querySelector<HTMLDialogElement>('#save-format-dialog')!
  // no native select: the desktop app's webview cuts long native lists off (shell.md)
  expect(dialog.querySelector('select')).toBeNull()
  expect(dialog.classList).toContain('kind-dialog')
  expect(dialog.classList).toContain('docs')
  const trigger = dialog.querySelector<HTMLButtonElement>('.menu-select > button')!
  expect(trigger.getAttribute('aria-label')).toBe('Save as type')
  expect(trigger.textContent!.trim()).toBe('Word Document (.docx)')
  trigger.click()
  flushSync()
  dialog.querySelector<HTMLButtonElement>('[role="option"][data-value="md"]')!.click()
  flushSync()
  expect(dialogs.saveFormat!.selected).toBe('md')
  expect(trigger.textContent!.trim()).toBe('Markdown (.md)')
  chosen.catch(() => {})
})
