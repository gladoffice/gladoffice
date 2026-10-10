<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { SwatchBook } from 'lucide'
  import type { TableElement, TableStyleId } from '../../types'
  import { t } from '../../i18n'
  import { applyTableStyle, TABLE_STYLES } from '../../utils/table'
  import Icon from '../ui/Icon.svelte'
  import IconBtn from '../ui/IconBtn.svelte'
  import Popover from '../ui/Popover.svelte'
  import Switch from '../ui/Switch.svelte'

  /**
   * Table styles and their options (docs/spec/editors.md, Tables): a gallery of the
   * built-in looks, then header row, banded rows and right to left.
   */
  let { table, change }: { table: TableElement; change: (fn: (t: TableElement) => void) => void } =
    $props()

  const NAMES: Record<TableStyleId, string> = {
    none: 'No style',
    'light-grid': 'Light grid',
    'banded-blue': 'Banded blue',
    'banded-gray': 'Banded gray',
    'dark-blue-header': 'Dark blue header',
    'orange-header': 'Orange header',
  }
  const IDS = Object.keys(NAMES) as TableStyleId[]
  const current = $derived(table.look?.style ?? null)

  /** a 3 × 3 preview: header, a band, a plain row (document colours) */
  const swatch = (id: TableStyleId, row: number) => {
    const s = TABLE_STYLES[id]
    if (row === 0 && s.header) return s.header.fill
    if (row === 1 && s.band) return s.band
    return '#ffffff'
  }
</script>

<Popover width={260}>
  {#snippet trigger(open)}
    <IconBtn label={t('Table style')} active={open || !!current}>
      <Icon icon={SwatchBook} size={15} />
    </IconBtn>
  {/snippet}
  {#snippet children()}
    <div class="grid grid-cols-3 gap-2 p-3">
      {#each IDS as id (id)}
        {@const border = TABLE_STYLES[id].border}
        <button
          type="button"
          data-table-style={id}
          title={t(NAMES[id])}
          aria-label={t(NAMES[id])}
          aria-pressed={current === id}
          onclick={() => change((x) => applyTableStyle(x, id))}
          class="rounded-md border p-1 transition-colors {current === id
            ? 'border-brand-500 ring-2 ring-brand-200'
            : 'border-ink-200 hover:border-brand-300'}"
        >
          <div
            class="grid grid-cols-3"
            style:gap="{Math.min(border.width, 2)}px"
            style:background={border.color}
          >
            {#each [0, 1, 2] as row (row)}
              {#each [0, 1, 2] as col (col)}
                <div class="h-3" style:background={swatch(id, row)}></div>
              {/each}
            {/each}
          </div>
        </button>
      {/each}
    </div>
    <div class="flex flex-col gap-2.5 border-t border-ink-100 p-3">
      {#each [['Header row', 'header'], ['Banded rows', 'banded']] as const as [label, key] (key)}
        <div class="flex items-center justify-between">
          <span class="text-xs text-ink-700">{t(label)}</span>
          <Switch
            on={!!table.look?.[key]}
            label={t(label)}
            onChange={(on) =>
              change((x) => {
                x.look = { style: 'none', header: false, banded: false, ...x.look, [key]: on }
              })}
          />
        </div>
      {/each}
      <div class="flex items-center justify-between">
        <span class="text-xs text-ink-700">{t('Right to left')}</span>
        <Switch
          on={!!table.rtl}
          label={t('Right to left')}
          onChange={(on) =>
            change((x) => {
              if (on) x.rtl = true
              else delete x.rtl
            })}
        />
      </div>
    </div>
  {/snippet}
</Popover>
