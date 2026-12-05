<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- The AI button's panel beside the active editor (docs/spec/shell.md, Agent dock): the AI
     settings, expanded until a provider is configured and collapsed to one line after, over
     the shared agent panel. Loaded lazily once a provider is configured or the AI button
     opens it; stays mounted afterwards so every tab keeps its conversation and Undo run
     after Forget. -->
<script lang="ts">
  import { trustedHtml } from '@gladoffice/platform/trusted-types'
  import { onDestroy, untrack } from 'svelte'
  import { format } from '@gladoffice/i18n'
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
  import { createAgentDockController, VISUAL_KINDS } from '../agent-dock'
  import { stylePickerService } from '../style-service'
  import { icon } from '../icons'
  import { currentLang, t } from '../i18n/runtime.svelte'
  import { theme } from '../lib/theme.svelte'
  import { notify } from '../lib/notices.svelte'
  import { workspace, ai, activeTab } from '../lib/workspace.svelte'
  import { agentDock, closeAgentDock } from '../lib/agent-dock.svelte'
  import { askConfirm } from '../lib/dialogs.svelte'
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
      agentDock.focusRequest += 1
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
    const sources = workspace.tabs.map((tab) => {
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
    const active = workspace.active
    untrack(() => {
      controller.sync(sources, active)
      version += 1
    })
  })

  const tab = $derived(activeTab())
  const model = $derived.by(() => {
    void version
    return tab ? controller.model(tab.id) : undefined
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
  // The assistant shows on a tab with an agent session while a provider is configured, and
  // after Forget while its transcript or Undo run is there; else the dock is its settings.
  const panelShown = $derived(!!tab && !!model && (ai.available || history))
  // the settings stay expanded on Home (no editor to assist) and until a provider is set
  const settingsExpanded = $derived(!ai.available || !tab)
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
    const current = tab
    if (!current || clearing) return
    clearing = true
    try {
      // A refusal (an uncertain outcome) keeps everything; the panel shows the status.
      await controller.newChat(current.id)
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
    const waiting = !!tab && ai.available && !model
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
  /** Escape closes the settings-only dock (the assistant handles its own) and gives the focus back. */
  function keydown(event: KeyboardEvent) {
    if (event.key !== 'Escape' || panelShown || event.defaultPrevented) return
    event.preventDefault()
    closeAgentDock()
    document.getElementById('ai-button')?.focus()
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
  const chooser = $derived(tab && VISUAL_KINDS.has(tab.kind) ? () => void chooseStyle() : undefined)
  const pickerKind = $derived(tab?.kind === 'slides' ? 'deck' : (tab?.docKind ?? 'design'))
  // a tab switch closes the picker
  $effect(() => {
    if (pickerTab && pickerTab !== tab?.id) pickerTab = undefined
  })

  const presets = $derived.by(() => {
    const kind = tab?.kind ?? ''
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
      tab,
      { annotate: t('agentAnnotate'), annotateHint: t('agentAnnotateHint') },
      icon,
    ),
  )
</script>

<!-- The panel inside is the labelled landmark; the dock is only its frame. -->
<!-- svelte-ignore a11y_no_static_element_interactions -->
<div class="agent-dock" id="agent-dock" hidden={!agentDock.open} onkeydown={keydown}>
  {#if !panelShown}
    <div class="agent-dock-head">
      <h2>{t('agentDock')}</h2>
      <button
        class="icon-button"
        aria-label={t('agentDockClose')}
        title={t('agentDockClose')}
        onclick={closeAgentDock}>{@html trustedHtml(icon('close'))}</button
      >
    </div>
  {/if}
  {#if agentDock.open}
    <AiSettings expanded={settingsExpanded} focusRequest={settingsFocus} />
  {/if}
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
        onChooseStyle={chooser}
        {actions}
        onClose={closeAgentDock}
        onNavigate={(href) => {
          if (tab) controller.navigate(tab.id, href)
        }}
      />
    </div>
  {:else if tab && ai.available}
    <p class="agent-dock-note" role="status">
      {tab.mounted ? t('agentDockUnsupported') : t('openingWorkspace')}
    </p>
  {/if}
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
  .agent-dock-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-2);
    padding: var(--space-2) var(--space-2) var(--space-2) var(--space-4);
    border-block-end: 1px solid var(--border);
  }
  .agent-dock-head h2 {
    margin: 0;
    font-size: var(--text-md, 15px);
    font-weight: 600;
  }
  /* the settings scroll: above the assistant in at most half the dock, alone in all of it */
  .agent-dock > :global(.agent-dock-settings) {
    flex: 0 0 auto;
    max-block-size: 50%;
    overflow: auto;
  }
  .agent-dock > :global(.agent-dock-settings:last-child) {
    flex: 1 1 auto;
    min-block-size: 0;
    max-block-size: none;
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
