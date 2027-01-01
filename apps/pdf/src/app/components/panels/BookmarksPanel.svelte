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
  import { tick } from 'svelte';
  import { buildHeadingOutline, type HeadingNode } from '@/app/navigation/heading-outline';
  import HeadingOutline from '@/web-svelte/HeadingOutline.svelte';
  import { isComposing } from '@gladoffice/ui/composing';
  import { keepFocus } from '@gladoffice/ui/keep-focus';
  import Icon from '@gladoffice/ui/svelte/Icon.svelte';
  import { t } from '@/web-svelte/reactive';
  import { readBookmarks, type Bookmark } from '@/engine/pdfium/bookmarks';
  import { commitTyped, typedCommit, typedIn } from '@/app/document/turns';
  import { documentStore } from '@/app/stores/documentStore';
  import { viewStore } from '@/app/stores/viewStore';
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

  const document = documentStore;
  const view = viewStore;
  const doc = $derived(document.current.doc);
  const revision = $derived(document.current.revision);
  const pageRevisions = $derived(document.current.pageRevisions);
  const currentPage = $derived(view.current.currentPage);
  const goToPage = viewStore.getState().goToPage;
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
  /** What the person selected last, which a new revision does not reset. */
  let pressed: Path | null = null;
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
      documentStore.getState().doc === source &&
      documentStore.getState().revision === version &&
      documentStore.getState().pageRevisions === versions;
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

  // the panel shows `next`, and moves the selection to `select`, only once the PDF holds it:
  // a refused write leaves the file's outline and the selection as they were
  const commit = async (next: Bookmark[], select: Path | null = selected) => {
    const written = await bookmarkActions.write(next);
    if (written) {
      list = next;
      selected = select;
    }
    return written;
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
      commit(next, [...selected.slice(0, -1), selected[selected.length - 1]! + 1]);
    } else {
      next.push(node);
      commit(next, [next.length - 1]);
    }
  };
  const remove = () => {
    if (!selected) return;
    const next = clone(list);
    parentList(next, selected).splice(selected[selected.length - 1]!, 1);
    commit(next, null);
  };
  const rename = (path: Path, title: string) => {
    pressed = selected;
    void commitTyped(async () => {
      // the panel may be closed by now
      const next = readBookmarks(documentStore.getState().doc!);
      const node = at(next, path);
      if (node && title) node.title = title;
      const written = await bookmarkActions.write(next, { typing: true });
      if (written) {
        list = next;
        // a name moves no bookmark, and another may have been selected since
        selected = pressed;
      }
      return written;
    });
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
    commit(next, [...selected.slice(0, -1), idx - 1, arr[idx - 1]!.children.length - 1]);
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
    commit(next, [...parentPath.slice(0, -1), pIdx + 1]);
  };
  let panel: HTMLElement;
  /** after a rename by the keyboard: back to the bookmark's title */
  const toTitle = async (path: Path) => {
    await tick();
    panel
      .querySelector<HTMLElement>(`[data-testid="bookmark-${path.join('.')}"] .title`)
      ?.focus();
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
        class={['node', selected?.join('.') === key && 'selected']}
        style:padding-inline-start={`${4 + depth * 14}px`}
        onclick={() => {
          selected = pressed = path;
          if (b.pageIndex !== null) goToPage(b.pageIndex);
        }}
        ondblclick={() => (editing = { path, title: b.title })}
        data-testid={`bookmark-${key}`}
      >
        <button
          type="button"
          class={['twisty', b.children.length === 0 && 'leaf']}
          aria-label={t(isCollapsed ? 'panels.bookmarkExpand' : 'panels.bookmarkCollapse', {
            name: b.title || '—',
          })}
          aria-expanded={b.children.length ? !isCollapsed : undefined}
          tabindex={b.children.length ? undefined : -1}
          onclick={(event) => {
            event.stopPropagation();
            const next = new Set(collapsed);
            if (isCollapsed) next.delete(key);
            else next.add(key);
            collapsed = next;
          }}><Icon icon={isCollapsed ? ChevronRight : ChevronDown} size={12} mirrors /></button
        >
        {#if editing && editing.path.join('.') === key}
          <input
            {@attach (input) => input.focus()}
            class="rename"
            data-command="bookmarks.Rename.input"
            aria-label={t('panels.bookmarkRename')}
            value={editing.title}
            oninput={(event) => (editing = { path, title: event.currentTarget.value })}
            onblur={() => {
              // Escape gave the name up: its field also blurs as it goes
              if (!editing) return;
              if (editing.title !== b.title) rename(path, editing.title.trim());
              editing = null;
            }}
            onkeydown={(event) => {
              if (isComposing(event)) return;
              if (event.key === 'Enter') event.currentTarget.blur();
              else if (event.key === 'Escape') editing = null;
              else return;
              void toTitle(path);
            }}
            onclick={(event) => event.stopPropagation()}
          />
        {:else}
          <!-- the row's keyboard stop: Enter or Space goes to the bookmark (the row's click),
               F2 renames (docs/spec/accessibility.md, Keyboard) -->
          <button
            type="button"
            class="title"
            title={b.title}
            aria-current={selected?.join('.') === key ? 'true' : undefined}
            onkeydown={(event) => {
              if (event.key === 'F2') {
                event.preventDefault();
                editing = { path, title: b.title };
              }
            }}>{b.title || '—'}</button
          >{/if}
        <span class="target">{b.pageIndex !== null ? b.pageIndex + 1 : b.uri ? '↗' : ''}</span>
      </div>
      {#if !isCollapsed && b.children.length > 0}{@render tree(b.children, path, depth + 1)}{/if}
    </div>
  {/each}
{/snippet}

<!-- Delete turns itself off only after its operation, which gave the focus back to it -->
<div
  class="bookmarks"
  data-testid="bookmarks-panel"
  bind:this={panel}
  {@attach (node) => keepFocus(node)}
>
  <div class="toolbar">
    {#each buttons as button (button.key)}
      <button
        type="button"
        title={t(button.key)}
        aria-label={t(button.key)}
        data-command={`bookmarks.${button.key.slice('panels.bookmark'.length)}`}
        onclick={async () => {
          // the click left a name being typed: the button changes the outline that has it
          const on = selected;
          if (typedCommit()) {
            if (!(await typedIn())) return;
            selected = on;
          }
          button.action();
        }}
        disabled={button.disabled}
        class="tool"><Icon
            icon={button.icon}
            size={14}
            mirrors={button.icon === Indent || button.icon === Outdent}
          /></button
      >
    {/each}
  </div>
  <div class="list">
    {#if list.length === 0}
      {#if generatedNodes.length}
        <HeadingOutline nodes={generatedNodes} onNavigate={goToPage} />
      {:else}<p class="empty">{t('panels.bookmarksEmpty')}</p>{/if}
    {:else}{@render tree(list, [], 0)}{/if}
  </div>
</div>

<style>
  .node {
    display: flex;
    align-items: center;
    gap: 0.25rem;
    border-radius: 0.25rem;
    padding-block: 0.125rem;
    padding-inline-end: 0.25rem;
    font-size: 12px;
  }

  .selected {
    background-color: var(--accent-soft);
    color: var(--accent-dark);
  }

  @media (hover: hover) {
    .node:not(.selected):hover {
      background-color: var(--border);
    }
  }

  .twisty {
    height: 1rem;
    width: 1rem;
    flex-shrink: 0;
    color: var(--text-muted);
  }

  .leaf {
    visibility: hidden;
  }

  .rename {
    height: 1.25rem;
    flex: 1;
    border-radius: 0.25rem;
    border-style: solid;
    border-width: 1px;
    border-color: var(--border-strong);
    background-color: var(--surface);
    padding-inline: 0.25rem;
    font-size: 12px;
  }

  .title {
    flex: 1;
    min-width: 0;
    padding: 0;
    border: 0;
    color: inherit;
    background: transparent;
    font: inherit;
    text-align: start;
    cursor: pointer;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .target {
    flex-shrink: 0;
    font-size: 10px;
    color: var(--text-tertiary);
  }

  .bookmarks {
    display: flex;
    height: 100%;
    flex-direction: column;
  }

  .toolbar {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.125rem;
    border-bottom-style: solid;
    border-bottom-width: 1px;
    border-color: var(--border);
    padding-inline: 0.25rem;
    padding-block: 0.125rem;
  }

  @media (width >= 40rem) {
    .toolbar {
      flex-wrap: nowrap;
    }
  }

  .tool {
    border-radius: 0.25rem;
    padding: 0.25rem;
    color: var(--text-secondary);
  }

  @media (hover: hover) {
    .tool:hover {
      background-color: var(--border);
    }
  }

  .list {
    flex: 1;
    overflow-y: auto;
    padding: 0.25rem;
  }

  .empty {
    padding: 0.5rem;
    font-size: 12px;
    color: var(--text-muted);
  }
</style>
