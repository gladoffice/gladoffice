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

<div class="panel-rail">
  <div class="rail">
    {#each shownTabs() as tab (tab.id)}
      {@const active = editor.activePanel === tab.id}
      <button
        type="button"
        title={t(tab.label)}
        aria-pressed={active}
        onclick={() => (editor.activePanel = active ? null : tab.id)}
        class="tab"
        class:active
      >
        <span class="tab-icon">
          <Icon icon={tab.icon} size={16} />
          {#if tab.id === 'comments' && editor.page?.comments?.length}
            <!-- the slide's comment count -->
            <span data-comment-count class="comment-count">{editor.page.comments.length}</span>
          {/if}
        </span>
        <!-- a long word (Kommentare, Animationen) breaks rather than running out of the rail -->
        <span class="tab-label">{t(tab.label)}</span>
      </button>
    {/each}
  </div>

  {#if editor.activePanel}
    <div data-side-panel style:width={`${ui.panelShown}px`} class="side-panel">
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

<style>
  .panel-rail {
    display: flex;
    height: 100%;
    min-height: 0;
    flex-shrink: 0;
  }

  .rail {
    display: flex;
    width: 68px;
    flex-direction: column;
    align-items: center;
    gap: 0.25rem;
    border-right-style: solid;
    border-right-width: 1px;
    border-color: var(--color-ink-100);
    background-color: var(--color-surface);
    padding-block: 0.5rem;
  }

  .tab {
    display: flex;
    width: 3.5rem;
    flex-direction: column;
    align-items: center;
    gap: 0.25rem;
    border-radius: 0.75rem;
    padding-block: 0.5rem;
    text-align: center;
    font-size: 10px;
    line-height: 1.25;
    font-weight: 600;
    transition-property:
      color, background-color, border-color, outline-color, text-decoration-color, fill, stroke;
    transition-timing-function: cubic-bezier(0.4, 0, 0.2, 1);
    transition-duration: 150ms;
    color: var(--color-ink-500);
  }

  .tab.active {
    background-color: var(--color-brand-50);
    color: var(--color-brand-600);
  }

  @media (hover: hover) {
    .tab:not(.active):hover {
      background-color: var(--color-ink-50);
    }
  }

  .tab-icon {
    position: relative;
  }

  .comment-count {
    position: absolute;
    top: -0.375rem;
    right: -0.625rem;
    border-radius: calc(infinity * 1px);
    background-color: var(--color-brand-600);
    padding-inline: 0.25rem;
    font-size: 9px;
    line-height: 1.25;
    color: var(--color-on-brand);
  }

  .tab-label {
    max-width: 100%;
    overflow-wrap: anywhere;
    -webkit-hyphens: auto;
    hyphens: auto;
  }

  .side-panel {
    display: flex;
    min-height: 0;
    flex-direction: column;
    border-inline-end-style: solid;
    border-inline-end-width: 1px;
    border-color: var(--color-ink-100);
    background-color: var(--color-surface);
  }
</style>
