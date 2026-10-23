<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { useDocumentStore } from '@/app/stores/documentStore';
  import { useViewStore } from '@/app/stores/viewStore';
  import { useUiStore } from '@/app/stores/uiStore';
  import { pageActions } from '@/app/document/pageActions';
  import { t, watch } from '@/web-svelte/reactive';
  import ActionMenu from '@/web-svelte/ActionMenu.svelte';
  import PageThumb from './PageThumb.svelte';

  const DRAG_MIME = 'application/x-gladoffice-pdf-pages';
  const document = watch(useDocumentStore);
  const view = watch(useViewStore);
  const pages = $derived(document.current.pages);
  const selectedPages = $derived(view.current.selectedPages);
  const currentPage = $derived(view.current.currentPage);
  let list: HTMLDivElement;
  let menu: ActionMenu;
  let dropAt = $state<number | null>(null);
  let menuPage = $state<number | null>(null);
  const draggedPages = (index: number) => (selectedPages.includes(index) ? selectedPages : [index]);
  const menuTargets = () => (menuPage === null ? [] : draggedPages(menuPage));

  $effect(() => {
    list
      .querySelector<HTMLElement>(`[data-testid="thumb-${currentPage}"]`)
      ?.scrollIntoView?.({ block: 'nearest' });
  });
</script>

<!-- svelte-ignore a11y_no_static_element_interactions -->
<div
  bind:this={list}
  class="flex h-full flex-col gap-1 overflow-y-auto p-2"
  data-testid="pages-panel"
  oncontextmenu={(event) => {
    event.preventDefault();
    menuPage = null;
    menu.open({ x: event.clientX, y: event.clientY });
  }}
  ondragleave={(event) => {
    if (!list.contains(event.relatedTarget as Node)) dropAt = null;
  }}
>
  {#each pages as info, i (info.index)}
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
          useViewStore
            .getState()
            .selectPage(
              i,
              event.ctrlKey || event.metaKey ? 'toggle' : event.shiftKey ? 'range' : 'single',
            );
          if (!event.ctrlKey && !event.metaKey && !event.shiftKey)
            useViewStore.getState().goToPage(i);
        }}
        ondragstart={(event) => {
          event.dataTransfer!.setData(DRAG_MIME, JSON.stringify(draggedPages(i)));
          event.dataTransfer!.effectAllowed = 'move';
        }}
        ondragover={(event) => {
          if (!event.dataTransfer!.types.includes(DRAG_MIME)) return;
          event.preventDefault();
          event.dataTransfer!.dropEffect = 'move';
          const rect = event.currentTarget.getBoundingClientRect();
          dropAt = event.clientY > rect.top + rect.height / 2 ? i + 1 : i;
        }}
        ondrop={(event) => {
          const data = event.dataTransfer!.getData(DRAG_MIME);
          dropAt = null;
          if (!data) return;
          event.preventDefault();
          const rect = event.currentTarget.getBoundingClientRect();
          const target = event.clientY > rect.top + rect.height / 2 ? i + 1 : i;
          void pageActions.moveTo(JSON.parse(data) as number[], target);
        }}
      />
    </div>
  {/each}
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
      onSelect: () => void pageActions.insertFromFile((menuPage ?? 0) + 1),
    },
    {
      label: t('layout.menu.duplicate'),
      onSelect: () => void pageActions.duplicate(menuTargets()),
    },
    'separator',
    {
      label: t('layout.menu.extract'),
      onSelect: () => useUiStore.getState().openDialog('extractPages', { pages: menuTargets() }),
    },
    {
      label: t('layout.menu.delete'),
      disabled: pages.length <= 1,
      onSelect: () => void pageActions.delete(menuTargets()),
    },
  ]}
/>
