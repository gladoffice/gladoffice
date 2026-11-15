<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { t } from '../i18n'
  import FilterPopover from './FilterPopover.svelte'
  import { ALL_SIZES, type SizeChoice, type SizeOption } from './sizes'

  /**
   * The gallery's size filter (docs/spec/shell.md, Home › Templates › Gallery filters): one
   * choice among All sizes, the orientations and the named formats, each with its number
   * of templates (a sheet on phones). All sizes is the default.
   */
  let {
    options,
    value = $bindable(ALL_SIZES),
  }: {
    /** the choices with templates (sizes.ts `sizeOptions`) */
    options: SizeOption[]
    value?: SizeChoice
  } = $props()

  let open = $state(false)
  const radio = $props.id()
  const chosen = $derived(options.find((o) => o.value === value))
  const label = (option: SizeOption) => (option.raw ? option.label : t(option.label))
  const tiers = $derived([
    { id: 'all', heading: '', list: options.filter((o) => o.tier === 'all') },
    {
      id: 'orientation',
      heading: t('Orientation'),
      list: options.filter((o) => o.tier === 'orientation'),
    },
    { id: 'format', heading: t('Formats'), list: options.filter((o) => o.tier === 'format') },
  ])
</script>

<FilterPopover
  label={chosen && value !== ALL_SIZES ? label(chosen) : t('All sizes')}
  active={value !== ALL_SIZES}
  bind:open
  name="size"
>
  <div class="artboard-scroll size-list" role="radiogroup" aria-label={t('Size')}>
    {#each tiers.filter((tier) => tier.list.length) as tier (tier.id)}
      {#if tier.heading}
        <div class="tier-heading">
          {tier.heading}
        </div>
      {/if}
      {#each tier.list as option (option.value)}
        <label class="size-option" data-size={option.value}>
          <input
            type="radio"
            name={radio}
            checked={value === option.value}
            onchange={() => {
              value = option.value
              open = false
            }}
            class="radio"
          />
          <span class="size-name">{label(option)}</span>
          <span class="size-count">{option.count}</span>
        </label>
      {/each}
    {/each}
  </div>
</FilterPopover>

<style>
  .size-list {
    min-height: 0;
    flex: 1;
    overflow-y: auto;
    padding: 0.25rem;
  }

  .tier-heading {
    margin-top: 0.25rem;
    border-top-style: solid;
    border-top-width: 1px;
    border-color: var(--color-ink-100);
    padding-inline: 0.5rem;
    padding-top: 0.5rem;
    padding-bottom: 0.25rem;
    font-size: 11px;
    font-weight: 700;
    letter-spacing: 0.05em;
    color: var(--color-ink-400);
    text-transform: uppercase;
  }

  .size-option {
    display: flex;
    cursor: pointer;
    align-items: center;
    gap: 0.5rem;
    border-radius: 0.5rem;
    padding-inline: 0.5rem;
    padding-block: 0.375rem;
    font-size: 0.875rem;
    line-height: calc(1.25 / 0.875);
    color: var(--color-ink-800);
  }

  @media (hover: hover) {
    .size-option:hover {
      background-color: var(--color-ink-50);
    }
  }

  .radio {
    accent-color: var(--color-brand-600);
  }

  .size-name {
    min-width: 0;
    flex: 1;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .size-count {
    font-size: 0.75rem;
    line-height: calc(1 / 0.75);
    color: var(--color-ink-400);
    font-variant-numeric: tabular-nums;
  }
</style>
