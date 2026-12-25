// SPDX-License-Identifier: Apache-2.0
// Quick access's Save in an editor opened with `EditorContext.unsaved`, as a tab restored after
// a reload is (docs/spec/shell.md › Quick access): on at once, still on after an edit and its
// undo (no file holds the document yet), and off once the shell has written a save.
import { expect, vi } from 'vitest'

export async function saveWhenUnsaved({ host, handle, edit }) {
  const button = (id) => host.querySelector(`[data-command="${id}"]`)
  const isOn = (id, on, why) => vi.waitFor(() => expect(!button(id).disabled, why).toBe(on))
  await isOn('quick.save', true, 'Save is on as the tab opens')
  await edit()
  await isOn('quick.undo', true, 'the edit can be undone')
  await handle.undo()
  await isOn('quick.undo', false, 'the edit is undone')
  await isOn('quick.save', true, 'Save stays on after the undo')
  const capture = await handle.save()
  await handle.saved(capture, capture.rev)
  await isOn('quick.save', false, 'Save goes off once written')
}
