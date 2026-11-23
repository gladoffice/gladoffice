// SPDX-License-Identifier: Apache-2.0
// The options page: the local agent switch, its notice, the ticked agents and the custom
// command line (docs/spec/ai-acp.md, Turning local agents on). Saved in the extension's
// own storage, which web pages cannot read or write; the background reads it.
import {
  normalizeLocalAgentSettings,
  type LocalAgentId,
  type LocalAgentSettings,
} from '@gladoffice/bridge-protocol'
import {
  AGENT_SETTINGS_KEY,
  OPTION_AGENTS,
  applyChange,
  formFromSettings,
  optionsView,
  sameSettings,
  type OptionsChange,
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

let seen: LocalAgentSettings = normalizeLocalAgentSettings(null)

function show(form: OptionsForm) {
  const view = optionsView(form)
  $('notice').hidden = !view.notice
  $('custom').hidden = !view.customField
}
/** Show the stored settings; what this tab shows is what it may turn on. */
function fill(stored: unknown) {
  seen = normalizeLocalAgentSettings(stored)
  const form = formFromSettings(seen)
  on.checked = form.on
  understood.checked = form.understood
  for (const box of boxes) box.checked = (form.agents as string[]).includes(box.value)
  custom.value = form.custom
  show(form)
}
const stored = () => chrome.storage.local.get(AGENT_SETTINGS_KEY).then((s) => s[AGENT_SETTINGS_KEY])

/** Save one control's change over the settings stored now (docs/spec/ai-acp.md, Several options tabs). */
async function saveNow(change: OptionsChange) {
  const now = await stored()
  const next = applyChange(now, seen, change)
  // a stale tab: show what is stored instead of turning agents on
  if (!next) return fill(now)
  seen = next
  await chrome.storage.local.set({ [AGENT_SETTINGS_KEY]: next })
  $('saved').textContent = t(next.enabled ? 'agentsSavedOn' : 'agentsSavedOff')
}
let saving: Promise<void> = Promise.resolve()
/** This tab's saves one after another, each over the one before. */
const save = (change: OptionsChange) =>
  (saving = saving.then(() => saveNow(change)).catch(() => undefined))

on.addEventListener('change', () => {
  // switching on shows the notice with "I understand" unticked; it turns on nothing yet
  understood.checked = false
  show({ on: on.checked, understood: false, agents: seen.agents, custom: custom.value })
  if (!on.checked) void save({ kind: 'off' })
})
understood.addEventListener('change', () => {
  if (!on.checked) return
  void save(understood.checked ? { kind: 'understood' } : { kind: 'off' })
})
for (const box of boxes)
  box.addEventListener('change', () => {
    $('custom').hidden = !boxes.some((b) => b.checked && b.value === 'custom')
    void save({ kind: 'agent', id: box.value as LocalAgentId, ticked: box.checked })
  })
custom.addEventListener('change', () => void save({ kind: 'custom', custom: custom.value }))

// another options tab saved: follow it (this tab's own save is what it shows already)
chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== 'local' || !(AGENT_SETTINGS_KEY in changes)) return
  void stored().then((now) => {
    if (!sameSettings(normalizeLocalAgentSettings(now), seen)) fill(now)
  })
})
void stored().then(fill)
