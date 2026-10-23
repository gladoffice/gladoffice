<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { Bookmark, FileStack, MessageSquare, Paperclip, ShieldCheck } from 'lucide';
  import { useViewStore, type LeftPanel as LeftPanelId } from '@/app/stores/viewStore';
  import { lang, t, watch } from '@/web-svelte/reactive';
  import Icon from '@/web-svelte/Icon.svelte';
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
  const view = watch(useViewStore);
  const panel = $derived(view.current.leftPanel);
</script>

<div class="flex h-full shrink-0 border-r border-slate-300 bg-slate-100">
  <div class="flex w-9 flex-col items-center gap-1 border-r border-slate-200 py-1">
    {#each PANELS as { id, icon, key } (id)}
      <button
        type="button"
        aria-label={t(key)}
        aria-pressed={panel === id}
        data-testid={`panel-${id}`}
        data-tip={t(key)}
        data-tip-place="right"
        onclick={() => useViewStore.getState().toggleLeftPanel(id)}
        class={[
          'flex h-8 w-8 items-center justify-center rounded outline-none focus-visible:ring-2 focus-visible:ring-blue-500',
          panel === id ? 'bg-white text-blue-700 shadow-sm' : 'text-slate-600 hover:bg-slate-200',
        ]}><Icon {icon} size={17} /></button
      >
    {/each}
  </div>
  {#if panel}
    <div
      class="flex min-w-0 flex-col"
      style:width={`${view.current.sidebarWidth}px`}
      data-testid="pdf-sidebar-content"
    >
      <div class="border-b border-slate-200 px-3 py-1.5 text-[12px] font-medium text-slate-700">
        {t(PANELS.find((p) => p.id === panel)?.key ?? 'panels.pages')}
      </div>
      <div class="min-h-0 flex-1">
        {#if panel === 'pages'}<PagesPanel />
        {:else if panel === 'bookmarks'}<BookmarksPanel />
        {:else if panel === 'attachments'}<AttachmentsPanel />
        {:else if panel === 'comments'}<CommentsPanel />
        {:else if panel === 'signatures'}<SignaturesPanel />
        {:else}<div class="p-3 text-[12px] text-slate-500">{t('panels.empty')}</div>{/if}
      </div>
    </div>
    <SidebarResize
      lang={lang()}
      width={view.current.sidebarWidth}
      onResize={useViewStore.getState().setSidebarWidth}
    />
  {/if}
</div>
