// SPDX-License-Identifier: Apache-2.0
// The shell's save rule run against one editor (docs/spec/shell.md › Save state): the tab is
// unsaved while the last revision the editor reported is past the one its capture holds. An
// edit made while the capture is pending and another made while the shell writes must keep
// the tab unsaved, and the next capture must hold the newest revision.
import { expect } from 'vitest'

export async function editDuringSave({ save, edit, reported, saved }) {
  await edit()
  const capturing = save()
  // the capture has not answered yet: whatever it holds, its revision never says more
  await edit()
  const capture = await capturing
  expect(capture.rev).toBeTypeOf('number')
  expect(capture.rev).toBeLessThanOrEqual(reported())
  // the shell writes the file; an edit lands before the write is reported
  await edit()
  await saved(capture)
  expect(reported(), 'an edit made while the save wrote keeps the tab unsaved').toBeGreaterThan(
    capture.rev,
  )
  const next = await save()
  expect(next.rev, 'the next capture holds the newest revision').toBe(reported())
  return { capture, next }
}
