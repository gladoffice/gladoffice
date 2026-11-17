<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { Bold } from 'lucide'
  import type { FormControlElement } from '../../types'
  import { editor } from '../../store/editorStore.svelte'
  import { t } from '../../i18n'
  import FontPickerPopover from '../pickers/FontPickerPopover.svelte'
  import ColorPickerPopover from '../pickers/ColorPickerPopover.svelte'
  import Icon from '@gladoffice/ui/svelte/Icon.svelte'
  import IconBtn from '../ui/IconBtn.svelte'
  import NumberField from '../ui/NumberField.svelte'
  import Popover from '../ui/Popover.svelte'
  import { GHOST_BTN } from './shared'

  let { el }: { el: FormControlElement } = $props()
  const set = (patch: Partial<FormControlElement>, transient = false) =>
    editor.updateElements([el.id], patch, { transient })
  const FIELD = 'field'
  const toggle = $derived(el.control === 'checkbox' || el.control === 'radio')
</script>

<Popover width={272}>
  {#snippet trigger(open)}
    <button type="button" class="{GHOST_BTN} {open ? 'open' : ''}">{t('Form control')}</button>
  {/snippet}
  {#snippet children()}
    <div class="fields">
      <label
        >{t('Label')}<input
          class={FIELD}
          value={el.label}
          onchange={(e) => set({ label: e.currentTarget.value })}
        /></label
      >
      <label
        >{t('Field name')}<input
          class={FIELD}
          value={el.fieldName}
          onchange={(e) => set({ fieldName: e.currentTarget.value })}
        /></label
      >
      {#if el.control !== 'button'}
        <label
          >{t('Initial value')}
          {#if el.control === 'textarea'}
            <textarea
              class={FIELD}
              rows="4"
              value={el.value}
              onchange={(e) => set({ value: e.currentTarget.value })}></textarea>
          {:else}
            <input
              class={FIELD}
              value={el.value}
              onchange={(e) => set({ value: e.currentTarget.value })}
            />
          {/if}
        </label>
      {/if}
      {#if !toggle && el.control !== 'select' && el.control !== 'button'}
        <label
          >{t('Placeholder')}<input
            class={FIELD}
            value={el.placeholder}
            onchange={(e) => set({ placeholder: e.currentTarget.value })}
          /></label
        >
      {/if}
      {#if toggle}
        <label class="check"
          ><input
            type="checkbox"
            checked={el.checked}
            onchange={(e) => set({ checked: e.currentTarget.checked })}
          />{t('Checked')}</label
        >
      {/if}
      {#if el.control === 'number'}
        <label
          >{t('Step')}<input
            type="number"
            min="0"
            step="any"
            class={FIELD}
            value={el.step}
            onchange={(e) => {
              const step = e.currentTarget.valueAsNumber
              if (Number.isFinite(step) && step > 0) set({ step })
              else e.currentTarget.value = String(el.step)
            }}
          /></label
        >
      {/if}
      {#if el.control === 'select'}
        <label
          >{t('Options (one per line)')}<textarea
            class={FIELD}
            rows="5"
            value={el.options.join('\n')}
            onchange={(e) => set({ options: e.currentTarget.value.split('\n') })}></textarea></label
        >
      {/if}
    </div>
  {/snippet}
</Popover>
<FontPickerPopover value={el.fontFamily} onChange={(fontFamily) => set({ fontFamily })} />
<NumberField
  ariaLabel={t('Font size')}
  value={el.fontSize}
  min={1}
  suffix="px"
  width={40}
  onCommit={(fontSize) => set({ fontSize })}
/>
<IconBtn
  label={t('Bold')}
  active={el.fontWeight >= 600}
  onclick={() => set({ fontWeight: el.fontWeight >= 600 ? 400 : 700 })}
>
  <Icon icon={Bold} size={15} />
</IconBtn>
<ColorPickerPopover
  label="Text color"
  value={el.color}
  onChange={(color) => {
    if (typeof color === 'string') set({ color }, true)
  }}
/>
{#if !toggle}
  <ColorPickerPopover
    label="Fill color"
    value={el.fill}
    onChange={(fill) => {
      if (typeof fill === 'string') set({ fill }, true)
    }}
  />
  <ColorPickerPopover
    label="Border color"
    value={el.stroke}
    onChange={(stroke) => {
      if (typeof stroke === 'string') set({ stroke }, true)
    }}
  />
  <NumberField
    ariaLabel={t('Line width')}
    value={el.strokeWidth}
    min={0}
    suffix="px"
    width={32}
    onCommit={(strokeWidth) => set({ strokeWidth })}
  />
  <NumberField
    label={t('Radius')}
    value={el.radius}
    min={0}
    suffix="px"
    width={32}
    onCommit={(radius) => set({ radius })}
  />
{/if}

<style>
  .open {
    box-shadow: 0 0 0 2px var(--color-brand-300);
  }

  .fields {
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
    padding: 0.75rem;
    font-size: 0.75rem;
    line-height: calc(1 / 0.75);
    color: var(--color-ink-600);
  }

  .check {
    display: flex;
    align-items: center;
    gap: 0.5rem;
  }

  .field {
    width: 100%;
    border-radius: 0.375rem;
    border-style: solid;
    border-width: 1px;
    border-color: var(--color-ink-200);
    background-color: var(--color-surface);
    padding-inline: 0.5rem;
    padding-block: 0.25rem;
    font-size: 0.75rem;
    line-height: calc(1 / 0.75);
    color: var(--color-ink-800);
  }
</style>
