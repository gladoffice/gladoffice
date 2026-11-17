<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { documentStore } from '@/app/stores/documentStore';
  import { viewStore } from '@/app/stores/viewStore';
  import { uiStore } from '@/app/stores/uiStore';
  import { pageActions, targetPages } from '@/app/document/pageActions';
  import { t, watch } from '@/web-svelte/reactive';
  import ActionMenu from '@/web-svelte/ActionMenu.svelte';
  import Icon from '@gladoffice/ui/svelte/Icon.svelte';
  import { Plus } from 'lucide';
  import { addFilesActions } from '@/app/add-files/actions';
  import { positionAtGap } from '@/app/add-files/model';
  import PageThumb from './PageThumb.svelte';

  const DRAG_MIME = 'application/x-gladoffice-pdf-pages';
  const document = watch(documentStore);
  const view = watch(viewStore);
  const pages = $derived(document.current.pages);
  const selectedPages = $derived(view.current.selectedPages);
  const currentPage = $derived(view.current.currentPage);
  let list: HTMLDivElement;
  let menu: ActionMenu;
  let dropAt = $state<number | null>(null);
  let menuPage = $state<number | null>(null);
  const draggedPages = (index: number) => (selectedPages.includes(index) ? selectedPages : [index]);
  // Empty panel space acts like the ribbon: the selection, else the current page.
  const menuTargets = () => (menuPage === null ? targetPages() : draggedPages(menuPage));
  const menuAnchor = () => menuPage ?? viewStore.getState().currentPage;
  const isFiles = (event: DragEvent) => event.dataTransfer?.types.includes('Files') ?? false;
  /** Insert mode of the Add files dialog at a gap between thumbnails (zero-based). */
  const insertAt = (gap: number) =>
    uiStore
      .getState()
      .openDialog('addFiles', { mode: 'insert', position: positionAtGap(gap, pages.length) });
  /** Files dropped between thumbnails go in there at once. */
  const dropFiles = async (event: DragEvent, gap: number) => {
    const files = await Promise.all(
      [...(event.dataTransfer?.files ?? [])].map(async (file) => ({
        name: file.name,
        bytes: new Uint8Array(await file.arrayBuffer()),
      })),
    );
    if (files.length) await addFilesActions.insertDropped(files, positionAtGap(gap, pages.length));
  };

  $effect(() => {
    list
      .querySelector<HTMLElement>(`[data-testid="thumb-${currentPage}"]`)
      ?.scrollIntoView?.({ block: 'nearest' });
  });
</script>

<!-- svelte-ignore a11y_no_static_element_interactions -->
<div
  bind:this={list}
  class="pages"
  data-testid="pages-panel"
  data-file-drop
  oncontextmenu={(event) => {
    event.preventDefault();
    menuPage = null;
    menu.open({ x: event.clientX, y: event.clientY });
  }}
  ondragleave={(event) => {
    if (!list.contains(event.relatedTarget as Node)) dropAt = null;
  }}
>
  {#snippet gap(at: number)}
    <div class="insert-gap">
      <button
        type="button"
        aria-label={t('addFiles.insertHere')}
        data-command="pages-panel.insertHere"
        data-tip={t('addFiles.insertHere')}
        data-testid={`insert-gap-${at}`}
        onclick={() => insertAt(at)}
        class="insert"
      >
        <Icon icon={Plus} size={12} />
      </button>
    </div>
  {/snippet}
  {#each pages as info, i (info.index)}
    {@render gap(i)}
    <!-- svelte-ignore a11y_no_static_element_interactions -->
    <div
      oncontextmenu={(event) => {
        event.preventDefault();
        event.stopPropagation();
        menuPage = i;
        menu.open({ x: event.clientX, y: event.clientY });
      }}
    >
      <PageThumb
        {info}
        revision={document.current.pageRevisions[i] ?? 0}
        current={i === currentPage}
        selected={selectedPages.includes(i)}
        dropBefore={dropAt === i}
        dropAfter={dropAt === pages.length && i === pages.length - 1}
        onclick={(event) => {
          viewStore
            .getState()
            .selectPage(
              i,
              event.ctrlKey || event.metaKey ? 'toggle' : event.shiftKey ? 'range' : 'single',
            );
          if (!event.ctrlKey && !event.metaKey && !event.shiftKey) viewStore.getState().goToPage(i);
        }}
        ondragstart={(event) => {
          event.dataTransfer!.setData(DRAG_MIME, JSON.stringify(draggedPages(i)));
          event.dataTransfer!.effectAllowed = 'move';
        }}
        ondragover={(event) => {
          const files = isFiles(event);
          if (!files && !event.dataTransfer!.types.includes(DRAG_MIME)) return;
          event.preventDefault();
          event.dataTransfer!.dropEffect = files ? 'copy' : 'move';
          const rect = event.currentTarget.getBoundingClientRect();
          dropAt = event.clientY > rect.top + rect.height / 2 ? i + 1 : i;
        }}
        ondrop={(event) => {
          const rect = event.currentTarget.getBoundingClientRect();
          const target = event.clientY > rect.top + rect.height / 2 ? i + 1 : i;
          dropAt = null;
          if (isFiles(event)) {
            event.preventDefault();
            void dropFiles(event, target);
            return;
          }
          const data = event.dataTransfer!.getData(DRAG_MIME);
          if (!data) return;
          event.preventDefault();
          void pageActions.moveTo(JSON.parse(data) as number[], target);
        }}
      />
    </div>
  {/each}
  {#if pages.length}{@render gap(pages.length)}{/if}
</div>
<ActionMenu
  bind:this={menu}
  entries={[
    {
      label: t('layout.menu.rotateRight'),
      command: 'pages-menu.rotateRight',
      onSelect: () => void pageActions.rotate(menuTargets(), 1),
    },
    {
      label: t('layout.menu.rotateLeft'),
      command: 'pages-menu.rotateLeft',
      onSelect: () => void pageActions.rotate(menuTargets(), -1),
    },
    {
      label: t('layout.menu.rotate180'),
      command: 'pages-menu.rotate180',
      onSelect: () => void pageActions.rotate(menuTargets(), 2),
    },
    'separator',
    {
      label: t('layout.menu.insertBefore'),
      command: 'pages-menu.insertBefore',
      onSelect: () => void pageActions.insertBlank(menuAnchor()),
    },
    {
      label: t('layout.menu.insertAfter'),
      command: 'pages-menu.insertAfter',
      onSelect: () => void pageActions.insertBlank(menuAnchor() + 1),
    },
    {
      label: t('layout.menu.insertFile'),
      command: 'pages-menu.insertFile',
      onSelect: () => insertAt(menuAnchor() + 1),
    },
    {
      label: t('layout.menu.duplicate'),
      command: 'pages-menu.duplicate',
      onSelect: () => void pageActions.duplicate(menuTargets()),
    },
    'separator',
    {
      label: t('layout.menu.extract'),
      command: 'pages-menu.extract',
      onSelect: () => uiStore.getState().openDialog('extractPages', { pages: menuTargets() }),
    },
    {
      label: t('layout.menu.delete'),
      command: 'pages-menu.delete',
      disabled: pages.length <= 1,
      onSelect: () => void pageActions.delete(menuTargets()),
    },
  ]}
/>

<style>
  .pages {
    display: flex;
    height: 100%;
    flex-direction: column;
    overflow-y: auto;
    padding: 0.5rem;
  }

  .insert-gap {
    position: relative;
    display: flex;
    height: 1rem;
    flex-shrink: 0;
    align-items: center;
    justify-content: center;
  }

  .insert {
    display: flex;
    height: 1rem;
    width: 1rem;
    cursor: pointer;
    align-items: center;
    justify-content: center;
    border-radius: calc(infinity * 1px);
    background-color: var(--accent);
    color: var(--pdf-on-accent);
    opacity: 0%;
    transition-property: opacity;
    transition-timing-function: cubic-bezier(0.4, 0, 0.2, 1);
    transition-duration: 150ms;
    outline-style: none;
  }

  .insert:focus-visible {
    opacity: 100%;
    box-shadow: 0 0 0 2px var(--accent);
  }

  @media (hover: none) {
    .insert {
      opacity: 60%;
    }
  }

  @media (hover: hover) {
    .insert-gap:hover .insert {
      opacity: 100%;
    }
  }
</style>
