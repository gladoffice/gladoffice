<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import Select from '@gladoffice/ui/svelte/Select.svelte'
  import { t } from '../../i18n'
  import { defaultPanels, PANEL_COUNTS } from '../../fold/check'
  import type { FoldType, PageFold } from '../../types-fold'
  import NumberField from '../ui/NumberField.svelte'
  import Segmented from '../ui/Segmented.svelte'

  /** Resize design's Fold row (docs/spec/leaflets.md, Editor) */
  let { fold, onChange }: { fold: PageFold | null; onChange: (fold: PageFold | null) => void } =
    $props()

  const TYPES: [FoldType, () => string][] = [
    ['half', () => t('Half fold')],
    ['roll', () => t('Roll fold (trifold)')],
    ['z', () => t('Z fold')],
    ['gate', () => t('Gate fold')],
    ['accordion', () => t('Accordion fold')],
    ['cross', () => t('Cross fold (map)')],
  ]
  const counts = $derived(fold ? PANEL_COUNTS[fold.type] : null)

  function pickType(type: string) {
    if (!type) return onChange(null)
    onChange({
      type: type as FoldType,
      ...(fold?.direction ? { direction: fold.direction } : {}),
    })
  }

  function turn(direction: string) {
    if (direction === (fold!.direction ?? 'vertical')) return
    const { direction: _direction, ...rest } = fold!
    onChange(direction === 'horizontal' ? { ...rest, direction } : rest)
  }

  function count(n: number) {
    if (n === (fold!.panels?.length ?? defaultPanels(fold!.type))) return
    const { panels: _panels, ...rest } = fold!
    onChange(
      n === defaultPanels(rest.type)
        ? rest
        : { ...rest, panels: Array.from({ length: n }, () => 1) },
    )
  }
</script>

<div class="fold-row" data-fold-row>
  <span class="fold-label" id="resize-fold">{t('Fold')}</span>
  <Select
    labelledby="resize-fold"
    data-command="dialog.resize.Fold"
    value={fold?.type ?? ''}
    options={[
      { value: '', label: t('None') },
      ...TYPES.map(([value, label]) => ({ value, label: label() })),
    ]}
    onchange={(e) => pickType(e.currentTarget.value)}
  />
  {#if fold && counts}
    <Segmented
      label={t('Fold')}
      options={[
        { value: 'vertical', label: t('Vertical'), command: 'dialog.resize.Vertical' },
        { value: 'horizontal', label: t('Horizontal'), command: 'dialog.resize.Horizontal' },
      ]}
      value={fold.direction ?? 'vertical'}
      onChange={turn}
    />
    {#if counts[0] !== counts[1]}
      <NumberField
        label={fold.type === 'cross' ? t('Columns') : t('Panels')}
        command="dialog.resize.Panels"
        value={fold.panels?.length ?? defaultPanels(fold.type)}
        min={counts[0]}
        max={counts[1]}
        onCommit={count}
      />
    {/if}
  {/if}
</div>

<style>
  .fold-row {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.5rem;
    margin-top: 0.75rem;
  }

  .fold-label {
    font-size: 0.75rem;
    font-weight: 500;
    color: var(--color-ink-500);
  }

  /* as the number fields beside it */
  .fold-row :global([role='combobox']) {
    padding: 0.25rem 0.5rem;
    border-color: var(--color-ink-200);
    border-radius: 0.5rem;
    font-size: 0.75rem;
    line-height: calc(1 / 0.75);
  }
</style>
