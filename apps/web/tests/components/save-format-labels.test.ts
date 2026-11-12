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
  const options = () =>
    [...target.querySelectorAll('#save-format-dialog option')].map((o) => o.textContent)
  expect(options()).toEqual(['WebM Video (.webm)', 'Animated GIF (.gif)', '.xyz'])
  dialogs.saveFormat!.answer(undefined)
  void askSaveFormat('photo.png', [formats[1]!], undefined, 'picture').catch(() => {})
  flushSync()
  expect(options()).toEqual(['GIF Picture, Layers as Frames (.gif)'])
})
