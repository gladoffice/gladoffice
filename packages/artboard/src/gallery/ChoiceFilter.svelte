<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { t } from '../i18n'
  import { foldDiacritics } from '../search/templateSearch'
  import FilterPopover from './FilterPopover.svelte'
  import type { UseChoice } from './uses'

  /**
   * A gallery filter of several choices, the Looks, Motion, Use and model filters (docs/spec/shell.md,
   * Home › Templates › Gallery filters): a button that opens the choices in scope as
   * checkboxes with their template counts (a sheet on phones), a search box, Clear and Done.
   * A choice marked `group` heads the choices below it (the Use filter's groups); one with
   * `members` is a button that chooses those choices together (the Looks filter's groups),
   * pressed while all of them are chosen. A search lists the matching choices, without headings
   * of the second kind. Nothing chosen is the default.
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
    search,
    pressToggle,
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
    /** the choices a search shows; by default those whose name holds it */
    search?: (choices: UseChoice[], query: string) => UseChoice[]
    /** a button beside the search box that stays pressed while on (the model filter's effort) */
    pressToggle?: { label: string; pressed: boolean; set: (on: boolean) => void }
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
    return q
      ? (choices ?? []).filter((c) => !c.members && fold(c.name).includes(q))
      : (choices ?? [])
  })

  const hasGroups = $derived(shown.some((choice) => choice.group || choice.members))

  function toggle(id: string, on: boolean) {
    selected = on ? [...selected, id] : selected.filter((x) => x !== id)
  }

  const allChosen = (members: string[]) => members.every((id) => selected.includes(id))

  /** a group's button: choose all of its choices, or unchoose them when all are chosen */
  function toggleGroup(members: string[]) {
    selected = allChosen(members)
      ? selected.filter((id) => !members.includes(id))
      : [...selected, ...members.filter((id) => !selected.includes(id))]
  }
</script>

{#snippet footer()}
  <button
    type="button"
    disabled={!selected.length}
    onclick={() => (selected = [])}
    class="choices-clear"
    data-choices-clear>{t('Clear')}</button
  >
  <button type="button" onclick={() => (open = false)} class="choices-done">{t('Done')}</button>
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
  <div class="search-row">
    <input
      type="search"
      bind:value={query}
      placeholder={texts.search}
      aria-label={texts.search}
      class="search-input"
    />
    {#if pressToggle}
      <button
        type="button"
        class="press-toggle"
        class:on={pressToggle.pressed}
        aria-pressed={pressToggle.pressed}
        onclick={() => pressToggle.set(!pressToggle.pressed)}
        data-choices-toggle>{pressToggle.label}</button
      >
    {/if}
  </div>
  <div class="artboard-scroll scroll">
    {#if failed}
      <p class="failed" role="alert">{texts.failed}</p>
    {:else if !choices}
      <p class="status">{texts.loading}</p>
    {:else if !shown.length}
      <p class="status">{texts.empty}</p>
    {:else}
      <fieldset>
        <legend class="hidden-legend">{label}</legend>
        {#each shown as choice (choice.id)}
          {#if choice.members}
            {@const members = choice.members}
            <button
              type="button"
              class="choice heading group-button"
              class:on={allChosen(members)}
              aria-pressed={allChosen(members)}
              onclick={() => toggleGroup(members)}
              {...{ [`data-${item}-group`]: choice.id }}
            >
              <span class="choice-name">{choice.name}</span>
            </button>
          {:else}
            <label
              class="choice"
              class:heading={choice.group}
              class:nested={!choice.group && hasGroups}
              {...{ [`data-${item}`]: choice.id }}
              data-group={choice.group ? '' : undefined}
            >
              <input
                type="checkbox"
                checked={selected.includes(choice.id)}
                onchange={(e) => toggle(choice.id, e.currentTarget.checked)}
                class="check"
              />
              <span class="choice-name">{choice.name}</span>
              <span class="choice-count">{choice.count}</span>
            </label>
          {/if}
        {/each}
      </fieldset>
    {/if}
  </div>
</FilterPopover>

<style>
  .choices-clear {
    border-radius: 0.5rem;
    padding-inline: 0.75rem;
    padding-block: 0.375rem;
    font-size: 0.75rem;
    line-height: calc(1 / 0.75);
    font-weight: 600;
    color: var(--color-ink-700);
  }

  @media (hover: hover) {
    .choices-clear:hover {
      background-color: var(--color-ink-50);
    }

    .choices-clear:hover:disabled {
      background-color: transparent;
    }
  }

  .choices-done {
    border-radius: 0.5rem;
    background-color: var(--color-brand-600);
    padding-inline: 0.75rem;
    padding-block: 0.375rem;
    font-size: 0.75rem;
    line-height: calc(1 / 0.75);
    font-weight: 600;
    color: var(--color-on-brand);
  }

  @media (hover: hover) {
    .choices-done:hover {
      background-color: var(--color-brand-700);
    }
  }

  .search-row {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    border-bottom-style: solid;
    border-bottom-width: 1px;
    border-color: var(--color-ink-100);
    padding: 0.5rem;
  }

  /* the row's chip look (.style-filter in GalleryFilterRow), marked while pressed */
  .press-toggle {
    flex: none;
    cursor: pointer;
    border-radius: 0.5rem;
    border-style: solid;
    border-width: 1px;
    border-color: var(--color-ink-200);
    background-color: transparent;
    padding-inline: 0.625rem;
    padding-block: 0.375rem;
    font-size: 0.75rem;
    line-height: calc(1 / 0.75);
    font-weight: 500;
    white-space: nowrap;
    color: var(--color-ink-700);
  }

  .press-toggle.on {
    border-color: var(--color-brand-400);
    background-color: var(--color-brand-100);
    color: var(--color-brand-700);
  }

  @media (hover: hover) {
    .press-toggle:not(.on):hover {
      background-color: var(--color-ink-50);
    }
  }

  .search-input {
    min-width: 0;
    flex: 1;
    width: 100%;
    border-radius: 0.5rem;
    border-style: solid;
    border-width: 1px;
    border-color: var(--color-ink-200);
    background-color: transparent;
    padding-inline: 0.625rem;
    padding-block: 0.375rem;
    font-size: 0.875rem;
    line-height: calc(1.25 / 0.875);
    outline-style: none;
  }

  .search-input::placeholder {
    color: var(--color-ink-400);
  }

  .search-input:focus {
    border-color: var(--color-brand-400);
  }

  .scroll {
    min-height: 0;
    flex: 1;
    overflow-y: auto;
    padding: 0.25rem;
  }

  .failed {
    padding-inline: 0.5rem;
    padding-block: 0.75rem;
    font-size: 0.75rem;
    line-height: calc(1 / 0.75);
    color: var(--color-ink-500);
  }

  .status {
    padding-inline: 0.5rem;
    padding-block: 0.75rem;
    font-size: 0.75rem;
    line-height: calc(1 / 0.75);
    color: var(--color-ink-400);
  }

  .hidden-legend {
    position: absolute;
    width: 1px;
    height: 1px;
    padding: 0;
    margin: -1px;
    overflow: hidden;
    clip-path: inset(50%);
    white-space: nowrap;
    border-width: 0;
  }

  .choice {
    display: flex;
    cursor: pointer;
    align-items: center;
    gap: 0.5rem;
    border-radius: 0.5rem;
    padding-block: 0.375rem;
    padding-inline: 0.5rem;
    font-size: 0.875rem;
    line-height: calc(1.25 / 0.875);
    color: var(--color-ink-800);
  }

  @media (hover: hover) {
    .choice:hover {
      background-color: var(--color-ink-50);
    }
  }

  .heading {
    font-weight: 600;
    color: var(--color-ink-900);
  }

  .nested {
    padding-inline-start: 1.75rem;
  }

  .group-button {
    width: 100%;
    cursor: pointer;
    border-width: 0;
    background-color: transparent;
    text-align: start;
  }

  /* every look of the group is chosen */
  .group-button.on {
    background-color: var(--color-brand-100);
    color: var(--color-brand-700);
  }

  @media (hover: hover) {
    .group-button.on:hover {
      background-color: var(--color-brand-100);
    }
  }

  .check {
    accent-color: var(--color-brand-600);
  }

  .choice-name {
    min-width: 0;
    flex: 1;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .choice-count {
    font-size: 0.75rem;
    line-height: calc(1 / 0.75);
    color: var(--color-ink-400);
    font-variant-numeric: tabular-nums;
  }
</style>
