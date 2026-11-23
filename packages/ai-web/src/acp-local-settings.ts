// SPDX-License-Identifier: Apache-2.0
/**
 * The desktop app's "Local agents on this computer" in the AI settings
 * (docs/spec/ai-acp.md, Turning local agents on): the switch, its notice with
 * "I understand", the ticked agents and the custom command line. The app keeps them in its
 * own settings file; each of the user's clicks saves through the app's command. On the web
 * the same controls are the browser extension's options page.
 */
import type { AgentHostSettings } from '@gladoffice/platform'
import { ACP_AGENTS } from './acp-agents'
import type { AiPanelKey } from './locales/en'

const NOTICE: readonly AiPanelKey[] = [
  'acpNoticeTrust',
  'acpNoticeTerms',
  'acpNoticeResponsible',
  'acpNoticeTurnOff',
]

/** How a save ended: kept, cancelled in the app's native confirmation, or failed. */
export type LocalAgentSaved = 'saved' | 'cancelled' | 'failed'

/**
 * Build the section in `box` from the saved settings. `save` stores the next settings and
 * answers how that ended; a cancel puts the controls back to the saved settings. The
 * section is DOM text only (no markup from data).
 */
export function renderLocalAgentSettings(
  box: HTMLElement,
  saved: AgentHostSettings,
  t: (key: AiPanelKey) => string,
  save: (settings: AgentHostSettings) => Promise<LocalAgentSaved>,
): void {
  let current = saved
  const doc = box.ownerDocument
  const el = <K extends keyof HTMLElementTagNameMap>(tag: K, text?: string, id?: string) => {
    const element = doc.createElement(tag)
    if (text !== undefined) element.textContent = text
    if (id) element.id = id
    return element
  }
  const checkbox = (id: string | undefined, label: string, checked: boolean, value?: string) => {
    const wrap = el('label')
    const input = el('input', undefined, id)
    input.type = 'checkbox'
    input.checked = checked
    if (value) input.value = value
    wrap.append(input, ` ${label}`)
    return { wrap, input }
  }

  const on = checkbox('acp-on', t('acpSwitch'), saved.enabled)
  const notice = el('div', undefined, 'acp-notice')
  notice.className = 'acp-notice'
  const bullets = el('ul')
  bullets.append(...NOTICE.map((key) => el('li', t(key))))
  const understood = checkbox('acp-understood', t('acpUnderstand'), saved.enabled)
  notice.append(el('p', t('acpNoticeLead')), bullets, understood.wrap)
  const allowed = el('div', undefined, 'acp-allowed')
  const ticks = ACP_AGENTS.map((agent) => {
    const name = agent.id === 'custom' ? t('acpCustomAgent') : agent.name
    const tick = checkbox(undefined, name, saved.agents.includes(agent.id), agent.id)
    allowed.append(tick.wrap)
    return tick.input
  })
  const custom = el('label', t('acpCommand'), 'acp-custom')
  const line = el('input', undefined, 'acp-custom-line')
  Object.assign(line, { autocomplete: 'off', spellcheck: false, dir: 'ltr', maxLength: 1024 })
  line.placeholder = 'qodercli --acp'
  line.value = saved.custom
  custom.append(line, el('span', t('acpTermsNote')))
  custom.lastElementChild!.className = 'muted'
  const status = el('p', undefined, 'acp-local-status')
  status.setAttribute('role', 'status')

  const show = () => {
    notice.hidden = !on.input.checked
    custom.hidden = !ticks.some((tick) => tick.value === 'custom' && tick.checked)
  }
  /** The controls as `settings` say (after a cancel). */
  const restore = (settings: AgentHostSettings) => {
    on.input.checked = understood.input.checked = settings.enabled
    for (const tick of ticks) tick.checked = settings.agents.includes(tick.value)
    line.value = settings.custom
    show()
  }
  const store = async () => {
    status.textContent = ''
    const next: AgentHostSettings = {
      // on only once the user ticked "I understand"
      enabled: on.input.checked && understood.input.checked,
      agents: ticks.filter((tick) => tick.checked).map((tick) => tick.value),
      custom: line.value.trim(),
    }
    const result = await save(next)
    if (result === 'saved') current = next
    else if (result === 'cancelled') restore(current)
    status.textContent = t(
      result === 'saved'
        ? 'acpSaved'
        : result === 'cancelled'
          ? 'acpSaveCancelled'
          : 'acpSaveFailed',
    )
  }
  on.input.addEventListener('change', () => {
    // switched on: the notice first, nothing saved before "I understand"; switched off:
    // the notice again next time
    understood.input.checked = false
    show()
    if (!on.input.checked) void store()
  })
  understood.input.addEventListener('change', () => void store())
  for (const tick of ticks)
    tick.addEventListener('change', () => {
      show()
      void store()
    })
  line.addEventListener('change', () => void store())

  show()
  box.replaceChildren(
    el('h3', t('acpLocalTitle')),
    on.wrap,
    notice,
    el('p', t('acpAllowed')),
    allowed,
    custom,
    status,
  )
}
