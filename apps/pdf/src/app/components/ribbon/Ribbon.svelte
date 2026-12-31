<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { tick, untrack } from 'svelte';
  import { Ellipsis, SquarePen } from 'lucide';
  import { isLang } from '@gladoffice/i18n';
  import { t, lang, watch } from '@/web-svelte/reactive';
  import { annotateSlot } from '@/app/annotate/slot.svelte';
  import { viewStore, type RibbonTab } from '@/app/stores/viewStore';
  import { documentStore } from '@/app/stores/documentStore';
  import { uiStore } from '@/app/stores/uiStore';
  import { canCreateNewPdf, fileActions } from '@/app/hooks/fileActions';
  import { editorStore, openEditTab } from '@/app/editor/editorSession';
  import { historyStore } from '@/app/stores/historyStore';
  import { redoEditorOp, undoEditorOp } from '@/app/document/runDocumentOp';
  import QuickAccess from '@gladoffice/ui/QuickAccess.svelte';
  import { createFocusKeeper } from '@gladoffice/ui/keep-focus';
  import { tabListKeydown } from '@gladoffice/ui/tab-keys';
  import { getCjkPreferences } from '@/app/preferences/cjk-region';
  import PdfFileMenu from '@/web-svelte/PdfFileMenu.svelte';
  import RibbonToggle from '@/web-svelte/RibbonToggle.svelte';
  import ActionMenu from '@/web-svelte/ActionMenu.svelte';
  import Icon from '@gladoffice/ui/svelte/Icon.svelte';
  import { CONTENT, TABS } from './ribbon-tabs';
  import { collapseGroups, fitTabs } from './ribbon-layout';
  import { provideCollapsedGroups } from './ribbon-collapse';

  /** A collapsed group at its widest: its 72 px menu button, padding and border. */
  const COLLAPSED_GROUP = 85;
  const MORE_BUTTON = 36;
  const view = viewStore;
  const documentState = documentStore;
  // quick access follows the one history and the unsaved state (docs/spec/shell.md, Quick access)
  const history = historyStore;
  const editorState = watch(editorStore);
  const hasDoc = $derived(documentState.current.doc !== null);
  // the attached text editor's own steps count too (its history lives beside the store's state)
  const editing = $derived.by(() => {
    void editorState.current;
    const attached = editorStore.document?.hostDocument === documentState.current.doc;
    return {
      canUndo: editorStore.history.canUndo,
      canRedo: editorStore.history.canRedo,
      dirty: attached && editorState.current.dirty,
    };
  });
  const canUndo = $derived(hasDoc && (history.current.past.length > 0 || editing.canUndo));
  const canRedo = $derived(hasDoc && (history.current.future.length > 0 || editing.canRedo));
  const unsaved = $derived(hasDoc && (documentState.current.dirty || editing.dirty));
  const { setTab, setRibbonCollapsed: setCollapsed } = viewStore.getState();
  const tab = $derived(view.current.tab);
  const collapsed = $derived(view.current.ribbonCollapsed);
  const tool = $derived(view.current.tool);
  const Content = $derived(CONTENT[tab] ?? CONTENT.home);
  const actions = fileActions();
  const preferences = getCjkPreferences();
  const preference = watch({ getState: preferences.getSnapshot, subscribe: preferences.subscribe });
  const language = $derived(lang());
  const openDialog = uiStore.getState().openDialog;
  const folded = provideCollapsedGroups();
  /** Annotate for AI starts here for an outside AI alone, else in the dock (docs/spec/ai.md) */
  const marking = $derived.by(() => {
    const parts = annotateSlot.parts;
    return parts?.offered() && !parts.state.app ? parts : null;
  });

  let root = $state<HTMLDivElement>();
  /** the tabs' ids: the panel is labelled by its tab (the command search's path) */
  const uid = $props.id();
  let strip = $state<HTMLDivElement>();
  let panel = $state<HTMLDivElement>();
  let moreMenu = $state<ActionMenu>();
  let moreOpen = $state(false);
  /** Tab widths measured with every tab shown, per language. */
  let tabWidths = $state.raw<number[] | null>(null);
  let stripWidth = $state(0);
  const fitted = $derived(
    tabWidths && stripWidth
      ? fitTabs(tabWidths, stripWidth, MORE_BUTTON, TABS.indexOf(tab))
      : { visible: TABS.map((_, i) => i), hidden: [] },
  );
  const visibleTabs = $derived(fitted.visible.map((i) => TABS[i]!));
  const hiddenTabs = $derived(fitted.hidden.map((i) => TABS[i]!));

  function choose(id: RibbonTab) {
    // the Edit tab is always there; opening it starts editing (it was Home › Edit)
    const startEditing =
      id === 'edit' && tool !== 'edit' && tool !== 'addText' && !!documentState.current.doc;
    if (id === tab && !startEditing) return setCollapsed(!collapsed);
    if (id === 'edit') openEditTab();
    else setTab(id);
  }

  // Re-measure the tabs when their labels change.
  $effect(() => {
    void language;
    tabWidths = null;
    void tick().then(() => {
      if (!strip) return;
      const buttons = [...strip.querySelectorAll<HTMLElement>('[role="tab"]')];
      if (buttons.length === TABS.length) tabWidths = buttons.map((b) => b.offsetWidth);
    });
  });

  // A command that opens another tab (Home › Edit) goes with its own tab: the keyboard focus
  // on it goes to the tab that opened, not to the page's body.
  $effect.pre(() => {
    void tab;
    const active = document.activeElement;
    if (!untrack(() => panel)?.contains(active) || !active?.matches(':focus-visible')) return;
    void tick().then(() => {
      if (document.activeElement === document.body)
        strip?.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]')?.focus();
    });
  });

  /** Group widths measured expanded, for the current tab and language. */
  let groupWidths: number[] | null = null;
  let groupLabels: string[] = [];
  const focus = createFocusKeeper(() => [...(panel?.children ?? [])]);
  function layoutGroups() {
    if (!panel || !groupWidths) return;
    focus.hold();
    const flags = collapseGroups(groupWidths, COLLAPSED_GROUP, panel.clientWidth - 8);
    const next = new Set(groupLabels.filter((_, i) => flags[i]));
    for (const label of [...folded]) if (!next.has(label)) folded.delete(label);
    for (const label of next) folded.add(label);
    void tick().then(focus.release);
  }
  async function measureGroups() {
    focus.hold();
    folded.clear();
    groupWidths = null;
    await tick();
    if (!panel) return;
    const groups = [...panel.querySelectorAll<HTMLElement>(':scope > [data-ribbon-group]')];
    groupLabels = groups.map((g) => g.dataset.ribbonGroup ?? '');
    groupWidths = groups.map((g) => g.offsetWidth);
    layoutGroups();
  }
  // Measure again when the tab, its labels or the document's commands change.
  $effect(() => {
    void tab;
    void language;
    void collapsed;
    void documentState.current.doc;
    untrack(() => void measureGroups());
  });
  $effect(() => {
    if (typeof ResizeObserver === 'undefined') return;
    if (strip) stripWidth = strip.clientWidth;
    const observer = new ResizeObserver(() => {
      if (strip) stripWidth = strip.clientWidth;
      layoutGroups();
    });
    if (strip) observer.observe(strip);
    if (panel) observer.observe(panel);
    return () => observer.disconnect();
  });

  // Browsers leave a partly visible focused control in place. Only keyboard focus
  // scrolls it into view: moving it under a pressed mouse button loses the click.
  // Top-layer controls do not belong to the scrolling command band.
  function revealFocused(event: FocusEvent & { currentTarget: HTMLElement }) {
    const target = event.target as HTMLElement;
    if (
      event.currentTarget.contains(target) &&
      !target.closest('[popover]') &&
      target.matches(':focus-visible')
    )
      target.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }
</script>

<!-- one background for the File row and the panel, as in Docs (docs/spec/shell.md, Ribbon tabs) -->
<div class="ribbon" onfocusin={revealFocused} bind:this={root}>
  <!-- the File row (docs/spec/shell.md) -->
  <div class="gladoffice-file-row">
    <div class="file-menu-slot">
      <PdfFileMenu
        lang={isLang(language) ? language : 'en'}
        hasDoc={documentState.current.doc !== null}
        canNew={!documentState.current.loading && canCreateNewPdf()}
        onNew={() => void actions.newBlank()}
        onOpen={actions.open}
        onSave={actions.save}
        onSaveAs={actions.saveAs}
        onPrint={() => openDialog('print')}
        onProperties={() => openDialog('properties')}
        preference={preference.current}
        onPreference={preferences.set}
      />
    </div>
    <QuickAccess
      lang={language}
      screenTips
      canSave={unsaved}
      {canUndo}
      {canRedo}
      onSave={actions.save}
      onUndo={() => void undoEditorOp()}
      onRedo={() => void redoEditorOp()}
      search={() => import('./command-search').then((m) => m.source({ root: () => root }))}
    />
    <!-- arrows move between the tabs, Tab enters and leaves the list once
         (docs/spec/accessibility.md, Composite widgets) -->
    <div
      bind:this={strip}
      class="tablist"
      role="tablist"
      aria-label={t(`ribbon.tabs.${tab}`)}
      tabindex="-1"
      onkeydown={(event) =>
        tabListKeydown(
          event,
          [...strip!.querySelectorAll<HTMLElement>('[role="tab"]')],
          getComputedStyle(strip!).direction === 'rtl',
        )}
    >
      {#each tabWidths ? visibleTabs : TABS as id (id)}
        {@const shrinks = !!tabWidths && tab === id}
        {@const label = t(`ribbon.tabs.${id}`)}
        <!-- the current tab gives way so "…" is never cut off (editors.md, PDF ribbon) -->
        <button
          role="tab"
          type="button"
          aria-selected={tab === id}
          tabindex={tab === id ? 0 : -1}
          id={`${uid}-tab-${id}`}
          data-testid={`tab-${id}`}
          data-command={`ribbon.tab-switch.${id}`}
          onclick={() => choose(id)}
          style:flex-shrink={shrinks ? 1 : undefined}
          style:min-width={shrinks ? 0 : undefined}
          class={['gladoffice-ribbon-tab', { active: tab === id && !collapsed }]}
          >{#if shrinks}<span class="tab-label" title={label}>{label}</span
            >{:else}{label}{/if}</button
        >
      {/each}
      {#if tabWidths && hiddenTabs.length}
        <button
          type="button"
          aria-label={t('ribbon.more')}
          data-tip={t('ribbon.more')}
          aria-haspopup="menu"
          aria-expanded={moreOpen}
          data-testid="tab-more"
          onclick={(event) => {
            if (moreOpen) moreMenu?.close();
            else moreMenu?.open(event.currentTarget);
          }}
          class="tab-more"
        >
          <Icon icon={Ellipsis} size={16} />
        </button>
        <ActionMenu
          bind:this={moreMenu}
          onOpenChange={(open) => (moreOpen = open)}
          entries={hiddenTabs.map((id) => ({
            label: t(`ribbon.tabs.${id}`),
            testId: `tab-more-${id}`,
            command: `ribbon.tab-switch.${id}`,
            onSelect: () => choose(id),
          }))}
        />
      {/if}
    </div>
    <div class="end-slot">
      {#if marking}
        <button
          type="button"
          class={['annotate', { active: marking.state.active }]}
          aria-label={marking.t('Annotate for AI')}
          title={marking.t('Mark up this page for the AI')}
          aria-pressed={marking.state.active}
          data-annotate-open
          data-command="ribbon.annotate"
          onclick={() => marking.toggle()}
        >
          <Icon icon={SquarePen} size={16} />
        </button>
      {/if}
      <RibbonToggle {collapsed} onToggle={() => setCollapsed(!collapsed)} />
    </div>
  </div>
  <div
    id="pdf-ribbon-panel"
    bind:this={panel}
    hidden={collapsed}
    style:display={collapsed ? 'none' : undefined}
    class="ribbon-panel"
    role="tabpanel"
    aria-labelledby={`${uid}-tab-${tab}`}
    data-testid="ribbon-panel"
  >
    <Content />
  </div>
</div>

<style>
  .ribbon {
    display: flex;
    flex-shrink: 0;
    flex-direction: column;
    border-bottom-style: solid;
    border-bottom-width: 1px;
    border-color: var(--border-strong);
    background-color: var(--chrome-bg);
    color: var(--text-primary);
  }

  .gladoffice-file-row {
    min-width: 0;
    gap: 0.125rem;
    border-bottom-color: transparent;
  }

  .file-menu-slot {
    flex-shrink: 0;
  }

  .tablist {
    display: flex;
    min-width: 0;
    flex: 1;
    align-items: center;
    overflow: hidden;
  }

  .tab-label {
    display: block;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .tab-more {
    display: flex;
    height: 1.75rem;
    width: 2rem;
    flex-shrink: 0;
    cursor: pointer;
    align-items: center;
    justify-content: center;
    border-top-left-radius: 0.25rem;
    border-top-right-radius: 0.25rem;
  }

  @media (hover: hover) {
    .tab-more:hover {
      color: var(--accent);
    }
  }

  .end-slot {
    display: flex;
    flex-shrink: 0;
  }

  .annotate {
    display: flex;
    height: 1.75rem;
    width: 2rem;
    cursor: pointer;
    align-items: center;
    justify-content: center;
    border-radius: 0.25rem;
  }

  .annotate.active {
    background-color: var(--accent-soft);
    color: var(--accent);
  }

  @media (hover: hover) {
    .annotate:hover {
      color: var(--accent);
    }
  }

  .ribbon-panel {
    display: flex;
    height: 92px;
    scrollbar-width: thin;
    align-items: stretch;
    overflow-x: auto;
    overflow-y: hidden;
    padding-inline: 0.25rem;
  }
</style>
