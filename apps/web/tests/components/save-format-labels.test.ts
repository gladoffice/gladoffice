// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// Save as type labels (docs/spec/viewers.md, Shell): `saveFormat_<id>`, a kind's own first.
import { afterEach, expect, it } from 'vitest'
import { flushSync, mount, unmount } from 'svelte'
import Dialogs from '../../src/components/Dialogs.svelte'
import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { askClose, askGesture, askSaveFormat, dialogs } from '../../src/lib/dialogs.svelte'
import { kindRegistry } from '../../src/shell-registry'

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

it('a type that also drops the macros shows the macros caution after its own', async () => {
  const target = document.body.appendChild(document.createElement('div'))
  component = mount(Dialogs, { target })
  const format = {
    id: 'odt',
    extensions: ['odt'],
    mimeType: 'application/vnd.oasis.opendocument.text',
    notice: 'converter' as const,
    macros: true as const,
  }
  void askSaveFormat('a.docm', [format], undefined, 'docs').catch(() => {})
  flushSync()
  const text = target.querySelector('.save-format-notice')?.textContent?.trim()
  expect(text).toMatch(/ Macros are not saved in this format\.$/)
  expect(text!.length).toBeGreaterThan('Macros are not saved in this format.'.length)
  // the macros notice alone is not said twice
  dialogs.saveFormat!.answer(undefined)
  void askSaveFormat('a.docm', [{ ...format, notice: 'macros' as const }], undefined, 'docs').catch(
    () => {},
  )
  flushSync()
  expect(target.querySelector('.save-format-notice')?.textContent?.trim()).toBe(
    'Macros are not saved in this format.',
  )
})

it('an edited signed file says that editing ends its signature', async () => {
  const target = document.body.appendChild(document.createElement('div'))
  component = mount(Dialogs, { target })
  const format = {
    id: 'docx',
    extensions: ['docx'],
    mimeType: 'application/octet-stream',
    signed: true as const,
  }
  void askSaveFormat('a.docx', [format], undefined, 'docs').catch(() => {})
  flushSync()
  expect(target.querySelector('.save-format-notice')?.textContent?.trim()).toBe(
    'Editing this file ends its digital signature.',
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

it("every kind's Save as type, Save file and Close dialogs fill the primary button with its kind colour", async () => {
  const target = document.body.appendChild(document.createElement('div'))
  component = mount(Dialogs, { target })
  const css = (name: string) =>
    readFileSync(resolve(dirname(fileURLToPath(import.meta.url)), '../../src', name), 'utf8')
  const home = css('home.css')
  // the kind's class gives the colour; .kind-dialog turns it into the dialog's accent
  expect(css('dialog.css')).toMatch(/\.kind-dialog \{\s*--accent: var\(--file-color\);/)
  // Docs, Sheets and PDF take their File button's colour, not Home's text colour of the kind
  for (const kind of ['docs', 'sheets', 'pdf'])
    expect(css('dialog.css'), kind).toContain(
      `.kind-dialog.${kind} {\n  --file-color: var(--gladoffice-${kind}-accent);`,
    )
  const classes = (id: string) => [...target.querySelector(`#${id}`)!.classList]
  for (const kind of Object.keys(kindRegistry)) {
    expect(home, kind).toMatch(new RegExp(`^\\.${kind} \\{[^}]*--file-color: var\\(`, 'm'))
    const format = { id: 'a', extensions: ['a'], mimeType: 'application/octet-stream' }
    void askSaveFormat('a', [format], undefined, kind).catch(() => {})
    void askGesture('a', async () => 0, undefined, kind).catch(() => {})
    void askClose('a', kind)
    flushSync()
    for (const id of ['save-format-dialog', 'save-dialog', 'close-dialog'])
      expect(classes(id), `${kind} ${id}`).toEqual(
        expect.arrayContaining(['shell-dialog', 'kind-dialog', kind]),
      )
    dialogs.saveFormat?.answer(undefined)
    dialogs.saveReady?.cancel()
    dialogs.close?.answer('cancel')
    flushSync()
  }
  // a question that serves no tab keeps the shell accent
  for (const id of ['save-format-dialog', 'save-dialog', 'close-dialog', 'confirm-dialog'])
    expect(classes(id)).not.toContain('kind-dialog')
})
