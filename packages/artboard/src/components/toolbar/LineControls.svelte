<!-- SPDX-License-Identifier: Apache-2.0 — From the design editor (same author as GladOffice); see NOTICE. -->
<script lang="ts">
  import { Check, ChevronDown } from 'lucide'
  import { editor } from '../../store/editorStore.svelte'
  import type { CanvasElement, LineCap, LineElement } from '../../types'
  import { t } from '../../i18n'
  import ColorPickerPopover from '../pickers/ColorPickerPopover.svelte'
  import Icon from '../ui/Icon.svelte'
  import NumberField from '../ui/NumberField.svelte'
  import Popover from '../ui/Popover.svelte'
  import Segmented from '../ui/Segmented.svelte'
  import { isLayeredKind, LINE_KINDS, setLineKind, STROKE_STYLES } from './shared'

  let { els, ids }: { els: LineElement[]; ids: string[] } = $props()

  const LINE_CAPS: LineCap[] = ['none', 'arrow', 'triangle', 'circle', 'square', 'bar']
  const l = $derived(els[0])
  const set = (patch: Partial<LineElement>, transient = false) =>
    editor.updateElements(ids, patch as Partial<CanvasElement>, { transient })
</script>

{#snippet capPicker(title: string, side: string, value: LineCap, onPick: (cap: LineCap) => void)}
  <Popover width={148}>
    {#snippet trigger(open)}
      <button
        type="button"
        {title}
        class="flex h-8 shrink-0 items-center gap-1 rounded-lg border border-ink-200 px-2 text-xs font-medium text-ink-700 transition-colors hover:bg-ink-50 {open
          ? 'ring-2 ring-brand-300'
          : ''}"
      >
        <span class="text-ink-400">{side}</span>
        <span class="capitalize"
          >{t(value === 'stealth' || value === 'diamond' ? 'Custom' : value)}</span
        >
        <Icon icon={ChevronDown} size={12} class="text-ink-400" />
      </button>
    {/snippet}
    {#snippet children(close)}
      <div class="p-1">
        {#each LINE_CAPS as cap (cap)}
          <button
            type="button"
            onclick={() => {
              onPick(cap)
              close()
            }}
            class="flex w-full items-center justify-between rounded-lg px-2 py-1.5 text-xs capitalize transition-colors hover:bg-brand-50 {cap ===
            value
              ? 'font-semibold text-brand-600'
              : 'text-ink-700'}"
          >
            {t(cap)}
            {#if cap === value}<Icon icon={Check} size={12} class="shrink-0" />{/if}
          </button>
        {/each}
      </div>
    {/snippet}
  </Popover>
{/snippet}

<ColorPickerPopover
  label="Line color"
  value={l.stroke}
  onChange={(fill) => {
    if (typeof fill === 'string') set({ stroke: fill }, true)
  }}
/>
<NumberField
  value={l.strokeWidth}
  min={1}
  max={40}
  width={28}
  suffix="px"
  onCommit={(v) => set({ strokeWidth: v })}
/>
<Segmented
  options={STROKE_STYLES.map((o) => ({ ...o, label: t(o.label) }))}
  value={l.strokeStyle}
  onChange={(v) => set({ strokeStyle: v, strokeDash: undefined })}
  disabled={isLayeredKind(l.strokeKind)}
/>
<select
  class="h-8 w-28 rounded-lg border border-ink-200 bg-surface px-1.5 text-xs text-ink-700"
  title={t('Line kind')}
  aria-label={t('Line kind')}
  data-line-kind
  value={l.strokeKind ?? ''}
  onchange={(e) => {
    const value = e.currentTarget.value
    editor.updateElements(ids, (el) => {
      if (el.type === 'line') setLineKind(el, value)
    })
  }}
>
  {#each LINE_KINDS as o (o.value)}
    <option value={o.value}>{t(o.label)}</option>
  {/each}
</select>
{@render capPicker(t('Start cap style'), t('Start'), l.startCap, (cap) => set({ startCap: cap }))}
{@render capPicker(t('End cap style'), t('End'), l.endCap, (cap) => set({ endCap: cap }))}
