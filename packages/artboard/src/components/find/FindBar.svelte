<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { untrack } from 'svelte'
  import { ChevronDown, ChevronUp, X } from 'lucide'
  import { editor } from '../../store/editorStore.svelte'
  import { t } from '../../i18n'
  import {
    findMatches,
    nextAfterReplace,
    replaceAll,
    replaceMatch,
    type Match,
  } from '../../find/find'
  import { parseCellId } from '../../utils/table'
  import { toast } from '../overlays.svelte'
  import Icon from '../ui/Icon.svelte'
  import IconBtn from '../ui/IconBtn.svelte'
  import { ui } from '../uiState.svelte'

  /**
   * Find and Replace (docs/spec/editors.md, Find and Replace): every text of the document,
   * page by page; the match found is selected on its page.
   */
  let query = $state('')
  let replacement = $state('')
  let matchCase = $state(false)
  let wholeWords = $state(false)
  let at = $state(-1)
  let input = $state<HTMLInputElement>()

  const opts = $derived({ matchCase, wholeWords })
  const matches = $derived(findMatches(editor.doc, query, opts))
  const current = $derived<Match | undefined>(matches[at])

  // a new search starts from the top
  $effect(() => {
    void query
    void matchCase
    void wholeWords
    untrack(() => (at = -1))
  })
  $effect(() => {
    void ui.find
    input?.focus()
    input?.select()
  })

  function show(i: number) {
    const m = matches[i]
    if (!m) return
    at = i
    editor.setPageIndex(m.page)
    const cell = parseCellId(m.id)
    editor.select([cell ? cell.tableId : m.id])
  }
  /** the next (or previous) match after the one shown, wrapping around */
  const step = (by: 1 | -1) => {
    if (!matches.length) return
    show((at + by + matches.length) % matches.length)
  }

  function replaceOne() {
    const m = current
    if (!m) return step(1)
    const before = matches
    editor.mapDocument((d) => void replaceMatch(d, m, query, replacement, opts))
    // on to the first match after the new text (which may match again)
    const next = nextAfterReplace(
      before,
      at,
      findMatches(editor.doc, query, opts),
      replacement.length,
    )
    if (next >= 0) show(next)
    else at = -1
  }

  function replaceEvery() {
    let count = 0
    editor.mapDocument((d) => void (count = replaceAll(d, query, replacement, opts)))
    toast(t('Replaced {count}', { count }))
    at = -1
  }

  const keys = (e: KeyboardEvent) => {
    e.stopPropagation()
    if (e.key === 'Escape') ui.find = null
    else if (e.key === 'Enter') {
      e.preventDefault()
      step(e.shiftKey ? -1 : 1)
    }
  }
  const FIELD =
    'h-8 min-w-0 flex-1 rounded-lg border border-ink-200 bg-surface px-2 text-sm text-ink-900 outline-none focus:border-brand-400'
  const BTN =
    'h-8 rounded-lg border border-ink-200 px-2.5 text-xs font-semibold text-ink-700 hover:bg-ink-50 disabled:opacity-40'
</script>

<!-- keys typed here stay here: Enter finds, Escape closes -->
<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
<div
  data-find-bar
  role="search"
  class="absolute end-3 top-3 z-20 flex w-[min(360px,calc(100%-24px))] flex-col gap-2 rounded-xl border border-ink-100 bg-surface p-3 shadow-xl"
  onkeydown={keys}
>
  <div class="flex items-center gap-1.5">
    <input
      bind:this={input}
      bind:value={query}
      placeholder={t('Find')}
      aria-label={t('Find')}
      data-find-query
      class={FIELD}
    />
    <span class="w-14 shrink-0 text-center text-xs tabular-nums text-ink-500" data-find-count>
      {query ? `${at >= 0 ? at + 1 : 0} / ${matches.length}` : ''}
    </span>
    <IconBtn label={t('Find previous')} disabled={!matches.length} onclick={() => step(-1)}>
      <Icon icon={ChevronUp} size={15} />
    </IconBtn>
    <IconBtn label={t('Find next')} disabled={!matches.length} onclick={() => step(1)}>
      <Icon icon={ChevronDown} size={15} />
    </IconBtn>
    <IconBtn label={t('Close')} onclick={() => (ui.find = null)}>
      <Icon icon={X} size={15} />
    </IconBtn>
  </div>
  {#if ui.find === 'replace'}
    <div class="flex items-center gap-1.5">
      <input
        bind:value={replacement}
        placeholder={t('Replace with')}
        aria-label={t('Replace with')}
        data-find-replacement
        class={FIELD}
      />
      <button type="button" class={BTN} disabled={!matches.length} onclick={replaceOne}
        >{t('Replace')}</button
      >
      <button
        type="button"
        class={BTN}
        data-replace-all
        disabled={!matches.length}
        onclick={replaceEvery}>{t('Replace all')}</button
      >
    </div>
  {/if}
  <div class="flex items-center gap-3 text-xs text-ink-600">
    <label class="flex items-center gap-1"
      ><input type="checkbox" bind:checked={matchCase} /> {t('Match case')}</label
    >
    <label class="flex items-center gap-1"
      ><input type="checkbox" bind:checked={wholeWords} /> {t('Whole words only')}</label
    >
    {#if ui.find === 'find'}
      <button
        type="button"
        class="ms-auto font-semibold text-brand-700 hover:underline"
        onclick={() => (ui.find = 'replace')}>{t('Replace…')}</button
      >
    {/if}
  </div>
</div>
