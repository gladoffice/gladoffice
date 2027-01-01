<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { SvelteSet } from 'svelte/reactivity';
  import { besideFocus, focusedItem, nearView } from '@gladoffice/ui/in-view';
  import type { PageInfo } from '@/engine/pdfium/document';
  import { documentAllows, documentStore } from '@/app/stores/documentStore';
  import { viewStore } from '@/app/stores/viewStore';
  import { uiStore } from '@/app/stores/uiStore';
  import { pageActions, targetPages } from '@/app/document/pageActions';
  import { t } from '@/web-svelte/reactive';
  import ActionMenu from '@/web-svelte/ActionMenu.svelte';
  import Icon from '@gladoffice/ui/svelte/Icon.svelte';
  import { Plus } from 'lucide';
  import { addFilesActions } from '@/app/add-files/actions';
  import { positionAtGap } from '@/app/add-files/model';
  import { menuEntries, PAGES_MENU } from '@/app/context-menus';
  import PageThumb from './PageThumb.svelte';

  const DRAG_MIME = 'application/x-gladoffice-pdf-pages';
  const document = documentStore;
  const view = viewStore;
  const pages = $derived(document.current.pages);
  /** pages in a block: a long document makes only the blocks near the view */
  const BLOCK = 50;
  const blocks = $derived(
    Array.from({ length: Math.ceil(pages.length / BLOCK) }, (_, b) => {
      const part = pages.slice(b * BLOCK, (b + 1) * BLOCK);
      return { pages: part, ratios: part.reduce((sum, p) => sum + p.height / p.width, 0) };
    }),
  );
  const near = new SvelteSet<number>();
  /** the block with the focus, and that of the page being dragged */
  let focused = $state(-1);
  let dragged = $state(-1);
  const beside = $derived(besideFocus(focused, blocks.length));
  const canAssemble = $derived(documentAllows('assemble'));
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
  {@attach focusedItem((item) => (focused = Number(item ?? -1)))}
  oncontextmenu={(event) => {
    event.preventDefault();
    menuPage = null;
    menu.openAtPointer(event);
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
        disabled={!canAssemble}
        onclick={() => insertAt(at)}
        class="insert"
      >
        <Icon icon={Plus} size={12} />
      </button>
    </div>
  {/snippet}
  {#snippet thumb(info: PageInfo, i: number)}
    {@render gap(i)}
    <!-- svelte-ignore a11y_no_static_element_interactions -->
    <div
      oncontextmenu={(event) => {
        event.preventDefault();
        event.stopPropagation();
        menuPage = i;
        menu.openAtPointer(event);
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
          if (!files && !(canAssemble && event.dataTransfer!.types.includes(DRAG_MIME))) return;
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
  {/snippet}
  {#each blocks as block, b (b)}
    <!-- svelte-ignore a11y_no_static_element_interactions -->
    <div
      class="block"
      data-list-item={b}
      ondragstart={() => (dragged = b)}
      ondragend={() => (dragged = -1)}
      {@attach (node) =>
        nearView((isNear) => (isNear ? near.add(b) : near.delete(b)), {
          root: node.parentElement,
          rootMargin: '600px 0px',
        })(node)}
    >
      {#if near.has(b) || beside.includes(b) || b === dragged || b === Math.floor(currentPage / BLOCK)}
        {#each block.pages as info, i (info.index)}
          {@render thumb(info, b * BLOCK + i)}
        {/each}
      {:else}
        <div class="far" style:--pages={block.pages.length} style:--ratios={block.ratios}></div>
      {/if}
    </div>
  {/each}
  {#if pages.length}{@render gap(pages.length)}{/if}
</div>
<ActionMenu
  bind:this={menu}
  entries={menuEntries(PAGES_MENU, t, {
    'pages-menu.rotateRight': () => void pageActions.rotate(menuTargets(), 1),
    'pages-menu.rotateLeft': () => void pageActions.rotate(menuTargets(), -1),
    'pages-menu.rotate180': () => void pageActions.rotate(menuTargets(), 2),
    'pages-menu.insertBefore': () => void pageActions.insertBlank(menuAnchor()),
    'pages-menu.insertAfter': () => void pageActions.insertBlank(menuAnchor() + 1),
    'pages-menu.insertFile': () => insertAt(menuAnchor() + 1),
    'pages-menu.duplicate': () => void pageActions.duplicate(menuTargets()),
    'pages-menu.extract': () =>
      uiStore.getState().openDialog('extractPages', { pages: menuTargets() }),
    'pages-menu.delete': () => void pageActions.delete(menuTargets()),
  })}
/>

<style>
  .pages {
    height: 100%;
    overflow-y: auto;
    padding: 0.5rem;
  }

  .block {
    container-type: inline-size;
  }

  /* As high as the gaps and thumbnails it stands for (PageThumb: canvas, padding, gap, label). */
  .far {
    font-size: 11px;
    height: calc(
      min(120px, 100cqi - 0.75rem) * var(--ratios) + (1rem + 0.75rem + 0.25rem + 1lh) * var(--pages)
    );
  }

  .insert-gap {
    position: relative;
    display: flex;
    height: 1rem;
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
  }

  .insert:focus-visible {
    opacity: 100%;
  }

  .insert:disabled {
    visibility: hidden;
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
