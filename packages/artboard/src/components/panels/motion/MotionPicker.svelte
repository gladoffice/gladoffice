<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { untrack } from 'svelte'
  import {
    GROUP_LABEL,
    GROUP_ORDER,
    searchRows,
    type CatalogueRow,
  } from '../../../animation/catalogue'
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

<div class="space-y-2" data-motion-picker={mode}>
  <input
    type="search"
    class="h-8 w-full rounded-md border border-ink-200 bg-surface px-2 text-ink-800 placeholder:text-ink-400"
    placeholder={mode === 'transition' ? t('Search transitions') : t('Search effects')}
    aria-label={mode === 'transition' ? t('Search transitions') : t('Search effects')}
    data-motion-search
    bind:value={query}
    onkeydown={(e) => {
      if (e.key !== 'ArrowDown') return
      e.preventDefault()
      buttons()[0]?.focus()
    }}
  />

  {#if mode !== 'transition'}
    <!-- what the pointer or focus is on, played on a sample -->
    <div class="flex items-center gap-2 rounded-lg border border-ink-100 p-1.5" aria-live="polite">
      <MotionPreview page={previewPage} width={96} />
      <p class="min-w-0 flex-1 text-ink-500" data-motion-description>
        {#if active}
          <span class="block font-semibold text-ink-800">{t(active.label)}</span>
          {t(active.row.description)}
        {:else}
          {t('Point at an effect to preview it.')}
        {/if}
      </p>
    </div>
  {/if}

  <!-- svelte-ignore a11y_no_static_element_interactions -->
  <div bind:this={box} class="space-y-3" onkeydown={keydown}>
    {#each sections as s (s.id)}
      <section class="space-y-1" aria-labelledby="motion-group-{mode}-{s.id}">
        <h3
          id="motion-group-{mode}-{s.id}"
          class="text-[11px] font-semibold uppercase tracking-wide text-ink-400"
        >
          {t(s.label)}
        </h3>
        <div class="grid gap-1 {mode === 'transition' ? 'grid-cols-3' : 'grid-cols-2'}">
          {#each s.entries as e (e.key)}
            {@const on = isOn(e)}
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
              class="min-w-0 rounded-lg border text-left font-medium transition-colors focus-visible:outline-2 focus-visible:outline-brand-500 {mode ===
              'transition'
                ? 'space-y-1 p-1'
                : 'px-2 py-1.5'} {on
                ? 'border-brand-400 bg-brand-50 text-brand-700'
                : 'border-ink-200 text-ink-700 hover:border-ink-300 hover:bg-ink-50'}"
            >
              {#if mode === 'transition'}
                <TransitionThumb
                  id={e.row.id as TransitionEffect}
                  playing={active?.key === e.key}
                />
              {/if}
              <span class="block truncate">{t(e.label)}</span>
            </button>
          {/each}
        </div>
      </section>
    {:else}
      <p class="text-ink-400">{t('Nothing matches your search.')}</p>
    {/each}
  </div>
</div>
