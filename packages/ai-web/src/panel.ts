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
  isMobileAi,
  KNOWN_MODEL_PICTURES,
  MAX_INSTRUCTIONS,
  modelReadsPictures,
  onConfigurationChange,
  providerOrigin,
  setConfiguration,
  setInstructions,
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
import { flushSync, mount, unmount } from 'svelte'
import { createComponentProps } from '@gladoffice/ui/svelte/component-props'
import type { MenuOption } from '@gladoffice/ui/svelte/menu'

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
   * Whether the settings start expanded (the default). The agent dock collapses them to
   * their summary line once a provider is configured (docs/spec/shell.md, Agent dock).
   */
  open?: boolean
}

export interface AiPanelHandle {
  dispose(): void
  /** expand or collapse the settings under their summary line */
  setOpen(open: boolean): void
  /** whether the settings are expanded now */
  readonly open: boolean
  /** focus the first field (the provider menu) */
  focus(): void
  /** the Instructions section follows the active tab's editor; the rest of the form stays */
  setEditor(editor: string | undefined): void
}

export async function mountAiPanel(
  container: HTMLElement,
  options: AiPanelOptions = {},
): Promise<AiPanelHandle> {
  // the Provider menu's Select loads with the settings, not with an editor's opening that
  // preloads this module (docs/spec/quality.md, Budgets)
  const [strings, { default: Select }] = await Promise.all([
    aiSettingsStrings(options.lang),
    import('@gladoffice/ui/svelte/Select.svelte'),
  ])
  const wording: Wording = isMobileAi() ? MOBILE : isDesktopAi() ? DESKTOP : {}
  const t = (key: AiPanelKey, params?: Record<string, string>) => {
    const own = wording[key] ?? key
    return format(strings[own] ?? en[own], params)
  }
  const h = (key: AiPanelKey) => escapeMarkup(t(key))
  const host = document.createElement('div')
  container.append(host)
  const root = host.attachShadow({ mode: 'open' })
  // Static trusted markup only; dynamic strings always use textContent.
  root.innerHTML = trustedHtml(`<style>
    :host {display:block; font:14px/1.5 var(--font-ui,system-ui),sans-serif; color:var(--text,CanvasText); background:var(--surface,Canvas); height:100%; min-width:0}
    * {box-sizing:border-box} form {padding:16px} h2 {font-size:18px;margin:0 0 12px} label,.field {display:block;margin:10px 0}
    .field .menu-select {display:flex;width:100%;margin-top:4px} .field .menu-select > button {flex:1}
    :where(button,input,textarea,summary):focus-visible {outline:2px solid var(--accent,Highlight);outline-offset:2px}
    input,button {font:inherit;color:inherit} input:not([type=checkbox]):not([type=radio]) {display:block;width:100%;margin-top:4px}
    :where(button:not([role=option]):not([aria-haspopup])) {padding:8px 12px;border-radius:var(--radius-md,6px);border:1px solid var(--border,ButtonBorder);background:var(--hover,ButtonFace);cursor:pointer} button:disabled {opacity:.6;cursor:wait}
    button[type=submit] {border-color:var(--accent,ButtonBorder);background:var(--accent,ButtonFace);color:var(--surface,ButtonText)}
    .buttons {display:flex;gap:8px;flex-wrap:wrap} .muted {font-size:12px;color:var(--text-secondary,GrayText)} [role=status] {white-space:pre-wrap;margin:10px 0}
    details {border-bottom:1px solid var(--border,ButtonBorder)} summary {padding:12px 16px;cursor:pointer}
    .summary-status {display:block;overflow-wrap:anywhere} .summary-status:empty {display:none}
    fieldset {border:1px solid var(--border,ButtonBorder);border-radius:6px;margin:12px 0;padding:8px 12px} legend {padding:0 4px} fieldset[hidden],label[hidden],.field[hidden] {display:none}
    textarea {display:block;width:100%;margin-top:4px;resize:vertical}
    .acp-status p {margin:4px 0} .acp-line {display:flex;gap:8px;align-items:center;flex-wrap:wrap} .acp-line code {overflow-wrap:anywhere} .acp-copy {padding:2px 8px}
    .acp-local h3 {font-size:15px;margin:16px 0 4px} .acp-local label {margin:6px 0} .acp-notice {border:1px solid var(--border,ButtonBorder);border-radius:6px;padding:4px 12px;margin:6px 0} .acp-notice ul {margin:4px 0;padding-inline-start:20px} .acp-local [hidden] {display:none}
  </style>
  <details id="settings-details"${options.open === false ? '' : ' open'}><summary>${h('settingsSummary')}<span id="summary-status" class="muted summary-status"></span></summary><form id="settings" class="gladoffice-form">
    <h2>${h('byokTitle')}</h2>
    <p class="muted">${h('byokNote')}</p>
    <div class="field"><span aria-hidden="true">${h('provider')}</span><div id="provider-menu"></div></div>
    <label id="endpoint-label" hidden>${h('customBaseUrl')}<input id="endpoint" type="url" placeholder="https://example.com/v1" autocomplete="off" dir="ltr"></label>
    <p id="provider-help" class="muted"></p>
    <div id="acp-agent-label" class="field" hidden><span id="acp-agent-name">${h('acpAgent')}</span><div id="acp-agent-menu"></div></div>
    <p id="acp-terms" class="muted" hidden>${h('acpTermsNote')}</p>
    <div id="acp-status" class="acp-status" hidden></div>
    <div id="acp-local" class="acp-local" hidden></div>
    <label id="model-label">${h('modelId')}<input id="model" required list="models" placeholder="${h('modelPlaceholder')}" autocomplete="off" dir="ltr"></label>
    <datalist id="models"></datalist>
    <label id="key-label">${h('apiKey')}<input id="key" type="password" required autocomplete="off" spellcheck="false" dir="ltr"></label>
    <div id="thinking-label" class="field" hidden><span id="thinking-name">${h('thinkingMode')}</span><div id="thinking-menu"></div><span class="muted" style="display:block">${h('thinkingModeNote')}</span></div>
    <label id="pictures-label" hidden><input id="pictures" type="checkbox"> ${h('pictures')}<span class="muted" style="display:block">${h('picturesNote')}</span></label>
    <label><input id="remember" type="checkbox"> ${h('remember')}</label>
    <p class="muted">${h('rememberNote')}</p>
    <div class="buttons"><button type="submit">${h('useSettings')}</button><button id="test" type="button">${h('testConnection')}</button><button id="forget" type="button">${h('forgetKey')}</button></div>
    <p id="settings-status" role="status"></p>
    <label id="hosts-label" hidden>${h('hostsLabel')}<textarea id="hosts" rows="3" dir="ltr" spellcheck="false" placeholder="api.example.com"></textarea><span class="muted" style="display:block">${h('hostsNote')}</span></label>
    <fieldset id="instructions" hidden><legend>${h('instructionsTitle')}</legend>
      <p class="muted">${h('instructionsNote')}</p>
      <div class="field"><span id="instructions-editor-name">${h('instructionsEditor')}</span><div id="instructions-editor-menu"></div></div>
      <label>${h('instructionsText')}<textarea id="instructions-text" rows="5" maxlength="${MAX_INSTRUCTIONS}" dir="auto" placeholder="${h('instructionsPlaceholder')}"></textarea></label>
      <div class="buttons"><button id="instructions-save" type="button">${h('saveInstructions')}</button></div>
      <p id="instructions-status" role="status"></p>
    </fieldset>
  </form></details>`)
  if (options.formStyles) {
    // first, so the panel's own rules below win over the shared zero-specificity ones
    const shared = document.createElement('style')
    shared.textContent = options.formStyles
    root.prepend(shared)
  }
  const get = <T extends HTMLElement>(id: string) => root.getElementById(id) as T
  // the Provider menu is the shared Select, whose rows wrap ("Copy the prompt to my own AI
  // tool…" was wider than a phone as a native list; docs/spec/shell.md, Selects are our own)
  // the mobile app has no agent host and no live tools (docs/spec/ai-acp.md, Settings;
  // docs/spec/ai-copy-prompt.md)
  const providerOptions: MenuOption[] = CHOICES.filter(
    (id) => !((id === 'acp' || id === 'prompt') && isMobileAi()),
  ).map((id) => ({
    value: id,
    label:
      NAMES[id] ??
      t(id === 'acp' ? 'localAgent' : id === 'prompt' ? 'copyPromptProvider' : 'customProvider'),
  }))
  /** set once the form is ready: what a picked provider changes */
  let providerPicked = () => {}
  const providerProps = createComponentProps({
    id: 'provider',
    label: t('provider'),
    value: providerOptions[0]!.value,
    options: providerOptions,
    // the pick's change event: its target is the trigger, whose value is the chosen id
    onchange: (event: Event & { currentTarget: HTMLButtonElement }) => {
      providerProps.value = event.currentTarget.value
      providerPicked()
    },
  })
  const providerMenu = mount(Select, { target: get('provider-menu'), props: providerProps })
  /** the other menus: the shared Select at `#<id>-menu`, named by `#<id>-name` */
  const menus = [providerMenu]
  const menuAt = (id: string, options: MenuOption[], picked: () => void = () => {}) => {
    const props = createComponentProps({
      id,
      labelledby: `${id}-name`,
      value: options[0]?.value ?? '',
      options,
      onchange: (event: Event & { currentTarget: HTMLButtonElement }) => {
        props.value = event.currentTarget.value
        picked()
      },
    })
    menus.push(mount(Select, { target: get(`${id}-menu`), props }))
    return props
  }
  flushSync()
  const provider = {
    get value(): string {
      return providerProps.value
    },
    set value(value: string) {
      providerProps.value = providerOptions.some((option) => option.value === value)
        ? value
        : providerOptions[0]!.value
      flushSync()
    },
    focus: () => get('provider').focus(),
  }
  const endpoint = get<HTMLInputElement>('endpoint')
  const model = get<HTMLInputElement>('model')
  const key = get<HTMLInputElement>('key')
  const remember = get<HTMLInputElement>('remember')
  const thinking = menuAt('thinking', [
    { value: 'auto', label: t('thinkingAuto') },
    { value: 'on', label: t('thinkingOn') },
    { value: 'off', label: t('thinkingOff') },
  ])
  const pictures = get<HTMLInputElement>('pictures')
  // its options follow the host's probe (showAcp)
  const acpAgentSelect = menuAt('acp-agent', [], () => {
    acpChosen = acpAgentSelect.value
    showAcp()
  })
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
  const instructionsEditor = menuAt(
    'instructions-editor',
    INSTRUCTION_EDITORS.map((editor) => ({ value: editor, label: t(`editor_${editor}`) })),
    () => showInstructions(),
  )
  const instructionsText = get<HTMLTextAreaElement>('instructions-text')
  const instructionsStatus = get('instructions-status')
  let instructions: AiInstructions = {}
  instructionsEditor.value = (INSTRUCTION_EDITORS as readonly string[]).includes(
    options.editor ?? '',
  )
    ? options.editor!
    : 'docs'
  flushSync()
  const showInstructions = () => {
    instructionsText.value = instructions[instructionsEditor.value as InstructionEditor] ?? ''
    instructionsStatus.textContent = ''
  }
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
  /** The summary's one line: provider · model · whether the key is remembered (docs/spec/ai.md, Settings). */
  const summaryStatus = get('summary-status')
  const summaryLine = (saved: AiConfiguration): string => {
    const choice = choiceOf(saved)
    const keyless = saved.provider === 'acp' || saved.provider === 'prompt'
    let host = ''
    try {
      host = choice === 'custom' && saved.baseUrl ? new URL(saved.baseUrl).host : ''
    } catch {
      /* an address the form refused shows the provider's name */
    }
    const name =
      NAMES[choice] ??
      (host ||
        t(
          choice === 'acp'
            ? 'localAgent'
            : choice === 'prompt'
              ? 'copyPromptProvider'
              : 'customProvider',
        ))
    const detail =
      saved.provider === 'acp'
        ? saved.agent === 'custom'
          ? t('acpCustomAgent')
          : (acpAgent(saved.agent ?? '')?.name ?? '')
        : saved.model
    const kept = keyless ? '' : t(saved.remember ? 'statusKeyRemembered' : 'statusKeySession')
    return [name, detail, kept].filter(Boolean).join(' · ')
  }
  let summaryRevision = 0
  const refreshSummary = () => {
    const revision = ++summaryRevision
    void getConfiguration().then(
      (saved) => {
        if (revision === summaryRevision)
          summaryStatus.textContent = saved ? summaryLine(saved) : ''
      },
      () => {},
    )
  }
  const stopSummary = onConfigurationChange(refreshSummary)
  /**
   * The local agent: one probe of the host lists the agents the user ticked (outside the
   * page) and their paths; the menu offers those, the status line the chosen one's.
   */
  let acpProbe: AcpProbe = { found: [] }
  /** The agent the user chose or saved, kept while the menu is rebuilt. */
  let acpChosen = ''
  let localShown = false
  const showAcp = () => {
    acpAgentSelect.options = acpProbe.found.map(({ entry }) => ({
      value: entry,
      label: entry === 'custom' ? t('acpCustomAgent') : acpAgent(entry)!.name,
    }))
    // as a rebuilt select: the chosen agent where it is listed, else the first
    acpAgentSelect.value = acpProbe.found.some((f) => f.entry === acpChosen)
      ? acpChosen
      : (acpProbe.found[0]?.entry ?? '')
    flushSync()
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
  const probe = async () => {
    const revision = ++probeRevision
    const box = get('acp-status')
    if (provider.value !== 'acp') return
    renderAcpStatus(box, 'checking', t)
    const result = await probeAcpAgents(options.agentHost, !isDesktopAi())
    if (revision !== probeRevision || provider.value !== 'acp') return
    acpProbe = result
    showAcp()
    await showLocal(result.host)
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
  try {
    const saved = await getConfiguration()
    if (saved) {
      provider.value = choiceOf(saved)
      model.value = saved.model
      key.value = saved.apiKey
      if (saved.apiKey) keyOrigin = providerOrigin(saved)
      endpoint.value = saved.baseUrl ?? ''
      // absent is Auto (docs/spec/ai.md, Thinking)
      thinking.value = saved.thinking === undefined ? 'auto' : saved.thinking ? 'on' : 'off'
      pictures.checked = modelReadsPictures(saved) !== false
      remember.checked = saved.remember
      acpChosen = saved.agent ?? ''
      summaryStatus.textContent = summaryLine(saved)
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
  providerPicked = () => {
    model.value = ''
    endpoint.value = PRESETS[provider.value as Choice]?.baseUrl ?? ''
    dropMovedKey()
    suggest()
    updateHelp()
    void probe()
  }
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
  key.addEventListener('input', () => {
    keyOrigin = null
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
  let settingsRevision = 0
  get<HTMLFormElement>('settings').addEventListener('submit', async (event) => {
    event.preventDefault()
    const revision = ++settingsRevision
    // The key is bound to its origin now, before the configuration is installed and storage
    // awaited: a provider change while the save is pending must not carry it along. A
    // configuration with no key (Copy prompt, a local agent) leaves the field's binding.
    const configuration = formConfiguration()
    const boundBefore = keyOrigin
    const bound = configuration.apiKey.trim() ? providerOrigin(configuration) : null
    if (bound) keyOrigin = bound
    try {
      const result = await setConfiguration(configuration)
      showInstructionsSection()
      if (revision !== settingsRevision) return
      const saved = t(
        result.warning
          ? 'sessionNotStored'
          : result.configuration.remember
            ? 'savedRemembered'
            : 'savedSession',
      )
      // saved, but this page cannot reach it until the host is added and the page reloaded
      const warning = blocked(result.configuration)
      status.textContent = warning ? `${saved} ${warning}` : saved
    } catch (error) {
      // a later save or test has started: its binding stands, never this one's old one
      if (revision !== settingsRevision) return
      // nothing was saved: the field keeps the binding it had (unless it has moved on since)
      if (bound && keyOrigin === bound) keyOrigin = boundBefore
      // host exception text is never shown: it is not in the panel's language
      status.textContent =
        error instanceof AiConfigurationError ? t(`error_${error.problem}`) : t('saveFailed')
    }
  })
  // The dialog's only request, and only on this click (docs/spec/ai.md, Test connection).
  get<HTMLButtonElement>('test').addEventListener('click', async () => {
    const revision = ++settingsRevision
    const button = get<HTMLButtonElement>('test')
    status.textContent = t('testing')
    button.disabled = true
    try {
      // a local agent's test only looks the command up (docs/spec/ai-acp.md, Settings)
      if (provider.value === 'acp') {
        status.textContent = ''
        await probe()
        return
      }
      const configuration = formConfiguration()
      const warning = blocked(configuration)
      if (warning) {
        status.textContent = warning
        return
      }
      const result = await testConnection(configuration)
      if (revision !== settingsRevision) return
      if (!result.ok) {
        status.textContent = t(providerProblemKey(result.problem))
        return
      }
      if (result.models) suggest(result.models)
      if (result.pictures !== undefined) pictures.checked = result.pictures
      const params = { model: configuration.model.trim() }
      status.textContent = result.listed
        ? [
            t('testOk', params),
            ...(result.pictures === undefined
              ? []
              : [t(result.pictures ? 'testPictures' : 'testNoPictures')]),
          ].join(' ')
        : t('testModelMissing', params)
    } catch (error) {
      if (revision !== settingsRevision) return
      status.textContent =
        error instanceof AiConfigurationError ? t(`error_${error.problem}`) : t('saveFailed')
    } finally {
      button.disabled = false
    }
  })
  get('forget').addEventListener('click', async () => {
    const revision = ++settingsRevision
    key.value = ''
    try {
      const result = await forgetConfiguration()
      if (revision !== settingsRevision) return
      status.textContent = t(result.warning ? 'forgetPartial' : 'forgotten')
    } catch {
      if (revision !== settingsRevision) return
      status.textContent = t('forgetFailed')
    }
  })
  const details = get<HTMLDetailsElement>('settings-details')
  return {
    dispose() {
      stopListening()
      stopSummary()
      key.value = ''
      for (const menu of menus) void unmount(menu)
      host.remove()
    },
    setOpen(open: boolean) {
      details.open = open
    },
    get open() {
      return details.open
    },
    focus() {
      provider.focus()
    },
    setEditor(editor) {
      if (!editor || !(INSTRUCTION_EDITORS as readonly string[]).includes(editor)) return
      if (instructionsEditor.value === editor) return
      instructionsEditor.value = editor
      flushSync()
      showInstructions()
    },
  }
}
