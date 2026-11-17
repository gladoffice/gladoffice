<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { SwatchBook } from 'lucide'
  import type { TableElement, TableStyleId } from '../../types'
  import { t } from '../../i18n'
  import { applyTableStyle, TABLE_STYLES } from '../../utils/table'
  import Icon from '@gladoffice/ui/svelte/Icon.svelte'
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
    <IconBtn
      label={t('Table style')}
      data-command="toolbar.table-style.Table style"
      active={open || !!current}
    >
      <Icon icon={SwatchBook} size={15} />
    </IconBtn>
  {/snippet}
  {#snippet children()}
    <div class="styles">
      {#each IDS as id (id)}
        {@const border = TABLE_STYLES[id].border}
        <button
          type="button"
          data-table-style={id}
          title={t(NAMES[id])}
          aria-label={t(NAMES[id])}
          aria-pressed={current === id}
          onclick={() => change((x) => applyTableStyle(x, id))}
          class="style {current === id ? 'style-on' : 'style-off'}"
        >
          <div
            class="preview"
            style:gap="{Math.min(border.width, 2)}px"
            style:background={border.color}
          >
            {#each [0, 1, 2] as row (row)}
              {#each [0, 1, 2] as col (col)}
                <div class="cell" style:background={swatch(id, row)}></div>
              {/each}
            {/each}
          </div>
        </button>
      {/each}
    </div>
    <div class="options">
      {#each [['Header row', 'header'], ['Banded rows', 'banded']] as const as [label, key] (key)}
        <div class="option">
          <span class="option-label">{t(label)}</span>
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
      <div class="option">
        <span class="option-label">{t('Right to left')}</span>
        <Switch
          on={!!table.rtl}
          label={t('Right to left')}
          command="toolbar.table-style.Right to left"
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

<style>
  .styles {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 0.5rem;
    padding: 0.75rem;
  }

  .style {
    border-radius: 0.375rem;
    border-style: solid;
    border-width: 1px;
    padding: 0.25rem;
    transition-property:
      color, background-color, border-color, outline-color, text-decoration-color, fill, stroke;
    transition-timing-function: cubic-bezier(0.4, 0, 0.2, 1);
    transition-duration: 150ms;
  }

  .style-on {
    border-color: var(--color-brand-500);
    box-shadow: 0 0 0 2px var(--color-brand-200);
  }

  .style-off {
    border-color: var(--color-ink-200);
  }

  @media (hover: hover) {
    .style-off:hover {
      border-color: var(--color-brand-300);
    }
  }

  .preview {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
  }

  .cell {
    height: 0.75rem;
  }

  .options {
    display: flex;
    flex-direction: column;
    gap: 0.625rem;
    border-top-style: solid;
    border-top-width: 1px;
    border-color: var(--color-ink-100);
    padding: 0.75rem;
  }

  .option {
    display: flex;
    align-items: center;
    justify-content: space-between;
  }

  .option-label {
    font-size: 0.75rem;
    line-height: calc(1 / 0.75);
    color: var(--color-ink-700);
  }
</style>
