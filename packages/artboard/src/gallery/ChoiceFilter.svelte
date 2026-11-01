<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import type { Snippet } from 'svelte'
  import { t } from '../i18n'
  import { foldDiacritics } from '../search/templateSearch'
  import FilterPopover from './FilterPopover.svelte'
  import type { UseChoice } from './uses'

  /**
   * A gallery filter of several choices, the Looks, Use and model filters (docs/spec/shell.md,
   * Home › Templates › Gallery filters): a button that opens the choices in scope as
   * checkboxes with their template counts (a sheet on phones), a search box, Clear and Done.
   * A choice marked `group` heads the choices below it (the Use filter's groups). Nothing
   * chosen is the default.
   */
  let {
    label,
    name,
    item,
    texts,
    choices,
    failed = false,
    selected = $bindable([]),
    onOpen,
    header,
    search,
  }: {
    /** the button's and the list's name, translated */
    label: string
    /** `data-filter` of the button and the panel */
    name: string
    /** each row's `data-<item>` holds its id */
    item: string
    /** translated: the search box, and the list while loading, failed or empty */
    texts: { search: string; loading?: string; failed?: string; empty: string }
    /** the choices to offer; null while their names load */
    choices: UseChoice[] | null
    failed?: boolean
    /** the chosen ids */
    selected?: string[]
    /** the popover opened (the host loads the names) */
    onOpen?: () => void
    /** the host's controls above the list */
    header?: Snippet
    /** the choices a search shows; by default those whose name holds it */
    search?: (choices: UseChoice[], query: string) => UseChoice[]
  } = $props()

  let open = $state(false)
  let query = $state('')
  $effect(() => {
    if (!open) query = ''
  })

  const shown = $derived.by(() => {
    if (search) return search(choices ?? [], query)
    const fold = (s: string) => foldDiacritics(s).toLowerCase()
    const q = fold(query.trim())
    return q ? (choices ?? []).filter((c) => fold(c.name).includes(q)) : (choices ?? [])
  })

  const hasGroups = $derived(!!choices?.some((choice) => choice.group))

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
    data-choices-clear>{t('Clear')}</button
  >
  <button
    type="button"
    onclick={() => (open = false)}
    class="rounded-lg bg-brand-600 px-3 py-1.5 text-xs font-semibold text-on-brand hover:bg-brand-700"
    >{t('Done')}</button
  >
{/snippet}

<FilterPopover
  {label}
  badge={selected.length}
  active={selected.length > 0}
  bind:open
  {name}
  {onOpen}
  {footer}
>
  <div class="border-b border-ink-100 p-2">
    {@render header?.()}
    <input
      type="search"
      bind:value={query}
      placeholder={texts.search}
      aria-label={texts.search}
      class="w-full rounded-lg border border-ink-200 bg-transparent px-2.5 py-1.5 text-sm outline-none placeholder:text-ink-400 focus:border-brand-400"
    />
  </div>
  <div class="artboard-scroll min-h-0 flex-1 overflow-y-auto p-1">
    {#if failed}
      <p class="px-2 py-3 text-xs text-ink-500" role="alert">{texts.failed}</p>
    {:else if !choices}
      <p class="px-2 py-3 text-xs text-ink-400">{texts.loading}</p>
    {:else if !shown.length}
      <p class="px-2 py-3 text-xs text-ink-400">{texts.empty}</p>
    {:else}
      <fieldset>
        <legend class="sr-only">{label}</legend>
        {#each shown as choice (choice.id)}
          <label
            class="flex cursor-pointer items-center gap-2 rounded-lg py-1.5 pe-2 text-sm hover:bg-ink-50 {choice.group
              ? 'ps-2 font-semibold text-ink-900'
              : hasGroups
                ? 'ps-7 text-ink-800'
                : 'ps-2 text-ink-800'}"
            {...{ [`data-${item}`]: choice.id }}
            data-group={choice.group ? '' : undefined}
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
