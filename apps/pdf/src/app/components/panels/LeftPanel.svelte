<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { Bookmark, FileStack, MessageSquare, Paperclip, ShieldCheck } from 'lucide';
  import { viewStore, type LeftPanel as LeftPanelId } from '@/app/stores/viewStore';
  import { lang, t, watch } from '@/web-svelte/reactive';
  import Icon from '@gladoffice/ui/svelte/Icon.svelte';
  import SidebarResize from '@/web-svelte/SidebarResize.svelte';
  import PagesPanel from './PagesPanel.svelte';
  import BookmarksPanel from './BookmarksPanel.svelte';
  import AttachmentsPanel from './AttachmentsPanel.svelte';
  import CommentsPanel from './CommentsPanel.svelte';
  import SignaturesPanel from './SignaturesPanel.svelte';

  const PANELS = [
    { id: 'pages', icon: FileStack, key: 'panels.pages' },
    { id: 'bookmarks', icon: Bookmark, key: 'panels.bookmarks' },
    { id: 'attachments', icon: Paperclip, key: 'panels.attachments' },
    { id: 'signatures', icon: ShieldCheck, key: 'panels.signatures' },
    { id: 'comments', icon: MessageSquare, key: 'panels.comments' },
  ] satisfies { id: LeftPanelId; icon: typeof FileStack; key: string }[];
  const view = watch(viewStore);
  const panel = $derived(view.current.leftPanel);
</script>

<div class="left-panel">
  <div class="tabs">
    {#each PANELS as { id, icon, key } (id)}
      <button
        type="button"
        aria-label={t(key)}
        aria-pressed={panel === id}
        data-testid={`panel-${id}`}
        data-tip={t(key)}
        data-tip-place="right"
        onclick={() => viewStore.getState().toggleLeftPanel(id)}
        class={['side-tab', panel === id && 'active']}><Icon {icon} size={17} /></button
      >
    {/each}
  </div>
  {#if panel}
    <div
      class="content"
      style:width={`${view.current.sidebarWidth}px`}
      data-testid="pdf-sidebar-content"
    >
      <div class="title">
        {t(PANELS.find((p) => p.id === panel)?.key ?? 'panels.pages')}
      </div>
      <div class="body">
        {#if panel === 'pages'}<PagesPanel />
        {:else if panel === 'bookmarks'}<BookmarksPanel />
        {:else if panel === 'attachments'}<AttachmentsPanel />
        {:else if panel === 'comments'}<CommentsPanel />
        {:else if panel === 'signatures'}<SignaturesPanel />
        {:else}<div class="empty">{t('panels.empty')}</div>{/if}
      </div>
    </div>
    <SidebarResize
      lang={lang()}
      width={view.current.sidebarWidth}
      onResize={viewStore.getState().setSidebarWidth}
    />
  {/if}
</div>

<style>
  .left-panel {
    display: flex;
    height: 100%;
    flex-shrink: 0;
    border-right-style: solid;
    border-right-width: 1px;
    border-color: var(--border-strong);
    background-color: var(--bg-hover-subtle);
  }

  .tabs {
    display: flex;
    width: 2.25rem;
    flex-direction: column;
    align-items: center;
    gap: 0.25rem;
    border-right-style: solid;
    border-right-width: 1px;
    border-color: var(--border);
    padding-block: 0.25rem;
  }

  .side-tab {
    display: flex;
    height: 2rem;
    width: 2rem;
    align-items: center;
    justify-content: center;
    border-radius: 0.25rem;
    color: var(--text-secondary);
    outline-style: none;
  }

  .side-tab:focus-visible {
    box-shadow: 0 0 0 2px var(--accent);
  }

  @media (hover: hover) {
    .side-tab:not(.active):hover {
      background-color: var(--border);
    }
  }

  .active {
    background-color: var(--surface);
    color: var(--accent-dark);
    box-shadow:
      0 1px 3px 0 var(--pdf-black-10),
      0 1px 2px -1px var(--pdf-black-10);
  }

  .active:focus-visible {
    box-shadow:
      0 0 0 2px var(--accent),
      0 1px 3px 0 var(--pdf-black-10),
      0 1px 2px -1px var(--pdf-black-10);
  }

  .content {
    display: flex;
    min-width: 0;
    flex-direction: column;
  }

  .title {
    border-bottom-style: solid;
    border-bottom-width: 1px;
    border-color: var(--border);
    padding-inline: 0.75rem;
    padding-block: 0.375rem;
    font-size: 12px;
    font-weight: 500;
    color: var(--text);
  }

  .body {
    min-height: 0;
    flex: 1;
  }

  .empty {
    padding: 0.75rem;
    font-size: 12px;
    color: var(--text-muted);
  }
</style>
