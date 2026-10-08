<!-- SPDX-License-Identifier: Apache-2.0 — From artboard (same author as GladOffice); see NOTICE. -->
<script lang="ts">
  import { ChevronDown } from 'lucide'
  import { t } from '../../i18n'
  import Icon from '../ui/Icon.svelte'
  import Popover from '../ui/Popover.svelte'
  import FontList from './FontList.svelte'

  let { value, onChange }: { value: string; onChange: (family: string) => void } = $props()
</script>

<Popover width={300}>
  {#snippet trigger(open)}
    <button
      type="button"
      title={t('Font family')}
      class="flex h-8 w-44 items-center justify-between gap-1 rounded-lg border border-ink-200 bg-surface px-2.5 text-sm text-ink-800 hover:border-ink-300 {open
        ? 'ring-2 ring-brand-300'
        : ''}"
    >
      <span class="truncate" style:font-family="'{value}', sans-serif">{value}</span>
      <Icon icon={ChevronDown} size={14} class="shrink-0 text-ink-400" />
    </button>
  {/snippet}
  {#snippet children(close)}
    <FontList
      {value}
      onPick={(family) => {
        onChange(family)
        close()
      }}
    />
  {/snippet}
</Popover>
