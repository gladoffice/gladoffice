<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { untrack } from 'svelte'
  import { GROUP_LABEL, GROUP_ORDER, type CatalogueRow } from '../../../animation/catalogue'
  import { searchRows } from '../../../animation/catalogue-search'
  import { t } from '../../../i18n'
  import type { Page, TransitionEffect } from '../../../types'
  import MotionPreview from './MotionPreview.svelte'
  import TransitionThumb from './TransitionThumb.svelte'
  import { recent, remember, type RecentList } from './recent'

  /**
   * The Animate panel's picker (docs/spec/editors.md, Animate panel): a search box, a live
   * preview and the entries grouped, recently used first. One tab stop: arrow keys move
   * between entries, Home and End jump, Enter or Space picks, Down leaves the search box.
   */
  let {
    mode,
    rows,
    value,
    path,
    paths = [],
    sample,
    command,
    onPick,
  }: {
    mode: 'effect' | 'transition' | 'camera'
    /** the rows in scope */
    rows: readonly CatalogueRow[]
    /** the id picked now (and a motion path's path) */
    value?: string
    path?: string
    /** the motion path presets the `path` row lists */
    paths?: { id: string; label: string; path: string }[]
    /** the sample page an entry previews on (effects and camera moves) */
    sample?: (row: CatalogueRow, path?: string) => Page
    /** the start of its search field's command id, as `data-command` (`<command>.Search`) */
    command?: string
    onPick: (row: CatalogueRow, path?: string) => void
  } = $props()

  const list: RecentList = $derived(
    mode === 'effect' ? 'effects' : mode === 'transition' ? 'transitions' : 'camera',
  )

  interface Entry {
    key: string
    row: CatalogueRow
    label: string
    path?: string
    recent?: true
  }

  let query = $state('')
  let recents = $state<string[]>(untrack(() => recent(list)))
  /** the entry pointed at or focused: the preview plays it */
  let active = $state<Entry | null>(null)
  /** the entry that holds the tab stop */
  let focusKey = $state<string | null>(null)

  const entriesOf = (row: CatalogueRow, recentOne = false): Entry[] =>
    row.id === 'path' && paths.length
      ? paths.map((p) => ({
          key: `${recentOne ? 'r:' : ''}path:${p.id}`,
          row,
          label: p.label,
          path: p.path,
          ...(recentOne ? { recent: true as const } : {}),
        }))
      : [
          {
            key: `${recentOne ? 'r:' : ''}${row.id}`,
            row,
            label: row.label,
            ...(recentOne ? { recent: true as const } : {}),
          },
        ]

  const sections = $derived.by(() => {
    const found = searchRows(rows, query, (k) => t(k))
    const out: { id: string; label: string; entries: Entry[] }[] = []
    if (!query.trim()) {
      const byId = new Map(rows.map((r) => [r.id, r]))
      const mine = recents.flatMap((id) => {
        const r = byId.get(id)
        return r && r.id !== 'path' ? entriesOf(r, true) : []
      })
      if (mine.length) out.push({ id: 'recent', label: 'Recently used', entries: mine })
    }
    for (const group of GROUP_ORDER) {
      const inGroup = found.filter((r) => r.group === group)
      if (inGroup.length)
        out.push({
          id: group,
          label: GROUP_LABEL[group],
          entries: inGroup.flatMap((r) => entriesOf(r)),
        })
    }
    return out
  })
  const flat = $derived(sections.flatMap((s) => s.entries))
  const isOn = (e: Entry) => e.row.id === value && (e.path === undefined || e.path === path)
  const stop = $derived(
    flat.find((e) => e.key === focusKey)?.key ??
      flat.find((e) => !e.recent && isOn(e))?.key ??
      flat[0]?.key,
  )

  const pick = (e: Entry) => {
    remember(list, e.row.id)
    onPick(e.row, e.path)
  }

  let box = $state<HTMLElement>()
  const buttons = () => [...(box?.querySelectorAll<HTMLButtonElement>('[data-entry]') ?? [])]
  function keydown(ev: KeyboardEvent) {
    const all = buttons()
    const at = all.indexOf(document.activeElement as HTMLButtonElement)
    if (at < 0) return
    const to =
      ev.key === 'ArrowDown' || ev.key === 'ArrowRight'
        ? Math.min(all.length - 1, at + 1)
        : ev.key === 'ArrowUp' || ev.key === 'ArrowLeft'
          ? Math.max(0, at - 1)
          : ev.key === 'Home'
            ? 0
            : ev.key === 'End'
              ? all.length - 1
              : null
    if (to === null) return
    ev.preventDefault()
    all[to]!.focus()
  }

  const previewPage = $derived(
    active &&
      sample &&
      mode !== 'transition' &&
      active.row.group !== 'media' &&
      active.row.preview !== 'none'
      ? sample(active.row, active.path)
      : null,
  )
</script>

<div class="motion-picker" data-motion-picker={mode}>
  <input
    type="search"
    class="motion-search"
    placeholder={mode === 'transition' ? t('Search transitions') : t('Search effects')}
    aria-label={mode === 'transition' ? t('Search transitions') : t('Search effects')}
    data-motion-search
    data-command={command && `${command}.Search`}
    bind:value={query}
    onkeydown={(e) => {
      if (e.key !== 'ArrowDown') return
      e.preventDefault()
      buttons()[0]?.focus()
    }}
  />

  {#if mode !== 'transition'}
    <!-- what the pointer or focus is on, played on a sample -->
    <div class="description-row" aria-live="polite">
      <MotionPreview page={previewPage} width={96} />
      <p class="motion-description" data-motion-description>
        {#if active}
          <span class="description-title">{t(active.label)}</span>
          {t(active.row.description)}
        {:else}
          {t('Point at an effect to preview it.')}
        {/if}
      </p>
    </div>
  {/if}

  <!-- svelte-ignore a11y_no_static_element_interactions -->
  <div bind:this={box} class="groups" onkeydown={keydown}>
    {#each sections as s (s.id)}
      <section class="group" aria-labelledby="motion-group-{mode}-{s.id}">
        <h3 id="motion-group-{mode}-{s.id}" class="group-heading">
          {t(s.label)}
        </h3>
        <div class="entries" class:thumbs={mode === 'transition'}>
          {#each s.entries as e (e.key)}
            {@const on = isOn(e)}
            {@const label = t(e.label)}
            <button
              type="button"
              data-entry
              data-pick-effect={mode === 'effect' && !e.recent && !e.path ? e.row.id : undefined}
              data-pick-path={mode === 'effect' && !e.recent && e.path ? e.key.slice(5) : undefined}
              data-transition={mode === 'transition' && !e.recent ? e.row.id : undefined}
              data-camera={mode === 'camera' && !e.recent ? e.row.id : undefined}
              data-recent={e.recent ? e.row.id : undefined}
              tabindex={e.key === stop ? 0 : -1}
              aria-pressed={on}
              title={t(e.row.description)}
              onclick={() => pick(e)}
              onfocus={() => {
                focusKey = e.key
                active = e
              }}
              onblur={() => {
                if (active === e) active = null
              }}
              onpointerenter={() => (active = e)}
              onpointerleave={() => {
                if (active === e) active = null
              }}
              class="entry"
              class:thumbs={mode === 'transition'}
              class:on
            >
              {#if mode === 'transition'}
                <TransitionThumb
                  id={e.row.id as TransitionEffect}
                  playing={active?.key === e.key}
                />
              {/if}
              <span class="entry-text" title={label}>{label}</span>
            </button>
          {/each}
        </div>
      </section>
    {:else}
      <p class="no-match">{t('Nothing matches your search.')}</p>
    {/each}
  </div>
</div>

<style>
  .motion-picker > :global(:not(:last-child)) {
    margin-block-end: 0.5rem;
  }

  .motion-search {
    height: 2rem;
    width: 100%;
    border-radius: 0.375rem;
    border-style: solid;
    border-width: 1px;
    border-color: var(--color-ink-200);
    background-color: var(--color-surface);
    padding-inline: 0.5rem;
    color: var(--color-ink-800);
  }

  .motion-search::placeholder {
    color: var(--color-ink-400);
  }

  .description-row {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    border-radius: 0.5rem;
    border-style: solid;
    border-width: 1px;
    border-color: var(--color-ink-100);
    padding: 0.375rem;
  }

  .motion-description {
    min-width: 0;
    flex: 1;
    color: var(--color-ink-500);
  }

  .description-title {
    display: block;
    font-weight: 600;
    color: var(--color-ink-800);
  }

  .groups > :global(:not(:last-child)) {
    margin-block-end: 0.75rem;
  }

  .group > :global(:not(:last-child)) {
    margin-block-end: 0.25rem;
  }

  .group-heading {
    font-size: 11px;
    font-weight: 600;
    letter-spacing: 0.025em;
    color: var(--color-ink-400);
    text-transform: uppercase;
  }

  .entries {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 0.25rem;
  }

  .entries.thumbs {
    grid-template-columns: repeat(3, minmax(0, 1fr));
  }

  .entry {
    min-width: 0;
    border-radius: 0.5rem;
    border-style: solid;
    border-width: 1px;
    border-color: var(--color-ink-200);
    padding-inline: 0.5rem;
    padding-block: 0.375rem;
    text-align: start;
    font-weight: 500;
    color: var(--color-ink-700);
    transition-property:
      color, background-color, border-color, outline-color, text-decoration-color, fill, stroke;
    transition-timing-function: cubic-bezier(0.4, 0, 0.2, 1);
    transition-duration: 150ms;
  }

  /* below the editor's own focus ring (editor.css), as before */
  .entry:where(:focus-visible) {
    outline-style: solid;
    outline-width: 2px;
    outline-color: var(--color-brand-500);
  }

  /* a transition: its picture above its name */
  .entry.thumbs {
    padding: 0.25rem;
  }

  .entry.thumbs > :global(:not(:last-child)) {
    margin-block-end: 0.25rem;
  }

  .entry.on {
    border-color: var(--color-brand-400);
    background-color: var(--color-brand-50);
    color: var(--color-brand-700);
  }

  @media (hover: hover) {
    .entry:not(.on):hover {
      border-color: var(--color-ink-300);
      background-color: var(--color-ink-50);
    }
  }

  .entry-text {
    display: block;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .no-match {
    color: var(--color-ink-400);
  }
</style>
