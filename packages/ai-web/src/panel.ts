// SPDX-License-Identifier: Apache-2.0
import { format } from '@gladoffice/i18n'
import {
  AiConfigurationError,
  forgetConfiguration,
  getAgentAccess,
  getConfiguration,
  getInstructions,
  INSTRUCTION_EDITORS,
  isDesktopAi,
  isMobileAi,
  MAX_INSTRUCTIONS,
  onConfigurationChange,
  setConfiguration,
  setInstructions,
  type AiInstructions,
  type InstructionEditor,
} from './settings'
import { PROVIDERS, type DecisionProvider, type Provider } from './types'
import { en, type AiPanelKey, type AiPanelStrings } from './locales/en'

type Wording = Partial<Record<AiPanelKey, AiPanelKey>>
/** The desktop app's wording: keys in the system keychain, requests without CORS. */
const DESKTOP: Wording = {
  instructionsNote: 'instructionsNoteApp',
  instructionsSaved: 'instructionsSavedApp',
  remember: 'rememberDesktop',
  rememberNote: 'rememberNoteDesktop',
  storageUnavailable: 'storageUnavailableDesktop',
  savedRemembered: 'savedRememberedDesktop',
  sessionNotStored: 'sessionNotStoredDesktop',
  forgetPartial: 'forgetPartialDesktop',
  forgetFailed: 'forgetFailedDesktop',
  help_custom: 'help_customDesktop',
  decisionsNote: 'decisionsNoteDesktop',
}
/** The mobile app's: the desktop's, with keys in the device's secure storage (docs/spec/mobile.md). */
const MOBILE: Wording = {
  ...DESKTOP,
  remember: 'rememberMobile',
  rememberNote: 'rememberNoteMobile',
  storageUnavailable: 'storageUnavailableMobile',
  savedRemembered: 'savedRememberedMobile',
  sessionNotStored: 'sessionNotStoredMobile',
  forgetPartial: 'forgetPartialMobile',
  forgetFailed: 'forgetFailedMobile',
  help_custom: 'help_customMobile',
}

export interface AiPanelOptions {
  /** An @gladoffice/i18n language code; English when absent or not translated. */
  lang?: string
  /** The editor whose instructions the Instructions section shows first (the active tab's). */
  editor?: string
}

async function panelStrings(lang = 'en'): Promise<AiPanelStrings> {
  if (lang === 'en' || !/^[a-z]{2}(?:-TW)?$/.test(lang)) return en
  try {
    return ((await import(`./locales/${lang}.ts`)) as { default: AiPanelStrings }).default
  } catch {
    return en
  }
}

// Every string written into markup is escaped, though the dictionaries are trusted.
const escapeHtml = (text: string) =>
  text.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!)

export async function mountAiPanel(
  container: HTMLElement,
  options: AiPanelOptions = {},
): Promise<{ dispose(): void }> {
  const strings = await panelStrings(options.lang)
  const desktop = isDesktopAi()
  const wording: Wording = isMobileAi() ? MOBILE : desktop ? DESKTOP : {}
  const t = (key: AiPanelKey, params?: Record<string, string>) => {
    const own = wording[key] ?? key
    return format(strings[own] ?? en[own], params)
  }
  const h = (key: AiPanelKey) => escapeHtml(t(key))
  const host = document.createElement('div')
  container.append(host)
  const root = host.attachShadow({ mode: 'open' })
  // Static trusted markup only; dynamic strings always use textContent.
  root.innerHTML = `<style>
    :host {display:block; font:14px/1.5 system-ui,sans-serif; color:var(--text,CanvasText); background:var(--surface,Canvas); height:100%; min-width:0}
    * {box-sizing:border-box} form {padding:16px} h2 {font-size:18px;margin:0 0 12px} label {display:block;margin:10px 0}
    select,input,button {font:inherit;color:inherit} input:not([type=checkbox]):not([type=radio]),select {display:block;width:100%;padding:8px;margin-top:4px;border:1px solid var(--border,ButtonBorder);border-radius:6px;background:var(--surface,Canvas)}
    button {padding:8px 12px;border-radius:6px;border:1px solid var(--border,ButtonBorder);background:var(--hover,ButtonFace);cursor:pointer} button:disabled {opacity:.6;cursor:wait}
    .buttons {display:flex;gap:8px;flex-wrap:wrap} .muted {font-size:12px;color:var(--text-secondary,GrayText)} [role=status] {white-space:pre-wrap;margin:10px 0}
    details {border-bottom:1px solid var(--border,ButtonBorder)} summary {padding:12px 16px;cursor:pointer}
    fieldset {border:1px solid var(--border,ButtonBorder);border-radius:6px;margin:12px 0;padding:8px 12px} legend {padding:0 4px} fieldset[hidden],label[hidden] {display:none}
    textarea {display:block;width:100%;padding:8px;margin-top:4px;border:1px solid var(--border,ButtonBorder);border-radius:6px;background:var(--surface,Canvas);font:inherit;color:inherit;resize:vertical}
  </style>
  <details open><summary>${h('settingsSummary')}</summary><form id="settings">
    <h2>${h('byokTitle')}</h2>
    <p class="muted">${h('byokNote')}</p>
    <label>${h('provider')}<select id="provider"></select></label>
    <label id="endpoint-label" hidden>${h('customBaseUrl')}<input id="endpoint" type="url" placeholder="https://example.com/v1" autocomplete="off" dir="ltr"></label>
    <label>${h('modelId')}<input id="model" required placeholder="${h('modelPlaceholder')}" autocomplete="off" dir="ltr"></label>
    <label>${h('apiKey')}<input id="key" type="password" required autocomplete="off" spellcheck="false" dir="ltr"></label>
    <label><input id="remember" type="checkbox"> ${h('remember')}</label>
    <p class="muted">${h('rememberNote')}</p>
    <p id="provider-help" class="muted"></p>
    <fieldset id="decisions" hidden><legend>${h('decisionsTitle')}</legend>
      <p class="muted">${h('decisionsNote')}</p>
      <label><input type="radio" name="decide" value="model" checked> ${h('decisionsChatModel')}</label>
      <label><input type="radio" name="decide" value="jev-openrouter"> ${h('decisionsJev')}</label>
      ${desktop ? `<label><input type="radio" name="decide" value="jev-typesafe"> ${h('decisionsJevTypeSafe')}</label>` : ''}
      <label id="jev-key-label" hidden><span id="jev-key-name"></span><input id="jev-key" type="password" autocomplete="off" spellcheck="false" dir="ltr"><span id="jev-help" class="muted"></span></label>
    </fieldset>
    <div class="buttons"><button type="submit">${h('useSettings')}</button><button id="forget" type="button">${h('forgetKey')}</button></div>
    <p id="settings-status" role="status"></p>
    <fieldset id="instructions" hidden><legend>${h('instructionsTitle')}</legend>
      <p class="muted">${h('instructionsNote')}</p>
      <label>${h('instructionsEditor')}<select id="instructions-editor"></select></label>
      <label>${h('instructionsText')}<textarea id="instructions-text" rows="5" maxlength="${MAX_INSTRUCTIONS}" dir="auto" placeholder="${h('instructionsPlaceholder')}"></textarea></label>
      <div class="buttons"><button id="instructions-save" type="button">${h('saveInstructions')}</button></div>
      <p id="instructions-status" role="status"></p>
    </fieldset>
  </form></details>`
  const get = <T extends HTMLElement>(id: string) => root.getElementById(id) as T
  const provider = get<HTMLSelectElement>('provider')
  const endpoint = get<HTMLInputElement>('endpoint')
  const model = get<HTMLInputElement>('model')
  const key = get<HTMLInputElement>('key')
  const remember = get<HTMLInputElement>('remember')
  const jevKey = get<HTMLInputElement>('jev-key')
  const decideVia = (value: string) =>
    root.querySelector<HTMLInputElement>(`input[name=decide][value=${value}]`)
  // TypeSafe's own API is offered only in the desktop app (browsers are refused by CORS)
  const jevVia = (): DecisionProvider['via'] | undefined =>
    decideVia('jev-typesafe')?.checked
      ? 'jev-typesafe'
      : decideVia('jev-openrouter')!.checked
        ? 'jev-openrouter'
        : undefined
  const updateDecisions = () => {
    const via = jevVia()
    get('jev-key-label').hidden = !via
    get('jev-key-name').textContent = t(via === 'jev-typesafe' ? 'typeSafeKey' : 'openRouterKey')
    get('jev-help').textContent = t(via === 'jev-typesafe' ? 'help_jevTypeSafe' : 'help_jev')
  }
  // Like every AI control, Decisions and Instructions appear once a provider is configured.
  const showDecisions = () => {
    get('decisions').hidden = !getAgentAccess().available
    get('instructions').hidden = !getAgentAccess().available
  }
  const instructionsEditor = get<HTMLSelectElement>('instructions-editor')
  const instructionsText = get<HTMLTextAreaElement>('instructions-text')
  const instructionsStatus = get('instructions-status')
  let instructions: AiInstructions = {}
  for (const editor of INSTRUCTION_EDITORS) {
    const option = document.createElement('option')
    option.value = editor
    option.textContent = t(`editor_${editor}`)
    instructionsEditor.append(option)
  }
  instructionsEditor.value = (INSTRUCTION_EDITORS as readonly string[]).includes(
    options.editor ?? '',
  )
    ? options.editor!
    : 'docs'
  const showInstructions = () => {
    instructionsText.value = instructions[instructionsEditor.value as InstructionEditor] ?? ''
    instructionsStatus.textContent = ''
  }
  instructionsEditor.addEventListener('change', showInstructions)
  let instructionsRevision = 0
  get('instructions-save').addEventListener('click', async () => {
    const revision = ++instructionsRevision
    const editor = instructionsEditor.value as InstructionEditor
    const text = instructionsText.value
    try {
      await setInstructions(editor, text)
      instructions = await getInstructions()
      if (revision === instructionsRevision) instructionsStatus.textContent = t('instructionsSaved')
    } catch {
      if (revision === instructionsRevision)
        instructionsStatus.textContent = t('instructionsFailed')
    }
  })
  for (const value of ['model', 'jev-openrouter', 'jev-typesafe'])
    decideVia(value)?.addEventListener('change', updateDecisions)
  const stopListening = onConfigurationChange(showDecisions)
  for (const id of PROVIDERS) {
    const option = document.createElement('option')
    option.value = id
    option.textContent = id === 'custom' ? t('customProvider') : id[0]!.toUpperCase() + id.slice(1)
    provider.append(option)
  }
  const updateHelp = () => {
    get('provider-help').textContent = t(`help_${provider.value as Provider}`)
    get('endpoint-label').hidden = provider.value !== 'custom'
  }
  try {
    const saved = await getConfiguration()
    if (saved) {
      provider.value = saved.provider
      model.value = saved.model
      key.value = saved.apiKey
      endpoint.value = saved.baseUrl ?? ''
      remember.checked = saved.remember
      if (saved.decisions) {
        decideVia(saved.decisions.via)!.checked = true
        jevKey.value = saved.decisions.apiKey
      }
    }
  } catch {
    get('settings-status').textContent = t('storageUnavailable')
  }
  try {
    instructions = await getInstructions()
  } catch {
    instructions = {}
  }
  showInstructions()
  updateHelp()
  updateDecisions()
  showDecisions()
  provider.addEventListener('change', () => {
    key.value = ''
    model.value = ''
    updateHelp()
  })
  let settingsRevision = 0
  get<HTMLFormElement>('settings').addEventListener('submit', async (event) => {
    event.preventDefault()
    const revision = ++settingsRevision
    try {
      const result = await setConfiguration({
        provider: provider.value as Provider,
        apiKey: key.value,
        model: model.value,
        remember: remember.checked,
        ...(provider.value === 'custom' ? { baseUrl: endpoint.value } : {}),
        ...(jevVia() ? { decisions: { via: jevVia()!, apiKey: jevKey.value } } : {}),
      })
      showDecisions()
      if (revision !== settingsRevision) return
      get('settings-status').textContent = t(
        result.warning
          ? 'sessionNotStored'
          : result.configuration.remember
            ? 'savedRemembered'
            : 'savedSession',
      )
    } catch (error) {
      if (revision !== settingsRevision) return
      // host exception text is never shown: it is not in the panel's language
      get('settings-status').textContent =
        error instanceof AiConfigurationError ? t(`error_${error.problem}`) : t('saveFailed')
    }
  })
  get('forget').addEventListener('click', async () => {
    const revision = ++settingsRevision
    key.value = ''
    jevKey.value = ''
    decideVia('model')!.checked = true
    updateDecisions()
    try {
      const result = await forgetConfiguration()
      if (revision !== settingsRevision) return
      get('settings-status').textContent = t(result.warning ? 'forgetPartial' : 'forgotten')
    } catch {
      if (revision !== settingsRevision) return
      get('settings-status').textContent = t('forgetFailed')
    }
  })
  return {
    dispose() {
      stopListening()
      key.value = ''
      jevKey.value = ''
      host.remove()
    },
  }
}
