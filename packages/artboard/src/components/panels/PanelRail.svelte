<!-- SPDX-License-Identifier: Apache-2.0 — From the design editor (same author as GladOffice); see NOTICE. -->
<script lang="ts">
  import { editor } from '../../store/editorStore.svelte'
  import { t } from '../../i18n'
  import Icon from '../ui/Icon.svelte'
  import { ui } from '../uiState.svelte'
  import PanelContent from './PanelContent.svelte'
  import { SIDE_PANEL } from './paneSize'
  import Splitter from './Splitter.svelte'
  import { shownTabs } from './tabs'

  /** Left edge: icon rail + the active panel drawer next to it, resizable on its inner edge. */
  let { kind }: { kind: string } = $props()
</script>

<div class="flex h-full min-h-0 shrink-0">
  <div class="flex w-[68px] flex-col items-center gap-1 border-r border-ink-100 bg-surface py-2">
    {#each shownTabs() as tab (tab.id)}
      {@const active = editor.activePanel === tab.id}
      <button
        type="button"
        title={t(tab.label)}
        aria-pressed={active}
        onclick={() => (editor.activePanel = active ? null : tab.id)}
        class="flex w-14 flex-col items-center gap-1 rounded-xl py-2 text-center text-[10px] leading-tight font-semibold transition-colors {active
          ? 'bg-brand-50 text-brand-600'
          : 'text-ink-500 hover:bg-ink-50'}"
      >
        <span class="relative">
          <Icon icon={tab.icon} size={16} />
          {#if tab.id === 'comments' && editor.page?.comments?.length}
            <!-- the slide's comment count -->
            <span
              data-comment-count
              class="absolute -right-2.5 -top-1.5 rounded-full bg-brand-600 px-1 text-[9px] leading-tight text-on-brand"
              >{editor.page.comments.length}</span
            >
          {/if}
        </span>
        <!-- a long word (Kommentare, Animationen) breaks rather than running out of the rail -->
        <span class="max-w-full wrap-anywhere hyphens-auto">{t(tab.label)}</span>
      </button>
    {/each}
  </div>

  {#if editor.activePanel}
    <div
      data-side-panel
      style:width={`${ui.panelShown}px`}
      class="flex min-h-0 flex-col border-e border-ink-100 bg-surface"
    >
      <PanelContent id={editor.activePanel} />
    </div>
    <Splitter
      pane={SIDE_PANEL}
      {kind}
      label={t('Resize side panel')}
      bind:value={ui.panelWidth}
      max={ui.panelRoom}
      data-panel-resize
    />
  {/if}
</div>
