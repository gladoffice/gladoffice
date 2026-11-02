<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { documentStore } from '@/app/stores/documentStore';
  import { viewStore } from '@/app/stores/viewStore';
  import { uiStore } from '@/app/stores/uiStore';
  import { pageActions } from '@/app/document/pageActions';
  import { t, watch } from '@/web-svelte/reactive';
  import ActionMenu from '@/web-svelte/ActionMenu.svelte';
  import Icon from '@/web-svelte/Icon.svelte';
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
  const menuTargets = () => (menuPage === null ? [] : draggedPages(menuPage));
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
  class="flex h-full flex-col overflow-y-auto p-2"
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
    <div class="group/gap relative flex h-4 shrink-0 items-center justify-center">
      <button
        type="button"
        aria-label={t('addFiles.insertHere')}
        data-tip={t('addFiles.insertHere')}
        data-testid={`insert-gap-${at}`}
        onclick={() => insertAt(at)}
        class="flex h-4 w-4 cursor-pointer items-center justify-center rounded-full bg-blue-600 text-(--pdf-on-accent) opacity-0 outline-none transition-opacity group-hover/gap:opacity-100 [@media(hover:none)]:opacity-60 focus-visible:opacity-100 focus-visible:ring-2 focus-visible:ring-blue-500"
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
          if (!event.ctrlKey && !event.metaKey && !event.shiftKey)
            viewStore.getState().goToPage(i);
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
      onSelect: () => void pageActions.rotate(menuTargets(), 1),
    },
    {
      label: t('layout.menu.rotateLeft'),
      onSelect: () => void pageActions.rotate(menuTargets(), -1),
    },
    {
      label: t('layout.menu.rotate180'),
      onSelect: () => void pageActions.rotate(menuTargets(), 2),
    },
    'separator',
    {
      label: t('layout.menu.insertBefore'),
      onSelect: () => void pageActions.insertBlank(menuPage ?? 0),
    },
    {
      label: t('layout.menu.insertAfter'),
      onSelect: () => void pageActions.insertBlank((menuPage ?? 0) + 1),
    },
    {
      label: t('layout.menu.insertFile'),
      onSelect: () => insertAt((menuPage ?? viewStore.getState().currentPage) + 1),
    },
    {
      label: t('layout.menu.duplicate'),
      onSelect: () => void pageActions.duplicate(menuTargets()),
    },
    'separator',
    {
      label: t('layout.menu.extract'),
      onSelect: () => uiStore.getState().openDialog('extractPages', { pages: menuTargets() }),
    },
    {
      label: t('layout.menu.delete'),
      disabled: pages.length <= 1,
      onSelect: () => void pageActions.delete(menuTargets()),
    },
  ]}
/>
