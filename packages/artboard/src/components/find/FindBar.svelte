<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { onDestroy, tick, untrack } from 'svelte'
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
  import { isComposing } from '@gladoffice/ui/composing'
  import Icon from '@gladoffice/ui/svelte/Icon.svelte'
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
  // the canvas, where the match found is selected, takes the keys of the closed bar
  onDestroy(
    () =>
      void tick().then(() => {
        if (document.activeElement === document.body)
          document.querySelector<HTMLElement>('.artboard-viewport')?.focus({ preventScroll: true })
      }),
  )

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
    // nothing shown yet (at -1): next is the first match, previous the last
    const from = at < 0 && by < 0 ? 0 : at
    show((from + by + matches.length) % matches.length)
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
    if (isComposing(e)) return
    if (e.key === 'Escape') ui.find = null
    else if (e.key === 'Enter') {
      e.preventDefault()
      step(e.shiftKey ? -1 : 1)
    }
  }
  const FIELD = 'field'
  const BTN = 'btn'
</script>

<!-- keys typed here stay here: Enter finds, Escape closes -->
<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
<div data-find-bar role="search" class="find-bar" onkeydown={keys}>
  <div class="row">
    <input
      bind:this={input}
      bind:value={query}
      placeholder={t('Find')}
      aria-label={t('Find')}
      data-find-query
      data-command="find.Find"
      class={FIELD}
    />
    <span class="find-count" role="status" data-find-count>
      {query ? `${at >= 0 ? at + 1 : 0} / ${matches.length}` : ''}
    </span>
    <IconBtn
      label={t('Find previous')}
      data-command="find.Find previous"
      disabled={!matches.length}
      onclick={() => step(-1)}
    >
      <Icon icon={ChevronUp} size={15} />
    </IconBtn>
    <IconBtn
      label={t('Find next')}
      data-command="find.Find next"
      disabled={!matches.length}
      onclick={() => step(1)}
    >
      <Icon icon={ChevronDown} size={15} />
    </IconBtn>
    <IconBtn label={t('Close')} onclick={() => (ui.find = null)}>
      <Icon icon={X} size={15} />
    </IconBtn>
  </div>
  {#if ui.find === 'replace'}
    <div class="row">
      <input
        bind:value={replacement}
        placeholder={t('Replace with')}
        aria-label={t('Replace with')}
        data-find-replacement
        data-command="find.Replace with"
        class={FIELD}
      />
      <button
        type="button"
        class={BTN}
        data-command="find.Replace"
        disabled={!matches.length}
        onclick={replaceOne}>{t('Replace')}</button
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
  <div class="find-bar-row">
    <label class="label"><input type="checkbox" bind:checked={matchCase} /> {t('Match case')}</label
    >
    <label class="label"
      ><input type="checkbox" bind:checked={wholeWords} /> {t('Whole words only')}</label
    >
    {#if ui.find === 'find'}
      <button
        type="button"
        class="button"
        data-command="find.Replace…"
        onclick={() => (ui.find = 'replace')}>{t('Replace…')}</button
      >
    {/if}
  </div>
</div>

<style>
  .find-bar {
    position: absolute;
    inset-inline-end: 0.75rem;
    top: 0.75rem;
    z-index: 20;
    display: flex;
    width: min(360px, calc(100% - 24px));
    flex-direction: column;
    gap: 0.5rem;
    border-radius: 0.75rem;
    border-style: solid;
    border-width: 1px;
    border-color: var(--color-ink-100);
    background-color: var(--color-surface);
    padding: 0.75rem;
    box-shadow:
      0 20px 25px -5px var(--ab-black-10),
      0 8px 10px -6px var(--ab-black-10);
  }

  .row {
    display: flex;
    align-items: center;
    gap: 0.375rem;
  }

  .find-count {
    width: 3.5rem;
    flex-shrink: 0;
    text-align: center;
    font-size: 0.75rem;
    line-height: calc(1 / 0.75);
    color: var(--color-ink-500);
    font-variant-numeric: tabular-nums;
  }

  .find-bar-row {
    display: flex;
    align-items: center;
    gap: 0.75rem;
    font-size: 0.75rem;
    line-height: calc(1 / 0.75);
    color: var(--color-ink-600);
  }

  .label {
    display: flex;
    align-items: center;
    gap: 0.25rem;
  }

  .button {
    margin-inline-start: auto;
    font-weight: 600;
    color: var(--color-brand-700);
  }

  @media (hover: hover) {
    .button:hover {
      text-decoration-line: underline;
    }
  }

  .field {
    height: 2rem;
    min-width: 0;
    flex: 1;
    border-radius: 0.5rem;
    border-style: solid;
    border-width: 1px;
    border-color: var(--color-ink-200);
    background-color: var(--color-surface);
    padding-inline: 0.5rem;
    font-size: 0.875rem;
    line-height: calc(1.25 / 0.875);
    color: var(--color-ink-900);
    outline-style: none;
  }

  .field:focus {
    border-color: var(--color-brand-400);
  }

  .btn {
    height: 2rem;
    border-radius: 0.5rem;
    border-style: solid;
    border-width: 1px;
    border-color: var(--color-ink-200);
    padding-inline: 0.625rem;
    font-size: 0.75rem;
    line-height: calc(1 / 0.75);
    font-weight: 600;
    color: var(--color-ink-700);
  }

  @media (hover: hover) {
    .btn:hover {
      background-color: var(--color-ink-50);
    }
  }
</style>
