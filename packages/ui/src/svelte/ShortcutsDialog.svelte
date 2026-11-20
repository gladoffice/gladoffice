<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- The Keyboard shortcuts list (docs/spec/editors.md, Keyboard shortcuts button): the design
     editor's layout for every editor. A modal <dialog> in the shared dialog frame, the groups
     in two columns, each row its name and its keys. Each editor gives only its rows, already
     in its own strings, and loads this on first use, never in its first open. -->
<script module lang="ts">
  import { platformShortcuts, type Lang } from '@gladoffice/i18n'

  /** a row: its name and the keys that do it, each shown in its own key cap */
  export interface ShortcutRow {
    /** the row's `data-shortcut-row`, for an editor's tests */
    id?: string
    label: string
    keys: readonly string[]
  }
  /** a group of rows under a small heading; a list of one group may leave the heading out */
  export interface ShortcutGroup {
    title?: string
    rows: readonly ShortcutRow[]
  }

  /**
   * The groups of a list kept as flat rows (Sheets, PDF): each group in `order` with its
   * rows, every title and row name through `name`, the keys in the system's own names.
   */
  export function shortcutGroups<G extends string, L extends string>(
    order: readonly G[],
    rows: readonly { id: string; group: G; label: L; keys: readonly string[] }[],
    name: (label: G | L) => string,
    lang: Lang,
  ): ShortcutGroup[] {
    return order.map((group) => ({
      title: name(group),
      rows: rows
        .filter((row) => row.group === group)
        .map((row) => ({
          id: row.id,
          label: name(row.label),
          keys: row.keys.map((keys) => platformShortcuts(keys, lang)),
        })),
    }))
  }
</script>

<script lang="ts">
  import { dialogFrameStyles } from '../dialog-frame-styles'
  import { modal, onBackdrop } from '../modal'

  let {
    title,
    closeLabel,
    groups,
    note,
    filter,
    onClose,
  }: {
    /** "Keyboard shortcuts" */
    title: string
    /** the close button's name */
    closeLabel: string
    groups: readonly ShortcutGroup[]
    /** a line under the groups (the design editor's "On a Mac, use ⌘ for Ctrl…") */
    note?: string
    /** a filter field above the groups, for a long list: its name and the text shown when
     *  no row matches */
    filter?: { label: string; empty: string }
    onClose: () => void
  } = $props()

  let query = $state('')
  const needle = $derived(query.trim().toLowerCase())
  const shown = $derived(
    groups
      .map((group) => ({
        ...group,
        rows: needle
          ? group.rows.filter(
              (row) =>
                row.label.toLowerCase().includes(needle) ||
                row.keys.some((keys) => keys.toLowerCase().includes(needle)),
            )
          : group.rows,
      }))
      .filter((group) => group.rows.length),
  )
</script>

<dialog
  use:modal={onClose}
  {@attach dialogFrameStyles}
  class="gladoffice-dialog gladoffice-shortcuts"
  aria-modal="true"
  aria-label={title}
  tabindex="-1"
  data-shortcuts-dialog
  onmousedown={(event) => {
    if (onBackdrop(event.currentTarget, event)) onClose()
  }}
>
  <div class="gladoffice-dialog-header">
    <h2 class="gladoffice-dialog-title">{title}</h2>
    <button
      type="button"
      class="gladoffice-dialog-close"
      data-close
      aria-label={closeLabel}
      onclick={onClose}
    ></button>
  </div>
  {#if filter}
    <input
      type="search"
      class="shortcuts-filter"
      placeholder={filter.label}
      aria-label={filter.label}
      bind:value={query}
    />
  {/if}
  <div class="shortcuts-groups">
    {#each shown as group, g (g)}
      <section class="shortcuts-group">
        {#if group.title}<h3 class="shortcuts-group-title">{group.title}</h3>{/if}
        <dl class="shortcuts-keys">
          {#each group.rows as row, r (r)}
            <div class="shortcuts-row" data-shortcut-row={row.id}>
              <dt class="shortcuts-label">{row.label}</dt>
              <dd class="shortcuts-value">
                {#each row.keys as keys, k (k)}<kbd class="shortcuts-key">{keys}</kbd>{/each}
              </dd>
            </div>
          {/each}
        </dl>
      </section>
    {/each}
  </div>
  {#if filter && shown.length === 0}<p class="shortcuts-note shortcuts-empty">
      {filter.empty}
    </p>{/if}
  {#if note}<p class="shortcuts-note">{note}</p>{/if}
</dialog>

<style>
  /* the frame's spacing and title are restated with a class's weight: an editor whose own
     reset beats the zero-specificity frame (the artboard island) still shows the frame
     (packages/ui/src/dialog-frame.css holds the values) */
  .gladoffice-shortcuts {
    width: 640px;
    max-height: 85vh;
    margin: auto;
    padding: 20px;
    border: 1px solid var(--border);
    overflow: auto;
    outline: 0;
  }
  .gladoffice-shortcuts .gladoffice-dialog-header {
    margin: 0 0 16px;
  }
  .gladoffice-shortcuts .gladoffice-dialog-title {
    font-size: var(--text-lg);
    font-weight: 600;
    line-height: 1.3;
  }
  .gladoffice-shortcuts .gladoffice-dialog-close {
    margin-block: -4px;
    margin-inline-end: -6px;
  }
  .shortcuts-filter {
    box-sizing: border-box;
    width: 100%;
    margin: 0 0 16px;
    padding: 6px 10px;
    border: 1px solid var(--border-strong);
    border-radius: var(--radius-md);
    background: var(--surface);
    color: var(--text);
    font: inherit;
  }
  .shortcuts-groups {
    display: grid;
    column-gap: 2rem;
    row-gap: 1.25rem;
  }
  @media (width >= 40rem) {
    .shortcuts-groups {
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }
  }
  .shortcuts-group {
    min-width: 0;
  }
  .shortcuts-group-title {
    margin: 0 0 0.375rem;
    font-size: 11px;
    font-weight: 700;
    letter-spacing: 0.05em;
    color: var(--color-ink-400, var(--text-muted));
    text-transform: uppercase;
  }
  .shortcuts-keys {
    display: flex;
    flex-direction: column;
    gap: 0.25rem;
    margin: 0;
  }
  /* a long name wraps in its own column; the keys stay beside its first line (the picture
     editor's usability review, 2026-11-13) */
  .shortcuts-row {
    display: flex;
    flex-wrap: nowrap;
    align-items: flex-start;
    justify-content: space-between;
    gap: 0.25rem 0.75rem;
    font-size: 0.75rem;
    line-height: calc(1 / 0.75);
  }
  .shortcuts-label {
    flex: 1;
    min-width: 0;
    color: var(--color-ink-700, var(--text));
  }
  .shortcuts-value {
    display: flex;
    flex: none;
    flex-wrap: wrap;
    justify-content: flex-end;
    gap: 0.25rem;
    max-width: 60%;
    margin: 0;
    margin-inline-start: auto;
  }
  .shortcuts-key {
    display: inline-block;
    max-width: 100%;
    padding: 0.125rem 0.375rem;
    border: 1px solid var(--color-ink-200, var(--border-strong));
    border-radius: 0.25rem;
    background-color: var(--color-ink-50, var(--surface-subtle));
    font: inherit;
    font-size: 10px;
    font-weight: 600;
    white-space: normal;
    color: var(--color-ink-600, var(--text-secondary));
  }
  .shortcuts-note {
    margin: 1.25rem 0 0;
    font-size: 11px;
    color: var(--color-ink-400, var(--text-muted));
  }
</style>
