// SPDX-License-Identifier: Apache-2.0
// The options page: the local agent switch, its notice, the ticked agents and the custom
// command line (docs/spec/ai-acp.md, Turning local agents on). Saved in the extension's
// own storage, which web pages cannot read or write; the background reads it.
import {
  AGENT_SETTINGS_KEY,
  OPTION_AGENTS,
  formFromSettings,
  optionsView,
  settingsFromForm,
  type OptionsForm,
} from './options-model'

const t = (key: string) => chrome.i18n.getMessage(key) || key
const $ = <E extends HTMLElement>(id: string) => document.getElementById(id) as E

document.documentElement.lang = chrome.i18n.getUILanguage()
document.documentElement.dir = chrome.i18n.getMessage('@@bidi_dir') || 'ltr'
document.title = t('optionsTitle')
for (const element of document.querySelectorAll<HTMLElement>('[data-i18n]'))
  element.textContent = t(element.dataset.i18n!)

const on = $<HTMLInputElement>('agents-on')
const understood = $<HTMLInputElement>('understood')
const custom = $<HTMLInputElement>('custom-command')
const boxes = OPTION_AGENTS.map(({ id, name }) => {
  const item = document.createElement('li')
  const label = document.createElement('label')
  const box = document.createElement('input')
  box.type = 'checkbox'
  box.value = id
  const text = document.createElement('span')
  // agent names are plain text, never translated
  text.textContent = name ?? t('agentsCustom')
  label.append(box, text)
  item.append(label)
  $('agents').append(item)
  return box
})

const read = (): OptionsForm => ({
  on: on.checked,
  understood: understood.checked,
  agents: boxes
    .filter((box) => box.checked)
    .map((box) => box.value as OptionsForm['agents'][number]),
  custom: custom.value,
})
function show(form: OptionsForm) {
  const view = optionsView(form)
  $('notice').hidden = !view.notice
  $('custom').hidden = !view.customField
}
function fill(form: OptionsForm) {
  on.checked = form.on
  understood.checked = form.understood
  for (const box of boxes) box.checked = (form.agents as string[]).includes(box.value)
  custom.value = form.custom
  show(form)
}
async function save() {
  const form = read()
  // switching off clears "I understand": turning it on again shows the notice anew
  if (!form.on) understood.checked = form.understood = false
  show(form)
  await chrome.storage.local.set({ [AGENT_SETTINGS_KEY]: settingsFromForm(form) })
  $('saved').textContent = t(settingsFromForm(form).enabled ? 'agentsSavedOn' : 'agentsSavedOff')
}

for (const input of [on, understood, ...boxes]) input.addEventListener('change', () => void save())
custom.addEventListener('change', () => void save())

void chrome.storage.local
  .get(AGENT_SETTINGS_KEY)
  .then((stored) => fill(formFromSettings(stored[AGENT_SETTINGS_KEY])))
