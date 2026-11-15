<!-- SPDX-License-Identifier: Apache-2.0 — From the design editor (same author as GladOffice); see NOTICE. -->
<script lang="ts">
  import { editor } from '../../store/editorStore.svelte'
  import { t } from '../../i18n'
  import Icon from '../ui/Icon.svelte'
  import { shownTabs } from './tabs'

  /** Phones: panel switcher along the bottom edge; it scrolls when the tabs do not fit. */
</script>

<nav data-panel-tabs class="artboard-scroll panel-tabs">
  {#each shownTabs() as tab (tab.id)}
    {@const active = editor.activePanel === tab.id}
    <button
      type="button"
      aria-pressed={active}
      onclick={() => (editor.activePanel = active ? null : tab.id)}
      class="tab"
      class:active
    >
      <span class="tab-icon">
        <Icon icon={tab.icon} size={18} />
        {#if tab.id === 'comments' && editor.page?.comments?.length}
          <span data-comment-count class="comment-count">{editor.page.comments.length}</span>
        {/if}
      </span>
      {t(tab.label)}
    </button>
  {/each}
</nav>

<style>
  .panel-tabs {
    display: flex;
    flex-shrink: 0;
    align-items: stretch;
    justify-content: space-around;
    overflow-x: auto;
    border-top-style: solid;
    border-top-width: 1px;
    border-color: var(--color-ink-100);
    background-color: var(--color-surface);
    padding-bottom: env(safe-area-inset-bottom);
  }

  .tab {
    display: flex;
    min-width: 4rem;
    flex: auto;
    flex-shrink: 0;
    flex-direction: column;
    align-items: center;
    gap: 0.125rem;
    padding-inline: 0.25rem;
    padding-block: 0.5rem;
    font-size: 10px;
    font-weight: 600;
    white-space: nowrap;
    color: var(--color-ink-500);
  }

  .tab.active {
    color: var(--color-brand-600);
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
</style>
