<!-- SPDX-License-Identifier: Apache-2.0 — From the design editor (Apache-2.0, same author as GladOffice); see NOTICE.md. -->
<script lang="ts">
  import { ChevronDown } from 'lucide'
  import { fontStack } from '@gladoffice/fonts/fallback'
  import FontPicker from '@gladoffice/fonts/FontPicker.svelte'
  import { documentFamilies } from '../../fonts/loader'
  import { t } from '../../i18n'
  import { locale } from '../../i18n/locale.svelte'
  import { editor } from '../../store/editorStore.svelte'
  import Icon from '@gladoffice/ui/svelte/Icon.svelte'
  import Popover from '../ui/Popover.svelte'

  let { value, onChange }: { value: string; onChange: (family: string) => void } = $props()
</script>

<Popover width={300}>
  {#snippet trigger(open)}
    <button
      type="button"
      title={t('Font family')}
      data-command="picker.font.Font family"
      class="trigger"
      class:open
    >
      <span class="name" style:font-family={fontStack(value)}>{value}</span>
      <Icon icon={ChevronDown} size={14} class="chevron" />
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

<style>
  .trigger {
    display: flex;
    height: 2rem;
    width: 11rem;
    align-items: center;
    justify-content: space-between;
    gap: 0.25rem;
    border-radius: 0.5rem;
    border-style: solid;
    border-width: 1px;
    border-color: var(--color-ink-200);
    background-color: var(--color-surface);
    padding-inline: 0.625rem;
    font-size: 0.875rem;
    line-height: calc(1.25 / 0.875);
    color: var(--color-ink-800);
  }

  @media (hover: hover) {
    .trigger:hover {
      border-color: var(--color-ink-300);
    }
  }

  .trigger.open {
    box-shadow: 0 0 0 2px var(--color-brand-300);
  }

  .name {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .trigger :global(.chevron) {
    flex-shrink: 0;
    color: var(--color-ink-400);
  }
</style>
