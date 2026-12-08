// SPDX-License-Identifier: Apache-2.0
// The shell's controls for the assistant's find_control (docs/spec/command-search.md, The
// assistant asks where): Home's create cards are named by a formatted string. In the
// components project because the command search's code imports its Svelte dialog.
import { format } from '@gladoffice/i18n'
import { afterEach, expect, it, vi } from 'vitest'
import { en } from '../../src/i18n/en'
import fr from '../../src/i18n/fr'
import { findShellControls } from '../../src/lib/shell-controls'

vi.mock('../../src/i18n/runtime.svelte', () => ({
  currentLang: () => 'fr',
  shownStrings: () => fr,
}))

afterEach(() => {
  document.body.innerHTML = ''
})

it('on a French Home the assistant finds a create card by its English name', async () => {
  const card = document.createElement('a')
  card.href = '/new/docs'
  card.dataset.command = 'home.new.docs'
  card.setAttribute(
    'aria-label',
    format(fr.createCardName, {
      name: fr.label_docs,
      description: fr.description_docs,
      action: fr.action_docs,
    }),
  )
  document.body.append(card)
  const found = await findShellControls(en.action_docs, 5)
  expect(found[0]).toMatchObject({
    id: 'home.new.docs',
    nameEn: format(en.createCardName, {
      name: en.label_docs,
      description: en.description_docs,
      action: en.action_docs,
    }),
  })
})
