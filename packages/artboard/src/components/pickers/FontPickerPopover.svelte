<!-- SPDX-License-Identifier: Apache-2.0 — From the design editor (same author as GladOffice); see NOTICE. -->
<script lang="ts">
  import { ChevronDown } from 'lucide'
  import FontPicker from '@gladoffice/fonts/FontPicker.svelte'
  import { documentFamilies } from '../../fonts/loader'
  import { t } from '../../i18n'
  import { locale } from '../../i18n/locale.svelte'
  import { editor } from '../../store/editorStore.svelte'
  import Icon from '../ui/Icon.svelte'
  import Popover from '../ui/Popover.svelte'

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
    <!-- the shared picker: device fonts, GladOffice fonts with Design's filters, the document's others -->
    <FontPicker
      {value}
      {t}
      lang={locale.current}
      documentFamilies={[...documentFamilies(editor.doc)]}
      filters
      onPick={(family) => {
        onChange(family)
        close()
      }}
    />
  {/snippet}
</Popover>
