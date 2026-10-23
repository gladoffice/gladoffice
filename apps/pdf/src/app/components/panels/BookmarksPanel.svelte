<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import {
    ChevronDown,
    ChevronRight,
    Indent,
    Outdent,
    Pencil,
    Plus,
    Trash2,
    Crosshair,
  } from 'lucide';
  import { buildHeadingOutline, type HeadingNode } from '@/app/navigation/heading-outline';
  import HeadingOutline from '@/web-svelte/HeadingOutline.svelte';
  import Icon from '@/web-svelte/Icon.svelte';
  import { lang, t, watch } from '@/web-svelte/reactive';
  import { readBookmarks, type Bookmark } from '@/engine/pdfium/bookmarks';
  import { useDocumentStore } from '@/app/stores/documentStore';
  import { useViewStore } from '@/app/stores/viewStore';
  import { bookmarkActions } from '@/app/navigation/bookmark-actions';

  type Path = number[];

  function at(list: Bookmark[], path: Path): Bookmark | undefined {
    let cur: Bookmark | undefined;
    let arr = list;
    for (const i of path) {
      cur = arr[i];
      if (!cur) return undefined;
      arr = cur.children;
    }
    return cur;
  }

  function parentList(list: Bookmark[], path: Path): Bookmark[] {
    let arr = list;
    for (const i of path.slice(0, -1)) arr = arr[i]!.children;
    return arr;
  }

  function clone(list: Bookmark[]): Bookmark[] {
    return list.map((b) => ({ ...b, children: clone(b.children) }));
  }

  const document = watch(useDocumentStore);
  const view = watch(useViewStore);
  const doc = $derived(document.current.doc);
  const revision = $derived(document.current.revision);
  const pageRevisions = $derived(document.current.pageRevisions);
  const currentPage = $derived(view.current.currentPage);
  const goToPage = useViewStore.getState().goToPage;
  // A new document revision resets the authored outline and its selection.
  let list = $derived.by(() => {
    void revision;
    return doc ? readBookmarks(doc) : [];
  });
  let selected = $derived.by(() => {
    void doc;
    void revision;
    return null as Path | null;
  });
  let collapsed = $state.raw(new Set<string>());
  let editing = $state<{ path: Path; title: string } | null>(null);
  let generated = $state.raw<{
    doc: typeof doc;
    revision: number;
    pageRevisions: number[];
    nodes: HeadingNode[];
  } | null>(null);

  $effect(() => {
    const source = doc,
      version = revision,
      versions = pageRevisions;
    if (!source || source.isDisposed || list.length) return;
    let cancelled = false;
    const isCurrent = () =>
      !cancelled &&
      useDocumentStore.getState().doc === source &&
      useDocumentStore.getState().revision === version &&
      useDocumentStore.getState().pageRevisions === versions;
    void buildHeadingOutline(source, isCurrent)
      .then((nodes) => {
        if (nodes && isCurrent())
          generated = { doc: source, revision: version, pageRevisions: versions, nodes };
      })
      .catch(() => {
        /* Unsupported text extraction leaves the existing empty state. */
      });
    return () => {
      cancelled = true;
    };
  });
  const generatedNodes = $derived(
    generated?.doc === doc &&
      generated.revision === revision &&
      generated.pageRevisions === pageRevisions
      ? generated.nodes
      : [],
  );

  const commit = (next: Bookmark[]) => {
    list = next;
    void bookmarkActions.write(next);
  };

  const add = () => {
    const next = clone(list);
    const node: Bookmark = {
      title: t('panels.bookmarkDefault', { page: currentPage + 1 }),
      pageIndex: currentPage,
      children: [],
    };
    if (selected) {
      const arr = parentList(next, selected);
      arr.splice(selected[selected.length - 1]! + 1, 0, node);
      selected = [...selected.slice(0, -1), selected[selected.length - 1]! + 1];
    } else {
      next.push(node);
      selected = [next.length - 1];
    }
    commit(next);
  };
  const remove = () => {
    if (!selected) return;
    const next = clone(list);
    parentList(next, selected).splice(selected[selected.length - 1]!, 1);
    selected = null;
    commit(next);
  };
  const rename = (path: Path, title: string) => {
    const next = clone(list);
    const node = at(next, path);
    if (node) node.title = title || node.title;
    commit(next);
  };
  const retarget = () => {
    if (!selected) return;
    const next = clone(list);
    const node = at(next, selected);
    if (node) {
      node.pageIndex = currentPage;
      delete node.uri;
    }
    commit(next);
  };
  const indent = () => {
    if (!selected) return;
    const idx = selected[selected.length - 1]!;
    if (idx === 0) return;
    const next = clone(list);
    const arr = parentList(next, selected);
    const [node] = arr.splice(idx, 1);
    arr[idx - 1]!.children.push(node!);
    selected = [...selected.slice(0, -1), idx - 1, arr[idx - 1]!.children.length - 1];
    commit(next);
  };
  const outdent = () => {
    if (!selected || selected.length < 2) return;
    const next = clone(list);
    const idx = selected[selected.length - 1]!;
    const parentPath = selected.slice(0, -1);
    const arr = parentList(next, selected);
    const [node] = arr.splice(idx, 1);
    const grand = parentList(next, parentPath);
    const pIdx = parentPath[parentPath.length - 1]!;
    grand.splice(pIdx + 1, 0, node!);
    selected = [...parentPath.slice(0, -1), pIdx + 1];
    commit(next);
  };
  const buttons = $derived([
    { icon: Plus, key: 'panels.bookmarkAdd', action: add, disabled: !doc },
    {
      icon: Pencil,
      key: 'panels.bookmarkRename',
      action: () => {
        if (selected) editing = { path: selected, title: at(list, selected)?.title ?? '' };
      },
      disabled: !selected,
    },
    { icon: Crosshair, key: 'panels.bookmarkSetTarget', action: retarget, disabled: !selected },
    { icon: Indent, key: 'panels.bookmarkIndent', action: indent, disabled: !selected },
    {
      icon: Outdent,
      key: 'panels.bookmarkOutdent',
      action: outdent,
      disabled: !selected || selected.length < 2,
    },
    { icon: Trash2, key: 'panels.bookmarkDelete', action: remove, disabled: !selected },
  ]);
</script>

{#snippet tree(items: Bookmark[], base: Path, depth: number)}
  {#each items as b, i (i)}
    {@const path = [...base, i]}
    {@const key = path.join('.')}
    {@const isCollapsed = collapsed.has(key)}
    <div>
      <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
      <div
        class={[
          'flex items-center gap-1 rounded py-0.5 pr-1 text-[12px]',
          selected?.join('.') === key ? 'bg-blue-100 text-blue-900' : 'hover:bg-slate-200',
        ]}
        style:padding-left={`${4 + depth * 14}px`}
        onclick={() => {
          selected = path;
          if (b.pageIndex !== null) goToPage(b.pageIndex);
        }}
        ondblclick={() => (editing = { path, title: b.title })}
        data-testid={`bookmark-${key}`}
      >
        <button
          type="button"
          class={['h-4 w-4 shrink-0 text-slate-500', b.children.length === 0 && 'invisible']}
          onclick={(event) => {
            event.stopPropagation();
            const next = new Set(collapsed);
            if (isCollapsed) next.delete(key);
            else next.add(key);
            collapsed = next;
          }}><Icon icon={isCollapsed ? ChevronRight : ChevronDown} size={12} /></button
        >
        {#if editing && editing.path.join('.') === key}
          <input
            {@attach (input) => input.focus()}
            class="h-5 flex-1 rounded border border-slate-300 bg-white px-1 text-[12px]"
            value={editing.title}
            oninput={(event) => (editing = { path, title: event.currentTarget.value })}
            onblur={() => {
              rename(path, editing!.title.trim());
              editing = null;
            }}
            onkeydown={(event) => {
              if (event.key === 'Enter') event.currentTarget.blur();
              if (event.key === 'Escape') editing = null;
            }}
            onclick={(event) => event.stopPropagation()}
          />
        {:else}<span class="flex-1 truncate">{b.title || '—'}</span>{/if}
        <span class="shrink-0 text-[10px] text-slate-400"
          >{b.pageIndex !== null ? b.pageIndex + 1 : b.uri ? '↗' : ''}</span
        >
      </div>
      {#if !isCollapsed && b.children.length > 0}{@render tree(b.children, path, depth + 1)}{/if}
    </div>
  {/each}
{/snippet}

<div class="flex h-full flex-col" data-testid="bookmarks-panel">
  <div
    class="flex flex-wrap items-center gap-0.5 border-b border-slate-200 px-1 py-0.5 sm:flex-nowrap"
  >
    {#each buttons as button (button.key)}
      <button
        type="button"
        title={t(button.key)}
        aria-label={t(button.key)}
        onclick={button.action}
        disabled={button.disabled}
        class="rounded p-1 text-slate-600 hover:bg-slate-200 disabled:opacity-40"
        ><Icon icon={button.icon} size={14} /></button
      >
    {/each}
  </div>
  <div class="flex-1 overflow-y-auto p-1">
    {#if list.length === 0}
      {#if generatedNodes.length}
        <HeadingOutline lang={lang()} nodes={generatedNodes} onNavigate={goToPage} />
      {:else}<p class="p-2 text-[12px] text-slate-500">{t('panels.bookmarksEmpty')}</p>{/if}
    {:else}{@render tree(list, [], 0)}{/if}
  </div>
</div>
