<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- The AI button's panel beside the active editor (docs/spec/shell.md, Agent dock): the title
     AI, a key tab (the AI settings) and, with a usable configuration, a robot tab (the shared
     agent panel: the tab's conversation, or the shell conversation on Home and in tabs without
     an agent surface). Loaded lazily once a usable configuration exists or the AI button opens
     it; stays mounted afterwards so every tab keeps its conversation and Undo run after
     Forget. -->
<script lang="ts">
  import { trustedHtml } from '@gladoffice/platform/trusted-types'
  import { onDestroy, untrack } from 'svelte'
  import { format, htmlDir } from '@gladoffice/i18n'
  import { tabListKeydown } from '@gladoffice/ui/tab-keys'
  import type { AgentSession } from '@gladoffice/ai-web/agent-session'
  import AgentPanel from '@gladoffice/ai-web/AgentPanel.svelte'
  import { createAgentPanelModel, type AgentPanelSnapshot } from '@gladoffice/ai-web/agent-panel'
  import {
    createAgentPanelLauncher,
    type AgentPanelLaunchPreset,
  } from '@gladoffice/ai-web/agent-panel-launch'
  import { createAgentPanelLocale } from '@gladoffice/ai-web/agent-panel-locale'
  import {
    agentAttachmentEnglish,
    loadAgentAttachmentStrings,
    type AgentAttachmentStrings,
  } from '@gladoffice/ai-web/agent-attachments-strings'
  import { loadSheetsAgentPresets } from '@gladoffice/ai-web/agent-panel-sheets-presets'
  import { loadDocsAgentPresets } from '@gladoffice/docs-core/ai/agent-presets'
  import type { StylePickerService } from '@gladoffice/artboard/style-picker'
  import { createAgentDockController, VISUAL_KINDS, type AgentDockSource } from '../agent-dock'
  import { stylePickerService } from '../style-service'
  import { icon, lucideIcon } from '../icons'
  import { Bot, KeyRound } from '../vendor/lucide/icons'
  import { currentLang, t } from '../i18n/runtime.svelte'
  import '../i18n/en-late'
  import { theme } from '../lib/theme.svelte'
  import { notify } from '../lib/notices.svelte'
  import { messageForError } from '../lib/error-message'
  import { workspace, ai, activeTab } from '../lib/workspace.svelte'
  import {
    agentDock,
    closeAgentDock,
    showAgentDockTab,
    SHELL_CONVERSATION,
    type AgentDockTab,
  } from '../lib/agent-dock.svelte'
  import { askConfirm } from '../lib/dialogs.svelte'
  import { aiInUse, bothSetUp, chooseAi, chooseAppWhenApplied } from '../lib/ai-in-use.svelte'
  import AgentListen from './AgentListen.svelte'
  import AiSettings from './AiSettings.svelte'
  import { agentDockActions } from '../agent-dock-actions'

  // Trusted bundled registries per editor kind, in the shell language.
  const presetLoaders: Record<
    string,
    (lang: string) => Promise<readonly AgentPanelLaunchPreset[]>
  > = {
    pdf: async (lang) =>
      (await import('@gladoffice/ai-web/agent-panel-pdf-presets')).loadPdfAgentPresets(lang),
    docs: loadDocsAgentPresets,
    sheets: loadSheetsAgentPresets,
  }
  // Composer chips: PDF lists every whole-document preset; Docs and Sheets their ribbon trio/pair.
  const chipIds: Record<string, readonly string[]> = {
    docs: ['docs.summarize', 'docs.polish', 'docs.tidy'],
    sheets: ['sheets.check', 'sheets.analyze'],
  }
  let registry = $state.raw<Record<string, readonly AgentPanelLaunchPreset[]>>({})
  // Bumped after every sync so the active model is read again.
  let version = $state(0)
  const controller = createAgentDockController({
    createModel: createAgentPanelModel,
    createLauncher: createAgentPanelLauncher,
    resolvePreset: (kind, id) => registry[kind]?.find((preset) => preset.id === id),
    open(tabId) {
      if (workspace.active !== tabId) return
      agentDock.open = true
      // an editor's AI action asks the assistant
      showAgentDockTab('assistant')
    },
    // Clearing an editor's batch queue asks in the shell's own dialog.
    confirmClear: (count) => {
      const strings = panelLocale.queueStrings
      return askConfirm({
        title: strings.title,
        message: format(strings.confirmClear, {
          count: new Intl.NumberFormat(panelLocale.lang).format(count),
        }),
        confirm: strings.clear,
      })
    },
  })
  const locale = createAgentPanelLocale()
  let panelLocale = $state.raw(locale.snapshot)
  const unsubscribeLocale = locale.subscribe((snapshot) => (panelLocale = snapshot))
  onDestroy(() => {
    unsubscribeLocale()
    locale.dispose()
    controller.dispose()
  })

  // One model per tab session; a session that ends disposes its model.
  $effect(() => {
    const sources: AgentDockSource[] = workspace.tabs.map((tab) => {
      const mount = tab.agentMount
      return {
        id: tab.id,
        kind: tab.kind,
        sessionId: tab.agentSessionId,
        session: tab.agentSession,
        attachments: mount?.attachments,
        editQueue: mount?.editQueue,
        track: mount?.track,
        fromFile: () => tab.fromFile,
        ...(mount
          ? {
              releaseSelection: (id: string) => mount.releaseSelection(id),
              navigate: (href: string) => mount.navigate(href),
              abandonWriter: () => mount.abandonWriter(),
              stopWriter: () => mount.stopWriter(),
              setOcr: (enabled: boolean) => mount.setOcr(enabled),
            }
          : {}),
      }
    })
    // the shell conversation: Home, and tabs whose editor has no agent surface
    if (shellSession)
      sources.push({
        id: SHELL_CONVERSATION,
        kind: 'shell',
        sessionId: SHELL_CONVERSATION,
        session: shellSession,
      })
    const active = conversation
    untrack(() => {
      controller.sync(sources, active)
      version += 1
    })
  })

  const tab = $derived(activeTab())
  // The shell conversation (docs/spec/shell.md, Agent dock › Everywhere): created once a usable
  // configuration exists, kept for the page.
  let shellSession = $state.raw<AgentSession | undefined>()
  let shellMount: { dispose(): Promise<void> } | undefined
  let shellLoading = false
  let shellFailed = $state<string>()
  // reopening the dock (or Try again) loads a shell conversation that could not load
  let shellTries = $state(0)
  $effect(() => {
    void [agentDock.open, shellTries]
    if (!ai.available || shellMount || shellLoading) return
    shellLoading = true
    shellFailed = undefined
    const failed = (error: unknown) => {
      void shellMount?.dispose()
      shellMount = undefined
      shellFailed = messageForError(error)
    }
    void import('../shell-conversation')
      .then(({ loadShellConversation }) => {
        shellMount = loadShellConversation({
          where: () => shellWhere(),
          changed: (session, failure) => {
            shellSession = session
            if (failure !== undefined) failed(failure)
          },
        })
      })
      .catch(failed)
      .finally(() => (shellLoading = false))
  })
  onDestroy(() => void shellMount?.dispose())
  /** Where the user is, for the shell conversation's context (English: the model reads it). */
  function shellWhere(): string {
    const current = activeTab()
    if (!current)
      return 'The user is on Home: the start page with the create cards, templates, recent files and the libraries.'
    return `The user is in the ${current.kind} tab "${current.title}", whose editor offers no AI tools of its own; answer with the workspace tools and the guide.`
  }
  // A shell run that brings a document forward (tab_activate) keeps running and shown.
  let shellBusy = $state(false)
  $effect(() =>
    shellSession?.subscribe((next) => {
      shellBusy = next.status !== 'idle' && next.status !== 'disposed'
    }),
  )
  // A tab still opening has no conversation yet: the shell's in its place would take the words
  // typed meanwhile, and be swapped away. `mounted` follows the editor's agent-ready.
  const opening = $derived(
    !!tab &&
      !tab.agentSession &&
      !tab.agentFailed &&
      !tab.failure &&
      (!tab.mounted || tab.agentMount?.available === true),
  )
  /** The conversation the assistant tab shows: the active tab's, else the shell's. */
  const conversation = $derived(
    tab && (tab.agentSession || opening) && !shellBusy ? tab.id : SHELL_CONVERSATION,
  )
  const model = $derived.by(() => {
    void version
    return controller.model(conversation)
  })
  let snapshot = $state.raw<AgentPanelSnapshot | undefined>()
  $effect(() => {
    const current = model
    if (!current) {
      snapshot = undefined
      return
    }
    return current.subscribe((next) => (snapshot = next))
  })
  // After Forget, a tab's transcript and Undo run stay reachable while the dock is open.
  const history = $derived(
    !!snapshot &&
      (snapshot.session.messages.length > 0 ||
        !!snapshot.session.displayMessages?.length ||
        snapshot.session.runs.length > 0 ||
        snapshot.session.status !== 'idle'),
  )
  // The robot tab exists while a usable configuration exists, and after Forget while the
  // conversation's transcript or Undo run is there (docs/spec/shell.md, Agent dock).
  const assistantTab = $derived(ai.available || history)
  /** The tab the dock shows: the key tab whenever the robot tab is gone. */
  const shown = $derived<AgentDockTab>(
    agentDock.tab === 'assistant' && assistantTab ? 'assistant' : 'key',
  )
  // Without the robot tab the dock is on the key tab, and stays there when a configuration
  // becomes usable: only the ready offer or the user moves it (shell.md, Agent dock).
  $effect.pre(() => {
    if (!assistantTab && agentDock.tab === 'assistant') agentDock.tab = 'key'
  })
  const panelShown = $derived(shown === 'assistant' && !!model)
  let tabList = $state<HTMLElement>()
  function tabKeydown(event: KeyboardEvent) {
    if (!tabList) return
    tabListKeydown(
      event,
      [...tabList.querySelectorAll<HTMLElement>('[role="tab"]')],
      htmlDir(currentLang()) === 'rtl',
    )
  }
  /** Use these settings passed and nothing was usable before: offer the assistant. */
  async function offerAssistant() {
    const go = await askConfirm({
      title: t('aiReadyTitle'),
      message: t('aiReadyMessage'),
      confirm: t('aiReadyGo'),
    })
    if (go && agentDock.open) showAgentDockTab('assistant')
  }
  // New chat: a conversation, a run or captured selections exist and no run is stopping.
  const canNewChat = $derived(
    !!snapshot &&
      !snapshot.disposed &&
      !snapshot.undoPending &&
      !['stopping', 'disposed'].includes(snapshot.session.status) &&
      (snapshot.session.messages.length > 0 ||
        !!snapshot.session.displayMessages?.length ||
        snapshot.session.status !== 'idle' ||
        snapshot.queue.length > 0 ||
        snapshot.hasLastRequest),
  )
  let clearing = $state(false)
  async function newChat() {
    const current = conversation
    if (clearing) return
    clearing = true
    try {
      // A refusal (an uncertain outcome) keeps everything; the panel shows the status.
      await controller.newChat(current)
    } finally {
      clearing = false
    }
  }
  // A freshly mounted panel must not treat an earlier request as its own. A
  // request made before the panel exists (the dock or the session still loading)
  // is kept only while focus stays where the user left it. Without the assistant the
  // request focuses the settings' first field.
  let panelFocus = $state(0)
  let settingsFocus = $state(0)
  let seenRequest = 0
  let pending: Element | null | undefined
  $effect(() => {
    const request = agentDock.focusRequest
    const waiting = shown === 'assistant' && !model
    const ready = agentDock.open && !waiting
    if (request !== seenRequest) {
      seenRequest = request
      pending = document.activeElement
    }
    if (!agentDock.open) pending = undefined
    if (!ready || pending === undefined) return
    const owner = pending
    pending = undefined
    if (document.activeElement !== owner) return
    if (panelShown) panelFocus += 1
    else settingsFocus += 1
  })
  /** Escape on the key tab closes the dock (the assistant handles its own) and gives the focus back. */
  function keydown(event: KeyboardEvent) {
    if (event.key !== 'Escape' || panelShown || event.defaultPrevented) return
    event.preventDefault()
    closeAgentDock()
    focusAiEntry()
  }
  /** The AI button, or the bar's Menu where the button is hidden (a phone). */
  function focusAiEntry() {
    const button = document.getElementById('ai-button')
    const shown = button?.checkVisibility?.() !== false
    ;(shown ? button : document.getElementById('bar-menu-button'))?.focus()
  }
  $effect(() => {
    if (!model) panelFocus = 0
  })

  // Editor AI actions arrive on the active tab; route each one exactly once.
  $effect(() => {
    void version
    const current = tab
    const request = current?.agentLaunch
    if (!current || !request || !current.agentSession) return
    // while a shell run keeps the dock, the tab's launch waits for its own conversation
    if (conversation !== current.id) return
    // A preset waits for its kind's registry, which loads with the first tab of that kind.
    if (request.presetId && !registry[current.kind]) return
    untrack(() => {
      if (!controller.model(current.id)) return
      current.agentLaunch = undefined
      void controller.launch(current.id, request).then((reply) => {
        if (!reply.ok && workspace.active === current.id) notify(() => t('agentLaunchFailed'), true)
      })
    })
  })

  $effect(() => {
    const lang = currentLang()
    void locale.changeLanguage(lang).then((changed) => {
      if (!changed && currentLang() === lang && locale.snapshot.lang !== lang)
        notify(() => t('languageLoadFailed'), true)
    })
  })
  // Attachment reasons and the OCR label follow the shell language.
  let attachmentStrings = $state.raw<AgentAttachmentStrings>(agentAttachmentEnglish)
  $effect(() => {
    const lang = currentLang()
    let live = true
    loadAgentAttachmentStrings(lang).then(
      (strings) => {
        if (live) attachmentStrings = strings
      },
      () => {},
    )
    return () => {
      live = false
    }
  })
  // The provider controls of open editors use these registries in the shell language.
  const presetKinds = $derived(
    [...new Set(workspace.tabs.map((tab) => tab.kind))]
      .filter((kind) => kind in presetLoaders)
      .join(),
  )
  $effect(() => {
    const lang = currentLang()
    let live = true
    if (!ai.available && !history) return
    for (const kind of presetKinds.split(',').filter(Boolean))
      presetLoaders[kind](lang).then(
        (presets) => {
          if (live) registry = { ...registry, [kind]: presets }
        },
        () => {},
      )
    return () => {
      live = false
    }
  })
  // The Style button of Design, Website & App and Slides opens the gallery's style picker
  // (docs/spec/ai-panel-runtime-ui.md, Style and Review before finishing), loaded when asked.
  type PickerView = typeof import('./AgentStylePicker.svelte').default
  let Picker = $state.raw<PickerView>()
  let pickerService = $state.raw<StylePickerService>()
  let pickerTab = $state<string>()
  async function chooseStyle() {
    const current = tab
    if (!current) return
    try {
      ;[Picker, pickerService] = await Promise.all([
        Picker ?? import('./AgentStylePicker.svelte').then((module) => module.default),
        pickerService ?? stylePickerService(),
      ])
      if (workspace.active === current.id) pickerTab = current.id
    } catch {
      notify(() => t('agentLaunchFailed'), true)
    }
  }
  // the Style button, the chips and the tool buttons belong to a tab's own conversation, not
  // the shell's (nor while a shell run keeps the dock)
  const own = $derived(!!tab?.agentSession && conversation === tab.id)
  /** the tab whose last run can be heard before it is kept (docs/spec/ai.md) */
  const heard = $derived(
    own && agentDock.open && (tab?.kind === 'music' || tab?.kind === 'audio') ? tab : undefined,
  )
  const chooser = $derived(
    own && tab && VISUAL_KINDS.has(tab.kind) ? () => void chooseStyle() : undefined,
  )
  const pickerKind = $derived(tab?.kind === 'slides' ? 'deck' : (tab?.docKind ?? 'design'))
  // a tab switch closes the picker
  $effect(() => {
    if (pickerTab && pickerTab !== tab?.id) pickerTab = undefined
  })

  const presets = $derived.by(() => {
    const kind = (own && tab?.kind) || ''
    const all = registry[kind] ?? []
    const chips = chipIds[kind]
    return chips
      ? all.filter((preset) => chips.includes(preset.id))
      : kind === 'pdf'
        ? all.filter((preset) => !preset.requiresSelection)
        : []
  })
  // the composer's tool buttons for this tab: Annotate on the artboard editors (shell.md)
  const actions = $derived(
    agentDockActions(
      own ? tab : undefined,
      { annotate: t('agentAnnotate'), annotateHint: t('agentAnnotateHint') },
      icon,
    ),
  )
</script>

<!-- The panel inside is the labelled landmark; the dock is only its frame. -->
<!-- svelte-ignore a11y_no_static_element_interactions -->
<div class="agent-dock" id="agent-dock" hidden={!agentDock.open} onkeydown={keydown}>
  <div class="agent-dock-head">
    <h2 id="agent-dock-title">{t('aiPanelTitle')}</h2>
    <!-- two tabs shaped like the file tabs (styles.css, .tab-shape) -->
    <!-- svelte-ignore a11y_interactive_supports_focus -->
    <div
      class="agent-dock-tabs"
      role="tablist"
      aria-labelledby="agent-dock-title"
      bind:this={tabList}
      onkeydown={tabKeydown}
    >
      <button
        type="button"
        role="tab"
        id="agent-dock-key-tab"
        class="tab-shape agent-dock-tab"
        class:ai-ready={ai.available}
        aria-selected={shown === 'key'}
        aria-controls="agent-dock-content"
        tabindex={shown === 'key' ? 0 : -1}
        aria-label={t('aiKeyTab')}
        title={t('aiKeyTab')}
        onclick={() => (agentDock.tab = 'key')}
        >{@html trustedHtml(lucideIcon('key', KeyRound))}{#if ai.available}{@html trustedHtml(
            icon('check', 'ai-ready-check'),
          )}{/if}</button
      >
      {#if assistantTab}
        <button
          type="button"
          role="tab"
          id="agent-dock-assistant-tab"
          class="tab-shape agent-dock-tab"
          aria-selected={shown === 'assistant'}
          aria-controls="agent-dock-content"
          tabindex={shown === 'assistant' ? 0 : -1}
          aria-label={t('agentDock')}
          title={t('agentDock')}
          onclick={() => (agentDock.tab = 'assistant')}
          >{@html trustedHtml(lucideIcon('bot', Bot))}</button
        >
      {/if}
    </div>
    <button
      class="icon-button agent-dock-close"
      aria-label={t('agentDockClose')}
      title={t('agentDockClose')}
      onclick={() => {
        closeAgentDock()
        focusAiEntry()
      }}>{@html trustedHtml(icon('close'))}</button
    >
  </div>
  <div
    class="agent-dock-content"
    id="agent-dock-content"
    role="tabpanel"
    aria-labelledby={shown === 'key' ? 'agent-dock-key-tab' : 'agent-dock-assistant-tab'}
  >
    {#if agentDock.open}
      <!-- kept mounted while the assistant shows, so a save's message stays -->
      <div class="agent-dock-key" hidden={shown !== 'key'}>
        {#if bothSetUp()}
          <fieldset class="agent-dock-ai-in-use">
            <legend>{t('aiInUse')}</legend>
            {#each [['app', t('aiInUseApp')], ['outside', t('aiInUseOutside')]] as const as [which, label] (which)}
              <label
                ><input
                  type="radio"
                  name="agent-dock-ai-in-use"
                  value={which}
                  checked={aiInUse() === which}
                  onchange={() => chooseAi(which)}
                />{label}</label
              >
            {/each}
          </fieldset>
        {/if}
        <AiSettings
          focusRequest={settingsFocus}
          onReady={(first) => {
            chooseAppWhenApplied()
            if (first) void offerAssistant()
          }}
        />
      </div>
    {/if}
    {#if shown === 'assistant'}
      {#if panelShown && model}
        <div class="agent-dock-panel">
          <AgentPanel
            {model}
            strings={panelLocale.strings}
            queueStrings={panelLocale.queueStrings}
            {attachmentStrings}
            lang={panelLocale.lang}
            theme={theme.effective}
            {presets}
            focusRequest={panelFocus}
            pictures={ai.pictures}
            heading={false}
            onChooseStyle={chooser}
            {actions}
            onClose={closeAgentDock}
            onNavigate={(href) => controller.navigate(conversation, href)}
          />
        </div>
      {:else if shellFailed && !shellSession && conversation === SHELL_CONVERSATION}
        <p class="agent-dock-note" role="alert">
          {t('agentDockLoadFailed', { error: shellFailed })}
          <button class="primary-button" onclick={() => shellTries++}>{t('tryAgain')}</button>
        </p>
      {:else}
        <p class="agent-dock-note" role="status">{t('openingWorkspace')}</p>
      {/if}
    {/if}
  </div>
  {#if Picker && pickerService && model && pickerTab === tab?.id}
    <Picker
      service={pickerService}
      docKind={pickerKind}
      current={snapshot?.style ?? undefined}
      onPick={(choice) => {
        model.setStyle(choice ? { id: choice.id, name: choice.name ?? choice.id } : null)
        pickerTab = undefined
      }}
      onClose={() => (pickerTab = undefined)}
    />
  {/if}
  {#if panelShown && model && snapshot && heard?.agentMount}
    {#key heard}
      <AgentListen
        surface={heard.agentMount.surface}
        runs={snapshot.session.runs}
        revision={heard.editRev}
        busy={snapshot.undoPending || snapshot.session.status !== 'idle'}
        strings={panelLocale.strings}
        discard={(runId) => model.undo(runId)}
        refused={(refused) => model.refused(refused)}
        done={() => (panelFocus += 1)}
      />
    {/key}
  {/if}
  {#if panelShown}
    <div class="agent-dock-footer">
      <button
        class="agent-dock-new-chat"
        disabled={!canNewChat || clearing}
        aria-busy={clearing}
        onclick={() => void newChat()}>{t('agentNewChat')}</button
      >
    </div>
  {/if}
</div>

<style>
  .agent-dock {
    display: flex;
    flex-direction: column;
    flex: 0 0 auto;
    inline-size: clamp(300px, 28vw, 400px);
    min-block-size: 0;
    border-inline-start: 1px solid var(--border);
    background: var(--surface);
    color: var(--text);
  }
  .agent-dock[hidden] {
    display: none;
  }
  .agent-dock-panel {
    flex: 1 1 auto;
    min-block-size: 0;
    overflow: hidden;
  }
  /* the title, the two tabs right after it, the close button at the end; the tabs stand on
     the head's bottom line and the selected one opens into the content */
  .agent-dock-head {
    display: flex;
    align-items: flex-end;
    gap: var(--space-3);
    padding: var(--space-1) var(--space-2) 0 var(--space-4);
    border-block-end: 1px solid var(--border);
  }
  .agent-dock-head h2 {
    margin: 0;
    align-self: center;
    font-size: var(--text-md, 15px);
    font-weight: 600;
  }
  .agent-dock-tabs {
    display: flex;
    gap: 2px;
    /* room for the outer foot curves */
    padding-inline: 8px;
    margin-block-end: -1px;
  }
  .agent-dock-tab {
    --tab-selected-fill: var(--surface);
    justify-content: center;
    inline-size: 40px;
    block-size: 32px;
    padding: 0;
    cursor: pointer;
    font: inherit;
  }
  .agent-dock-tab :global(.icon) {
    width: 18px;
    height: 18px;
  }
  .agent-dock-close {
    margin-inline-start: auto;
    align-self: center;
  }
  .agent-dock-content {
    display: flex;
    flex-direction: column;
    flex: 1 1 auto;
    min-block-size: 0;
  }
  .agent-dock-key {
    flex: 1 1 auto;
    min-block-size: 0;
    overflow: auto;
  }
  .agent-dock-key[hidden] {
    display: none;
  }
  .agent-dock-ai-in-use {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-1) var(--space-4);
    margin: 0;
    padding: var(--space-2) var(--space-4);
    border: 0;
    border-block-end: 1px solid var(--border);
    font-size: 13px;
  }
  .agent-dock-ai-in-use legend {
    float: inline-start;
    margin-inline-end: var(--space-2);
    padding: 0;
    font-weight: 600;
  }
  .agent-dock-ai-in-use label {
    display: inline-flex;
    align-items: center;
    gap: var(--space-1);
    cursor: pointer;
  }
  .agent-dock-note {
    margin: 0;
    flex: 1 1 auto;
    padding: var(--space-4);
    color: var(--text-secondary);
  }
  .agent-dock-footer {
    display: flex;
    align-items: center;
    gap: var(--space-2);
    padding: var(--space-1) var(--space-4) var(--space-2);
    border-block-start: 1px solid var(--border);
  }
  .agent-dock-new-chat {
    border: 1px solid var(--border);
    border-radius: var(--radius-md);
    padding: var(--space-1) var(--space-3);
    background: var(--surface);
    color: var(--text);
    font-size: var(--text-sm);
  }
  .agent-dock-new-chat:hover:enabled {
    background: var(--hover);
  }
  @media (max-width: 650px) {
    .agent-dock {
      position: fixed;
      z-index: 30;
      inset-inline: 0;
      inset-block-end: 0;
      inline-size: auto;
      max-inline-size: 100vw;
      /* a phone gets most of the screen, the conversation first */
      block-size: 85dvh;
      border-inline-start: 0;
      border-block-start: 1px solid var(--border);
      border-start-start-radius: var(--radius-lg);
      border-start-end-radius: var(--radius-lg);
      box-shadow: var(--shadow-menu);
    }
  }
</style>
