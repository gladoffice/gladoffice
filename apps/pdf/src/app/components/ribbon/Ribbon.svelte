<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { isLang } from '@gladoffice/i18n';
  import { t, lang, watch } from '@/web-svelte/reactive';
  import { useViewStore, type RibbonTab } from '@/app/stores/viewStore';
  import { useDocumentStore } from '@/app/stores/documentStore';
  import { useUiStore } from '@/app/stores/uiStore';
  import { canCreateNewPdf, useFileActions } from '@/app/hooks/useFileActions';
  import { getCjkPreferences } from '@/app/preferences/cjk-region';
  import PdfFileMenu from '@/web-svelte/PdfFileMenu.svelte';
  import RibbonToggle from '@/web-svelte/RibbonToggle.svelte';
  import PdfRibbonAiHost from '../ai/PdfRibbonAiHost.svelte';
  import HomeTab from './tabs/HomeTab.svelte';
  import ConvertTab from './tabs/ConvertTab.svelte';
  import ReviewTab from './tabs/ReviewTab.svelte';
  import FormsTab from './tabs/FormsTab.svelte';
  import ProtectTab from './tabs/ProtectTab.svelte';
  import LayoutTab from './tabs/LayoutTab.svelte';
  import EditTab from './tabs/EditTab.svelte';

  const TABS: RibbonTab[] = ['home', 'convert', 'review', 'forms', 'protect', 'layout'];
  const CONTEXTUAL: RibbonTab[] = ['edit'];
  const CONTENT = {
    home: HomeTab,
    convert: ConvertTab,
    review: ReviewTab,
    forms: FormsTab,
    protect: ProtectTab,
    layout: LayoutTab,
    edit: EditTab,
  };
  const view = watch(useViewStore);
  const documentState = watch(useDocumentStore);
  const { setTab, setRibbonCollapsed: setCollapsed } = useViewStore.getState();
  const tab = $derived(view.current.tab);
  const collapsed = $derived(view.current.ribbonCollapsed);
  const tool = $derived(view.current.tool);
  const visibleTabs = $derived(
    tool === 'edit' || tool === 'addText' ? [...TABS, ...CONTEXTUAL] : TABS,
  );
  const Content = $derived(CONTENT[tab] ?? HomeTab);
  const actions = useFileActions();
  const preferences = getCjkPreferences();
  const preference = watch({ getState: preferences.getSnapshot, subscribe: preferences.subscribe });
  const language = $derived(lang());
  const openDialog = useUiStore.getState().openDialog;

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

<div class="flex shrink-0 flex-col border-b border-slate-300" onfocusin={revealFocused}>
  <div class="flex h-8 min-w-0 items-end gap-0.5 bg-slate-100 px-1">
    <div class="h-full shrink-0">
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
    <div
      class="flex h-full min-w-0 flex-1 items-end gap-0.5 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
      role="tablist"
    >
      {#each visibleTabs as id (id)}
        <button
          role="tab"
          type="button"
          aria-selected={tab === id}
          data-testid={`tab-${id}`}
          onclick={() => (id === tab ? setCollapsed(!collapsed) : setTab(id))}
          class={[
            'h-7 shrink-0 whitespace-nowrap rounded-t px-3 text-[13px] outline-none focus-visible:ring-2 focus-visible:ring-blue-500',
            tab === id
              ? 'border border-b-0 border-slate-300 bg-slate-50 font-medium text-slate-900'
              : 'text-slate-700 hover:bg-slate-200',
            CONTEXTUAL.includes(id) && (tab === id ? 'text-blue-700' : 'bg-blue-50 text-blue-700'),
          ]}>{t(`ribbon.tabs.${id}`)}</button
        >
      {/each}
    </div>
    <div class="shrink-0"><PdfRibbonAiHost /></div>
    <div class="shrink-0">
      <RibbonToggle lang={language} {collapsed} onToggle={() => setCollapsed(!collapsed)} />
    </div>
  </div>
  <div
    id="pdf-ribbon-panel"
    hidden={collapsed}
    style:display={collapsed ? 'none' : undefined}
    class="flex h-[92px] items-stretch overflow-x-auto bg-slate-50 px-1"
    role="tabpanel"
  >
    <Content />
  </div>
</div>
