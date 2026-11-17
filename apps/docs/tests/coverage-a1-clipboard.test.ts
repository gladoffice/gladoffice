// SPDX-License-Identifier: Apache-2.0
// Home › Paste › Set Default Paste… opens AutoCorrect, whose choice the next paste follows.
import { expect, it, vi } from 'vitest'
import { flushSync, tick } from 'svelte'
import { translate } from '@gladoffice/docs-core/i18n/locale'
import { defaultPasteMode, setDefaultPasteMode } from '@gladoffice/docs-core/editor/paste-options'
import { nativeRetirementDocs } from './helpers/native-retirement-docs'

vi.mock('react', () => {
  throw new Error('Docs Clipboard must not import React')
})

it('Docs Set Default Paste opens AutoCorrect and its choice becomes the default paste mode', async () => {
  setDefaultPasteMode('source')
  const view = await nativeRetirementDocs()
  view.controller.editor.commands.insertContent('Paste target')
  flushSync()
  view.target.querySelector<HTMLButtonElement>('[data-testid="ribbon-paste-menu"]')!.click()
  await tick()
  view.target.querySelector<HTMLButtonElement>('[data-command="home.set-default-paste"]')!.click()
  await vi.waitFor(() =>
    expect(view.target.querySelector('[role="dialog"]')?.textContent).toContain(
      translate('en', 'appAcTitle'),
    ),
  )
  const dialog = view.target.querySelector<HTMLElement>('[role="dialog"]')!
  dialog
    .querySelector<HTMLInputElement>(
      '[data-command="dialog.autocorrect-paste-default"][data-value="merge"]',
    )!
    .click()
  flushSync()
  expect(defaultPasteMode()).toBe('merge')
  setDefaultPasteMode('source')
})
