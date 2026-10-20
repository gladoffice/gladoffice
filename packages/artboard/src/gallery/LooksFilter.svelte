<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { t } from '../i18n'
  import { foldDiacritics } from '../search/templateSearch'
  import type { LookChoice } from './looks'

  /**
   * The gallery's Looks filter (docs/spec/shell.md, Home › Templates › Gallery filters): a
   * button that opens the looks in scope as checkboxes with their template counts (a sheet
   * on phones), a search box and Clear. No look chosen is the default.
   */
  let {
    choices,
    failed = false,
    selected = $bindable([]),
    onOpen,
  }: {
    /** the looks to offer; null while their names load */
    choices: LookChoice[] | null
    failed?: boolean
    /** the chosen look ids */
    selected?: string[]
    /** the popover opened (the host loads the names) */
    onOpen?: () => void
  } = $props()

  const panelId = $props.id()
  let open = $state(false)
  let query = $state('')
  let root = $state<HTMLDivElement>()

  const shown = $derived.by(() => {
    const fold = (s: string) => foldDiacritics(s).toLowerCase()
    const q = fold(query.trim())
    return q ? (choices ?? []).filter((c) => fold(c.name).includes(q)) : (choices ?? [])
  })

  function toggle(id: string, on: boolean) {
    selected = on ? [...selected, id] : selected.filter((x) => x !== id)
  }

  function setOpen(next: boolean) {
    open = next
    if (next) onOpen?.()
    else query = ''
  }

  // Escape or a press outside closes it
  $effect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      e.stopPropagation()
      e.preventDefault()
      setOpen(false)
      root?.querySelector<HTMLButtonElement>('[data-looks-button]')?.focus()
    }
    const onDown = (e: PointerEvent) => {
      if (root && !root.contains(e.target as Node)) setOpen(false)
    }
    window.addEventListener('keydown', onKey, true)
    window.addEventListener('pointerdown', onDown, true)
    return () => {
      window.removeEventListener('keydown', onKey, true)
      window.removeEventListener('pointerdown', onDown, true)
    }
  })
</script>

<div class="relative" bind:this={root}>
  <button
    type="button"
    aria-expanded={open}
    aria-controls={panelId}
    aria-haspopup="dialog"
    onclick={() => setOpen(!open)}
    data-looks-button
    class="flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-medium {open ||
    selected.length
      ? 'border-brand-400 text-brand-700'
      : 'border-ink-200 text-ink-700 hover:bg-ink-50'}"
  >
    {t('Looks')}
    {#if selected.length}
      <span
        class="rounded-full bg-brand-600 px-1.5 text-[10px] leading-4 font-bold text-on-brand"
        data-looks-count>{selected.length}</span
      >
    {/if}
    <svg viewBox="0 0 24 24" class="h-3.5 w-3.5" fill="none" stroke="currentColor" stroke-width="2">
      <path d={open ? 'm6 15 6-6 6 6' : 'm6 9 6 6 6-6'} stroke-linecap="round" />
    </svg>
  </button>
  {#if open}
    <!-- phones: a sheet over a scrim; wider screens: a popover under the button -->
    <div class="fixed inset-0 z-[80] bg-scrim/40 sm:hidden" aria-hidden="true"></div>
    <div
      id={panelId}
      role="dialog"
      aria-label={t('Looks')}
      data-looks-panel
      class="fixed inset-x-0 bottom-0 z-[81] flex max-h-[75vh] flex-col rounded-t-2xl border border-ink-200 bg-surface shadow-2xl sm:absolute sm:inset-x-auto sm:bottom-auto sm:top-full sm:left-0 sm:mt-1 sm:max-h-96 sm:w-80 sm:rounded-xl"
    >
      <div class="border-b border-ink-100 p-2">
        <input
          type="search"
          bind:value={query}
          placeholder={t('Search looks')}
          aria-label={t('Search looks')}
          class="w-full rounded-lg border border-ink-200 bg-transparent px-2.5 py-1.5 text-sm outline-none placeholder:text-ink-400 focus:border-brand-400"
        />
      </div>
      <div class="artboard-scroll min-h-0 flex-1 overflow-y-auto p-1">
        {#if failed}
          <p class="px-2 py-3 text-xs text-ink-500" role="alert">{t('Could not load looks')}</p>
        {:else if !choices}
          <p class="px-2 py-3 text-xs text-ink-400">{t('Loading looks…')}</p>
        {:else if !shown.length}
          <p class="px-2 py-3 text-xs text-ink-400">{t('No looks found')}</p>
        {:else}
          <fieldset>
            <legend class="sr-only">{t('Looks')}</legend>
            {#each shown as choice (choice.id)}
              <label
                class="flex cursor-pointer items-center gap-2 rounded-lg px-2 py-1.5 text-sm text-ink-800 hover:bg-ink-50"
                data-look={choice.id}
              >
                <input
                  type="checkbox"
                  checked={selected.includes(choice.id)}
                  onchange={(e) => toggle(choice.id, e.currentTarget.checked)}
                  class="accent-brand-600"
                />
                <span class="min-w-0 flex-1 truncate">{choice.name}</span>
                <span class="text-xs text-ink-400 tabular-nums">{choice.count}</span>
              </label>
            {/each}
          </fieldset>
        {/if}
      </div>
      <div class="flex items-center justify-between gap-2 border-t border-ink-100 p-2">
        <button
          type="button"
          disabled={!selected.length}
          onclick={() => (selected = [])}
          class="rounded-lg px-3 py-1.5 text-xs font-semibold text-ink-700 hover:bg-ink-50 disabled:text-ink-300 disabled:hover:bg-transparent"
          data-looks-clear>{t('Clear')}</button
        >
        <button
          type="button"
          onclick={() => setOpen(false)}
          class="rounded-lg bg-brand-600 px-3 py-1.5 text-xs font-semibold text-on-brand hover:bg-brand-700"
          >{t('Done')}</button
        >
      </div>
    </div>
  {/if}
</div>
