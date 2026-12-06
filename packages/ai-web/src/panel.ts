// SPDX-License-Identifier: Apache-2.0
import {
  appliedSources,
  connectAllows,
  parseHosts,
  readAddedHosts,
  writeAddedHosts,
} from './connect-hosts'
import { trustedHtml } from '@gladoffice/platform/trusted-types'
import { format } from '@gladoffice/i18n'
import {
  AiConfigurationError,
  forgetConfiguration,
  getAgentAccess,
  getConfiguration,
  getInstructions,
  INSTRUCTION_EDITORS,
  isDeepSeekEndpoint,
  isDesktopAi,
  KEY_HELD_BY_SHELL,
  isMobileAi,
  KNOWN_MODEL_PICTURES,
  MAX_INSTRUCTIONS,
  modelReadsPictures,
  onAgentAccessChange,
  onConfigurationChange,
  onRevoked,
  providerOrigin,
  setConfiguration,
  setInstructions,
  storedRevision,
  usableConfiguration,
  validateConfiguration,
  type AiInstructions,
  type InstructionEditor,
} from './settings'
import type { AiConfiguration, Provider } from './types'
import { en, type AiPanelKey } from './locales/en'
import { aiSettingsStrings, providerProblemKey } from './provider-problems'
import { testConnection } from './provider-test'
import { escapeMarkup } from '@gladoffice/platform/escape'
import type { AgentHost } from '@gladoffice/platform'
import { acpAgent } from './acp-agents'
import { renderLocalAgentSettings } from './acp-local-settings'
import { acpStatusFor, probeAcpAgents, renderAcpStatus, type AcpProbe } from './acp-settings'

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
  acpOff: 'acpOffDesktop',
  acpNoneTicked: 'acpNoneTickedDesktop',
  forgetFailed: 'forgetFailedDesktop',
  help_custom: 'help_customDesktop',
  problem_unreachable: 'problem_unreachableDesktop',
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

/** What the Provider menu offers: the providers, and presets of the custom endpoint. */
type Choice = Exclude<Provider, 'custom'> | 'deepseek' | 'openrouter' | 'custom'
const CHOICES: readonly Choice[] = [
  'anthropic',
  'openai',
  'gemini',
  'deepseek',
  'openrouter',
  'custom',
  'acp',
  'prompt',
]
/** Brand names, shown as written (never translated). */
const NAMES: Partial<Record<Choice, string>> = {
  anthropic: 'Anthropic',
  openai: 'OpenAI',
  gemini: 'Google Gemini',
  deepseek: 'DeepSeek',
  openrouter: 'OpenRouter',
}
/** Custom-endpoint presets: base URL and known model ids (KNOWN_MODEL_PICTURES says which read pictures). */
const PRESETS: Partial<Record<Choice, { baseUrl: string; models: string[] }>> = {
  deepseek: {
    baseUrl: 'https://api.deepseek.com',
    models: ['deepseek-flash', 'deepseek-v4-pro'],
  },
  openrouter: { baseUrl: 'https://openrouter.ai/api/v1', models: [] },
}
const providerOf = (choice: Choice): Provider => (PRESETS[choice] ? 'custom' : (choice as Provider))
function choiceOf(configuration: AiConfiguration): Choice {
  if (configuration.provider !== 'custom') return configuration.provider
  const preset = CHOICES.find((c) => PRESETS[c]?.baseUrl === configuration.baseUrl)
  return preset ?? 'custom'
}

export interface AiPanelOptions {
  /** An @gladoffice/i18n language code; English when absent or not translated. */
  lang?: string
  /** The editor whose instructions the Instructions section shows first (the active tab's). */
  editor?: string
  /**
   * The host's shared form CSS (`@gladoffice/ui/form-controls.css`), added inside the
   * panel's shadow root so its controls look like every other form (docs/spec/shell.md,
   * UI consistency).
   */
  formStyles?: string
  /**
   * The agent host a local agent would run on now (the desktop app's or the browser
   * extension's), for the Status line's probe; undefined without one (docs/spec/ai-acp.md).
   */
  agentHost?: () => AgentHost | undefined | Promise<AgentHost | undefined>
  /**
   * "Use these settings" passed its connection test and no usable configuration existed
   * before: the shell offers the assistant (docs/spec/ai.md, Use these settings runs the
   * connection test).
   */
  onReady?: () => void
}

export interface AiPanelHandle {
  dispose(): void
  /** focus the first field (the provider menu) */
  focus(): void
  /** the Instructions section follows the active tab's editor; the rest of the form stays */
  setEditor(editor: string | undefined): void
}

export async function mountAiPanel(
  container: HTMLElement,
  options: AiPanelOptions = {},
): Promise<AiPanelHandle> {
  const strings = await aiSettingsStrings(options.lang)
  const wording: Wording = isMobileAi() ? MOBILE : isDesktopAi() ? DESKTOP : {}
  const t = (key: AiPanelKey, params?: Record<string, string>) => {
    const own = wording[key] ?? key
    return format(strings[own] ?? en[own], params)
  }
  const h = (key: AiPanelKey) => escapeMarkup(t(key))
  /** A long help text behind a small "?" toggle after its field (docs/spec/ai.md, Where they show). */
  const help = (topic: AiPanelKey, body: string) => {
    const name = escapeMarkup(t('helpAbout', { topic: t(topic) }))
    return `<details class="help"><summary aria-label="${name}" title="${name}">?</summary>${body}</details>`
  }
  const host = document.createElement('div')
  container.append(host)
  const root = host.attachShadow({ mode: 'open' })
  // Static trusted markup only; dynamic strings always use textContent.
  root.innerHTML = trustedHtml(`<style>
    :host {display:block; font:14px/1.5 var(--font-ui,system-ui),sans-serif; color:var(--text,CanvasText); background:var(--surface,Canvas); height:100%; min-width:0}
    * {box-sizing:border-box} form {padding:16px} h2 {font-size:18px;margin:0 0 12px} label {display:block;margin:10px 0}
    :where(button,input,select,textarea,summary):focus-visible {outline:2px solid var(--accent,Highlight);outline-offset:2px}
    select,input,button {font:inherit;color:inherit} input:not([type=checkbox]):not([type=radio]),select {display:block;width:100%;margin-top:4px}
    button {padding:8px 12px;border-radius:var(--radius-md,6px);border:1px solid var(--border,ButtonBorder);background:var(--hover,ButtonFace);cursor:pointer} button:disabled {opacity:.6;cursor:wait}
    button[type=submit] {border-color:var(--accent,ButtonBorder);background:var(--accent,ButtonFace);color:var(--surface,ButtonText)}
    .buttons {display:flex;gap:8px;flex-wrap:wrap} .muted {font-size:12px;color:var(--text-secondary,GrayText)} [role=status] {white-space:pre-wrap;margin:10px 0}
    details.help {margin:-6px 0 10px} details.help > summary {list-style:none;display:inline-grid;place-items:center;inline-size:20px;block-size:20px;border:1px solid var(--border,ButtonBorder);border-radius:50%;font-size:12px;line-height:1;color:var(--text-secondary,GrayText);cursor:pointer}
    details.help > summary::-webkit-details-marker {display:none} details.help[open] > summary {color:var(--text,CanvasText);background:var(--hover,ButtonFace)} details.help p {margin:6px 0}
    label[hidden] + details.help {display:none}
    fieldset {border:1px solid var(--border,ButtonBorder);border-radius:6px;margin:12px 0;padding:8px 12px} legend {padding:0 4px} fieldset[hidden],label[hidden] {display:none}
    textarea {display:block;width:100%;margin-top:4px;resize:vertical}
    .acp-status p {margin:4px 0} .acp-line {display:flex;gap:8px;align-items:center;flex-wrap:wrap} .acp-line code {overflow-wrap:anywhere} .acp-copy {padding:2px 8px}
    .acp-local h3 {font-size:15px;margin:16px 0 4px} .acp-local label {margin:6px 0} .acp-notice {border:1px solid var(--border,ButtonBorder);border-radius:6px;padding:4px 12px;margin:6px 0} .acp-notice ul {margin:4px 0;padding-inline-start:20px} .acp-local [hidden] {display:none}
  </style>
  <form id="settings" class="gladoffice-form">
    <label>${h('provider')}<select id="provider"></select></label>
    ${help('provider', '<p id="provider-help" class="muted"></p><p class="muted">' + h('byokNote') + '</p>')}
    <label id="endpoint-label" hidden>${h('customBaseUrl')}<input id="endpoint" type="url" placeholder="https://example.com/v1" autocomplete="off" dir="ltr"></label>
    <label id="acp-agent-label" hidden>${h('acpAgent')}<select id="acp-agent"></select></label>
    <p id="acp-terms" class="muted" hidden>${h('acpTermsNote')}</p>
    <div id="acp-status" class="acp-status" hidden></div>
    <div id="acp-local" class="acp-local" hidden></div>
    <label id="model-label">${h('modelId')}<input id="model" required list="models" placeholder="${h('modelPlaceholder')}" autocomplete="off" dir="ltr"></label>
    <datalist id="models"></datalist>
    <label id="key-label">${h('apiKey')}<input id="key" type="password" required autocomplete="off" spellcheck="false" dir="ltr"></label>
    <label id="thinking-label" hidden>${h('thinkingMode')}<select id="thinking"><option value="auto">${h('thinkingAuto')}</option><option value="on">${h('thinkingOn')}</option><option value="off">${h('thinkingOff')}</option></select></label>
    ${help('thinkingMode', `<p class="muted">${h('thinkingModeNote')}</p>`)}
    <label id="pictures-label" hidden><input id="pictures" type="checkbox"> ${h('pictures')}</label>
    ${help('pictures', `<p class="muted">${h('picturesNote')}</p>`)}
    <label><input id="remember" type="checkbox"> ${h('remember')}</label>
    ${help('remember', `<p class="muted">${h('rememberNote')}</p>`)}
    <div class="buttons"><button id="use" type="submit">${h('useSettings')}</button><button id="test" type="button">${h('testConnection')}</button><button id="forget" type="button">${h('forgetKey')}</button></div>
    <p id="settings-status" role="status"></p>
    <label id="hosts-label" hidden>${h('hostsLabel')}<textarea id="hosts" rows="3" dir="ltr" spellcheck="false" placeholder="api.example.com"></textarea><span class="muted" style="display:block">${h('hostsNote')}</span></label>
    <fieldset id="instructions" hidden><legend>${h('instructionsTitle')}</legend>
      ${help('instructionsTitle', `<p class="muted">${h('instructionsNote')}</p>`)}
      <label>${h('instructionsEditor')}<select id="instructions-editor"></select></label>
      <label>${h('instructionsText')}<textarea id="instructions-text" rows="5" maxlength="${MAX_INSTRUCTIONS}" dir="auto" placeholder="${h('instructionsPlaceholder')}"></textarea></label>
      <div class="buttons"><button id="instructions-save" type="button">${h('saveInstructions')}</button></div>
      <p id="instructions-status" role="status"></p>
    </fieldset>
  </form>`)
  if (options.formStyles) {
    // first, so the panel's own rules below win over the shared zero-specificity ones
    const shared = document.createElement('style')
    shared.textContent = options.formStyles
    root.prepend(shared)
  }
  const get = <T extends HTMLElement>(id: string) => root.getElementById(id) as T
  const provider = get<HTMLSelectElement>('provider')
  const endpoint = get<HTMLInputElement>('endpoint')
  const model = get<HTMLInputElement>('model')
  const key = get<HTMLInputElement>('key')
  const remember = get<HTMLInputElement>('remember')
  const thinking = get<HTMLSelectElement>('thinking')
  const pictures = get<HTMLInputElement>('pictures')
  const acpAgentSelect = get<HTMLSelectElement>('acp-agent')
  const models = get<HTMLDataListElement>('models')
  const status = get('settings-status')
  // the hosts this page may connect to, where it is narrowed (the web; architecture.md,
  // Connections narrowed at startup): saved here, applied on the next load
  const applied = appliedSources()
  const hosts = get<HTMLTextAreaElement>('hosts')
  get('hosts-label').hidden = !applied
  hosts.value = readAddedHosts().join('\n')
  hosts.addEventListener('change', () => {
    const { origins } = parseHosts(hosts.value)
    writeAddedHosts(origins)
    hosts.value = readAddedHosts().join('\n')
  })
  /** the message for an address this page may not reach, or '' */
  const blocked = (configuration: AiConfiguration): string => {
    if (!applied || configuration.provider !== 'custom' || !configuration.baseUrl) return ''
    let origin: string
    try {
      origin = new URL(configuration.baseUrl.trim()).origin
    } catch {
      return ''
    }
    return connectAllows(applied, configuration.baseUrl.trim())
      ? ''
      : t('hostNotAllowed', { host: origin })
  }
  // Like every AI control, the Instructions appear once a provider is configured.
  const showInstructionsSection = () => {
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
  const stopListening = onConfigurationChange(showInstructionsSection)
  // the mobile app has no agent host and no live tools (docs/spec/ai-acp.md, Settings;
  // docs/spec/ai-copy-prompt.md)
  for (const id of CHOICES) {
    if ((id === 'acp' || id === 'prompt') && isMobileAi()) continue
    const option = document.createElement('option')
    option.value = id
    option.textContent =
      NAMES[id] ??
      t(id === 'acp' ? 'localAgent' : id === 'prompt' ? 'copyPromptProvider' : 'customProvider')
    provider.append(option)
  }
  /**
   * The local agent: one probe of the host lists the agents the user ticked (outside the
   * page) and their paths; the menu offers those, the status line the chosen one's.
   */
  let acpProbe: AcpProbe = { found: [] }
  /** The agent the user chose or saved, kept while the menu is rebuilt. */
  let acpChosen = ''
  let localShown = false
  const showAcp = () => {
    acpAgentSelect.replaceChildren(
      ...acpProbe.found.map(({ entry }) => {
        const option = document.createElement('option')
        option.value = entry
        option.textContent = entry === 'custom' ? t('acpCustomAgent') : acpAgent(entry)!.name
        return option
      }),
    )
    if (acpProbe.found.some((f) => f.entry === acpChosen)) acpAgentSelect.value = acpChosen
    updateHelp()
    const host = acpProbe.host
    renderAcpStatus(
      get('acp-status'),
      acpStatusFor(acpProbe, acpAgentSelect.value),
      t,
      host?.openSettings && (() => host.openSettings!()),
    )
  }
  /** The desktop app's own switch and list, read once from the app. */
  const showLocal = async (host: AgentHost | undefined) => {
    if (localShown || !host?.settings) return
    localShown = true
    const settings = host.settings
    const saved = await settings.read().catch(() => undefined)
    if (!saved) return
    renderLocalAgentSettings(get('acp-local'), saved, t, (next) =>
      settings.save(next, options.lang).then(
        () => {
          void probe()
          return 'saved' as const
        },
        (error: unknown) =>
          error instanceof Error && error.message === 'cancelled' ? 'cancelled' : 'failed',
      ),
    )
    updateHelp()
  }
  /** Probe the host and show the answer (the agent menu and the Status line). */
  let probeRevision = 0
  /** The fresh answer, or null when a later probe or a provider change took over. */
  const probe = async (): Promise<AcpProbe | null> => {
    const revision = ++probeRevision
    const box = get('acp-status')
    if (provider.value !== 'acp') return null
    renderAcpStatus(box, 'checking', t)
    const result = await probeAcpAgents(options.agentHost, !isDesktopAi())
    if (revision !== probeRevision || provider.value !== 'acp') return null
    acpProbe = result
    showAcp()
    await showLocal(result.host)
    return result
  }
  /** The model suggestions: the preset's, then any the provider listed in a test. */
  const suggest = (listed: string[] = []) => {
    const known = PRESETS[provider.value as Choice]?.models ?? []
    const ids = [...known, ...listed.filter((id) => !known.includes(id))]
    models.replaceChildren(
      ...ids.map((id) => {
        const option = document.createElement('option')
        option.value = id
        const reads = KNOWN_MODEL_PICTURES[id]
        if (reads !== undefined) option.label = t(reads ? 'modelReadsPictures' : 'modelTextOnly')
        return option
      }),
    )
  }
  const updateHelp = () => {
    const choice = provider.value as Choice
    get('provider-help').textContent = t(`help_${choice}`)
    // a local agent and copy prompt have no model, key, Thinking or pictures; copy prompt
    // has nothing to test either
    const local = choice === 'acp'
    const keyless = local || choice === 'prompt'
    get('model-label').hidden = keyless
    get('key-label').hidden = keyless
    get('test').hidden = choice === 'prompt'
    model.required = key.required = !keyless
    // the menu once the host listed ticked agents; the desktop's own switch and list
    get('acp-agent-label').hidden = !local || !acpProbe.found.length || !!acpProbe.problem
    get('acp-terms').hidden = get('acp-agent-label').hidden || acpAgentSelect.value !== 'custom'
    get('acp-status').hidden = !local
    get('acp-local').hidden = !local || !localShown
    get('endpoint-label').hidden = choice !== 'custom'
    get('pictures-label').hidden = providerOf(choice) !== 'custom'
    get('thinking-label').hidden =
      keyless || !isDeepSeekEndpoint(PRESETS[choice]?.baseUrl ?? endpoint.value)
  }
  // A saved key is bound to the origin it was saved for: no request to another origin takes
  // it, whatever the dialog did since, and the field empties once the form points elsewhere
  // (docs/spec/ai.md, Settings). `keyOrigin` is null while the field holds a key the user
  // typed and has not saved; a typed key follows the provider.
  let keyOrigin: string | null = null
  const keyMoved = (configuration: AiConfiguration) => {
    const origin = providerOrigin(configuration)
    return keyOrigin !== null && origin !== null && origin !== keyOrigin
  }
  const dropMovedKey = () => {
    if (!keyMoved(formConfiguration())) return
    key.value = ''
    keyOrigin = null
  }
  let settingsRevision = 0
  let testAbort: AbortController | undefined
  const stopAccess = onAgentAccessChange(() => testAbort?.abort())
  // the key forgotten here or in another window: the field empties and a save or test still
  // pending is dropped, so nothing sends or stores that key again. Listening before the form
  // is filled, so a Forget while it loads is not missed.
  let forgottenWhileLoading = false
  const stopRevoked = onRevoked(() => {
    forgottenWhileLoading = true
    settingsRevision += 1
    testAbort?.abort()
    key.value = ''
    keyOrigin = null
    status.textContent = ''
  })
  try {
    const saved = await getConfiguration()
    if (saved) {
      provider.value = choiceOf(saved)
      model.value = saved.model
      if (!forgottenWhileLoading) {
        key.value = saved.apiKey
        if (saved.apiKey) keyOrigin = providerOrigin(saved)
      }
      endpoint.value = saved.baseUrl ?? ''
      // absent is Auto (docs/spec/ai.md, Thinking)
      thinking.value = saved.thinking === undefined ? 'auto' : saved.thinking ? 'on' : 'off'
      pictures.checked = modelReadsPictures(saved) !== false
      remember.checked = saved.remember
      acpChosen = saved.agent ?? ''
    }
  } catch {
    status.textContent = t('storageUnavailable')
  }
  try {
    instructions = await getInstructions()
  } catch {
    instructions = {}
  }
  showInstructions()
  suggest()
  updateHelp()
  showInstructionsSection()
  void probe()
  // The key the user typed stays: only the model belongs to the provider.
  provider.addEventListener('change', () => {
    model.value = ''
    endpoint.value = PRESETS[provider.value as Choice]?.baseUrl ?? ''
    dropMovedKey()
    suggest()
    updateHelp()
    void probe()
  })
  acpAgentSelect.addEventListener('change', () => {
    acpChosen = acpAgentSelect.value
    showAcp()
  })
  endpoint.addEventListener('input', () => {
    dropMovedKey()
    updateHelp()
  })
  // a model id the app knows sets the pictures box; the user can still change it
  model.addEventListener('input', () => {
    const reads = KNOWN_MODEL_PICTURES[model.value.trim()]
    if (reads !== undefined) pictures.checked = reads
  })
  // a preset's address is its own (its field is hidden: a preset picked before the
  // settings finished loading left it empty)
  const baseUrl = () => PRESETS[provider.value as Choice]?.baseUrl ?? endpoint.value
  // what Save and Test connection take: never a saved key for another origin
  const formConfiguration = (): AiConfiguration => {
    const configuration = formFields()
    return keyMoved(configuration) ? { ...configuration, apiKey: '' } : configuration
  }
  // an edit of the held key's placeholder starts a new key: the placeholder goes, what was
  // typed stays (clear and retype), and nothing resolves a placeholder with extra characters
  let keyEdits = 0
  key.addEventListener('input', () => {
    keyEdits += 1
    keyOrigin = null
    if (key.value !== KEY_HELD_BY_SHELL && key.value.includes(KEY_HELD_BY_SHELL))
      key.value = key.value.replace(KEY_HELD_BY_SHELL, '')
  })
  const formFields = (): AiConfiguration =>
    provider.value === 'prompt'
      ? { provider: 'prompt', apiKey: '', model: '', remember: remember.checked }
      : provider.value === 'acp'
        ? {
            provider: 'acp',
            apiKey: '',
            model: '',
            agent: acpAgentSelect.value,
            remember: remember.checked,
          }
        : {
            provider: providerOf(provider.value as Choice),
            apiKey: key.value,
            model: model.value,
            remember: remember.checked,
            ...(provider.value === 'anthropic' ||
            provider.value === 'openai' ||
            provider.value === 'gemini'
              ? {}
              : { baseUrl: baseUrl() }),
            ...(thinking.value !== 'auto' && isDeepSeekEndpoint(baseUrl())
              ? { thinking: thinking.value === 'on' }
              : {}),
            ...(providerOf(provider.value as Choice) === 'custom'
              ? { pictures: pictures.checked }
              : {}),
          }
  /**
   * The connection test of `configuration` (docs/spec/ai.md, Test connection): whether it
   * passed and the line that says so, or null when a later save or test took over. A local
   * agent's test only looks the command up (docs/spec/ai-acp.md, Settings); Copy prompt has
   * nothing to test. Throws what the configuration's validation throws.
   */
  const runTest = async (
    configuration: AiConfiguration,
    revision: number,
  ): Promise<{ ok: boolean; text: string; pictures?: boolean } | null> => {
    // a newer test of any kind ends the one before: no late step of it sends a key
    testAbort?.abort()
    if (configuration.provider === 'prompt') return { ok: true, text: '' }
    if (configuration.provider === 'acp') {
      // this probe's own answer, never an earlier one (the Status line says what was found)
      const found = await probe()
      if (!found || revision !== settingsRevision) return null
      // the agent being saved, never the one the menu falls back to
      const agent = found.found.find((entry) => entry.entry === configuration.agent)
      return { ok: !found.problem && !!agent?.path, text: '' }
    }
    const warning = blocked(configuration)
    if (warning) return { ok: false, text: warning }
    // Forget, another save or a closed form aborts the test: no further step sends the key
    const controller = (testAbort = new AbortController())
    const result = await testConnection(configuration, controller.signal)
    if (revision !== settingsRevision || controller.signal.aborted) return null
    if (!result.ok) return { ok: false, text: t(providerProblemKey(result.problem)) }
    if (result.models) suggest(result.models)
    if (result.pictures !== undefined) pictures.checked = result.pictures
    const params = { model: configuration.model.trim() }
    return {
      ok: true,
      ...(result.pictures === undefined ? {} : { pictures: result.pictures }),
      text: result.listed
        ? [
            t('testOk', params),
            ...(result.pictures === undefined
              ? []
              : [t(result.pictures ? 'testPictures' : 'testNoPictures')]),
          ].join(' ')
        : t('testModelMissing', params),
    }
  }
  /** host exception text is never shown: it is not in the panel's language */
  const failure = (error: unknown) =>
    error instanceof AiConfigurationError ? t(`error_${error.problem}`) : t('saveFailed')
  // Use these settings tests the form first, then saves it with whether the test passed
  // (docs/spec/ai.md, Use these settings runs the connection test).
  get<HTMLFormElement>('settings').addEventListener('submit', async (event) => {
    event.preventDefault()
    const revision = ++settingsRevision
    const editsAtStart = keyEdits
    // The key is bound to its origin now, before the test, the configuration is installed and
    // storage awaited: a provider change while the save is pending must not carry it along. A
    // configuration with no key (Copy prompt, a local agent) leaves the field's binding.
    const configuration = formConfiguration()
    const boundBefore = keyOrigin
    const bound = configuration.apiKey.trim() ? providerOrigin(configuration) : null
    if (bound) keyOrigin = bound
    const button = get<HTMLButtonElement>('use')
    try {
      // the form's own problems first, before any request
      validateConfiguration(configuration)
      const before = usableConfiguration(await getConfiguration().catch(() => null))
      if (revision !== settingsRevision) return
      // Any settings change anywhere while the test runs (Forget in a newer form, another
      // save) wins: this save is dropped, so a forgotten key never comes back.
      // Another window's change moves the stored revision the save compares in its write.
      const generation = getAgentAccess().generation
      const stored = await storedRevision()
      if (revision !== settingsRevision) return
      status.textContent = t('testing')
      button.disabled = true
      const test = await runTest(configuration, revision)
      if (revision !== settingsRevision) return
      if (!test || getAgentAccess().generation !== generation) {
        status.textContent = ''
        return
      }
      const result = await setConfiguration(
        {
          ...configuration,
          // the picture support the test found (a custom endpoint's model list)
          ...(configuration.provider === 'custom' && test.pictures !== undefined
            ? { pictures: test.pictures }
            : {}),
          verified: test.ok,
        },
        { revision: stored },
      )
      showInstructionsSection()
      // a committed save's key leaves the form, whatever started since (a test): the field
      // holds its placeholder, which a test or save resolves through the store (keyedFetch).
      // A key the user typed since the save began stays as typed.
      if (!result.dropped && result.configuration.apiKey && keyEdits === editsAtStart) {
        key.value = result.configuration.apiKey
        keyOrigin = providerOrigin(result.configuration)
      }
      if (revision !== settingsRevision) return
      if (result.dropped) {
        status.textContent = ''
        return
      }
      // a key that could not be cleared from storage is said whether or not the test passed
      const notStored = result.warning ? [t('sessionNotStored')] : []
      if (!test.ok) {
        status.textContent = [test.text, t('notReady'), ...notStored].filter(Boolean).join(' ')
        return
      }
      const saved = t(
        result.warning
          ? 'sessionNotStored'
          : result.configuration.remember
            ? 'savedRemembered'
            : 'savedSession',
      )
      status.textContent = [test.text, saved].filter(Boolean).join(' ')
      if (!before) options.onReady?.()
    } catch (error) {
      // a later save or test has started: its binding stands, never this one's old one
      if (revision !== settingsRevision) return
      // nothing was saved: the field keeps the binding it had (unless it has moved on since)
      if (bound && keyOrigin === bound) keyOrigin = boundBefore
      status.textContent = failure(error)
    } finally {
      button.disabled = false
    }
  })
  // Tests without saving; a request only on this click (docs/spec/ai.md, Test connection).
  get<HTMLButtonElement>('test').addEventListener('click', async () => {
    const revision = ++settingsRevision
    const button = get<HTMLButtonElement>('test')
    status.textContent = provider.value === 'acp' ? '' : t('testing')
    button.disabled = true
    try {
      const test = await runTest(formConfiguration(), revision)
      if (test) status.textContent = test.text
      else if (revision === settingsRevision) status.textContent = ''
    } catch (error) {
      if (revision !== settingsRevision) return
      status.textContent = failure(error)
    } finally {
      button.disabled = false
    }
  })
  get('forget').addEventListener('click', async () => {
    // Forget empties the field and drops what is pending (onRevoked, above), then says so
    const forgetting = forgetConfiguration()
    const revision = ++settingsRevision
    try {
      const result = await forgetting
      if (revision !== settingsRevision) return
      status.textContent = t(result.warning ? 'forgetPartial' : 'forgotten')
    } catch {
      if (revision !== settingsRevision) return
      status.textContent = t('forgetFailed')
    }
  })
  return {
    dispose() {
      // a save or test still pending in this form never lands
      settingsRevision += 1
      testAbort?.abort()
      stopAccess()
      stopRevoked()
      stopListening()
      key.value = ''
      host.remove()
    },
    focus() {
      provider.focus()
    },
    setEditor(editor) {
      if (!editor || !(INSTRUCTION_EDITORS as readonly string[]).includes(editor)) return
      if (instructionsEditor.value === editor) return
      instructionsEditor.value = editor
      showInstructions()
    },
  }
}
