<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { t } from '../i18n'
  import { foldDiacritics } from '../search/templateSearch'
  import FilterPopover from './FilterPopover.svelte'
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

  let open = $state(false)
  let query = $state('')
  $effect(() => {
    if (!open) query = ''
  })

  const shown = $derived.by(() => {
    const fold = (s: string) => foldDiacritics(s).toLowerCase()
    const q = fold(query.trim())
    return q ? (choices ?? []).filter((c) => fold(c.name).includes(q)) : (choices ?? [])
  })

  function toggle(id: string, on: boolean) {
    selected = on ? [...selected, id] : selected.filter((x) => x !== id)
  }
</script>

{#snippet footer()}
  <button
    type="button"
    disabled={!selected.length}
    onclick={() => (selected = [])}
    class="rounded-lg px-3 py-1.5 text-xs font-semibold text-ink-700 hover:bg-ink-50 disabled:text-ink-300 disabled:hover:bg-transparent"
    data-looks-clear>{t('Clear')}</button
  >
  <button
    type="button"
    onclick={() => (open = false)}
    class="rounded-lg bg-brand-600 px-3 py-1.5 text-xs font-semibold text-on-brand hover:bg-brand-700"
    >{t('Done')}</button
  >
{/snippet}

<FilterPopover
  label={t('Looks')}
  badge={selected.length}
  active={selected.length > 0}
  bind:open
  name="looks"
  {onOpen}
  {footer}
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
</FilterPopover>
