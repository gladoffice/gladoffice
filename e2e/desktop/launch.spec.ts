// SPDX-License-Identifier: Apache-2.0
// Launch files and one instance (docs/spec/desktop-electron.md, Tests; desktop.md, Opening a
// file from the system, One instance): a file named on the command line opens, and a second
// start of the app hands its file to the running window and exits.
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test } from '@playwright/test'
import { editor } from '../web/helpers'
import { launchAgain, launchApp } from './electron'
import { closeUpdateQuestion } from './desktop-helpers'

test('a file named on the command line opens, and a second launch hands its file to the running window', async () => {
  const folder = await mkdtemp(join(tmpdir(), 'gladoffice-launch-'))
  const first = join(folder, 'first.txt')
  const second = join(folder, 'second.txt')
  await writeFile(first, 'from the command line')
  await writeFile(second, 'from the second launch')
  const launched = await launchApp([], [first])
  try {
    const { page } = launched
    await expect(page.locator('.tab[aria-selected="true"]')).toContainText('first')
    await closeUpdateQuestion(page)
    await expect((await editor(page, 'code')).locator('.cm-content')).toContainText(
      'from the command line',
    )

    expect(await launchAgain(launched, [second])).toBe(0)
    await expect(page.locator('.tab[aria-selected="true"]')).toContainText('second')
    await expect((await editor(page, 'code')).locator('.cm-content')).toContainText(
      'from the second launch',
    )
    // one window: the second start opened none of its own
    expect(launched.app.windows()).toHaveLength(1)
  } finally {
    await launched.close()
    await rm(folder, { recursive: true, force: true })
  }
})
