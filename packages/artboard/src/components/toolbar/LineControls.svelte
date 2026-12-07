<!-- SPDX-License-Identifier: Apache-2.0 — From the design editor (Apache-2.0, same author as GladOffice); see NOTICE. -->
<script lang="ts">
  import { Check, ChevronDown } from 'lucide'
  import { editor } from '../../store/editorStore.svelte'
  import type { CanvasElement, LineCap, LineElement } from '../../types'
  import { t } from '../../i18n'
  import ColorPickerPopover from '../pickers/ColorPickerPopover.svelte'
  import Icon from '@gladoffice/ui/svelte/Icon.svelte'
  import NumberField from '../ui/NumberField.svelte'
  import Popover from '../ui/Popover.svelte'
  import Segmented from '../ui/Segmented.svelte'
  import LazySelect from '@gladoffice/ui/svelte/LazySelect.svelte'
  import { isLayeredKind, LINE_KINDS, lineKindValue, setLineKind, STROKE_STYLES } from './shared'

  let { els, ids }: { els: LineElement[]; ids: string[] } = $props()

  const LINE_CAPS: LineCap[] = ['none', 'arrow', 'triangle', 'circle', 'square', 'bar']
  const l = $derived(els[0])
  const set = (patch: Partial<LineElement>, transient = false) =>
    editor.updateElements(ids, patch as Partial<CanvasElement>, { transient })
</script>

{#snippet capPicker(
  title: string,
  side: string,
  value: LineCap,
  onPick: (cap: LineCap) => void,
  command: string,
)}
  <Popover width={148}>
    {#snippet trigger(open)}
      <button type="button" {title} data-command={command} class="cap-trigger {open ? 'open' : ''}">
        <span class="cap-side">{side}</span>
        <span class="cap-name"
          >{t(value === 'stealth' || value === 'diamond' ? 'Custom' : value)}</span
        >
        <Icon icon={ChevronDown} size={12} class="cap-chevron" />
      </button>
    {/snippet}
    {#snippet children(close)}
      <div class="caps">
        {#each LINE_CAPS as cap (cap)}
          <button
            type="button"
            onclick={() => {
              onPick(cap)
              close()
            }}
            class="cap {cap === value ? 'cap-on' : ''}"
          >
            {t(cap)}
            {#if cap === value}<Icon icon={Check} size={12} class="cap-check" />{/if}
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
  ariaLabel={t('Line width')}
  command="toolbar.line.Line width"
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
<LazySelect
  class="line-kind"
  title={t('Line kind')}
  aria-label={t('Line kind')}
  data-line-kind=""
  data-command="toolbar.line.Line kind"
  value={lineKindValue(l)}
  options={LINE_KINDS.map((o) => ({ value: o.value, label: t(o.label) }))}
  onchange={(e) => {
    const value = e.currentTarget.value
    editor.updateElements(ids, (el) => {
      if (el.type === 'line') setLineKind(el, value)
    })
  }}
/>
{@render capPicker(
  t('Start cap style'),
  t('Start'),
  l.startCap,
  (cap) => set({ startCap: cap }),
  'toolbar.line.Start cap style',
)}
{@render capPicker(
  t('End cap style'),
  t('End'),
  l.endCap,
  (cap) => set({ endCap: cap }),
  'toolbar.line.End cap style',
)}

<style>
  .cap-trigger {
    display: flex;
    height: 2rem;
    flex-shrink: 0;
    align-items: center;
    gap: 0.25rem;
    border-radius: 0.5rem;
    border-style: solid;
    border-width: 1px;
    border-color: var(--color-ink-200);
    padding-inline: 0.5rem;
    font-size: 0.75rem;
    line-height: calc(1 / 0.75);
    font-weight: 500;
    color: var(--color-ink-700);
    transition-property:
      color, background-color, border-color, outline-color, text-decoration-color, fill, stroke;
    transition-timing-function: cubic-bezier(0.4, 0, 0.2, 1);
    transition-duration: 150ms;
  }

  @media (hover: hover) {
    .cap-trigger:hover {
      background-color: var(--color-ink-50);
    }
  }

  .open {
    box-shadow: 0 0 0 2px var(--color-brand-300);
  }

  .cap-side {
    color: var(--color-ink-400);
  }

  .cap-name {
    text-transform: capitalize;
  }

  .cap-trigger :global(.cap-chevron) {
    color: var(--color-ink-400);
  }

  .caps {
    padding: 0.25rem;
  }

  .cap {
    display: flex;
    width: 100%;
    align-items: center;
    justify-content: space-between;
    border-radius: 0.5rem;
    padding-inline: 0.5rem;
    padding-block: 0.375rem;
    font-size: 0.75rem;
    line-height: calc(1 / 0.75);
    text-transform: capitalize;
    color: var(--color-ink-700);
    transition-property:
      color, background-color, border-color, outline-color, text-decoration-color, fill, stroke;
    transition-timing-function: cubic-bezier(0.4, 0, 0.2, 1);
    transition-duration: 150ms;
  }

  @media (hover: hover) {
    .cap:hover {
      background-color: var(--color-brand-50);
    }
  }

  .cap :global(.cap-check) {
    flex-shrink: 0;
  }

  .cap-on {
    font-weight: 600;
    color: var(--color-brand-600);
  }

  /* the LazySelect's trigger (a child component's button) */
  :global(button.line-kind) {
    width: 7rem;
    font-size: 0.75rem;
    line-height: calc(1 / 0.75);
    color: var(--color-ink-700);
  }
</style>
