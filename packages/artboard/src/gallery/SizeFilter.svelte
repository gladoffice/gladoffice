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
  <div
    class="artboard-scroll min-h-0 flex-1 overflow-y-auto p-1"
    role="radiogroup"
    aria-label={t('Size')}
  >
    {#each tiers.filter((tier) => tier.list.length) as tier (tier.id)}
      {#if tier.heading}
        <div
          class="mt-1 border-t border-ink-100 px-2 pt-2 pb-1 text-[11px] font-bold tracking-wider text-ink-400 uppercase"
        >
          {tier.heading}
        </div>
      {/if}
      {#each tier.list as option (option.value)}
        <label
          class="flex cursor-pointer items-center gap-2 rounded-lg px-2 py-1.5 text-sm text-ink-800 hover:bg-ink-50"
          data-size={option.value}
        >
          <input
            type="radio"
            name={radio}
            checked={value === option.value}
            onchange={() => {
              value = option.value
              open = false
            }}
            class="accent-brand-600"
          />
          <span class="min-w-0 flex-1 truncate">{label(option)}</span>
          <span class="text-xs text-ink-400 tabular-nums">{option.count}</span>
        </label>
      {/each}
    {/each}
  </div>
</FilterPopover>
