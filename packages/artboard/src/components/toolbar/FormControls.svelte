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
  import { inputNameProblem } from '../../calc/model'
  import { resolveKind } from '../../export/html/kind'
  import { parseTextLength, textLengthPx, textLengthShown, textUnit } from '../../utils/fontSteps'

  let { el }: { el: FormControlElement } = $props()
  const set = (patch: Partial<FormControlElement>, transient = false) =>
    editor.updateElements([el.id], patch, { transient })
  const FIELD = 'field'
  const toggle = $derived(el.control === 'checkbox' || el.control === 'radio')
  const number = $derived(el.control === 'number')
  const deck = $derived(resolveKind(editor.doc) === 'deck')

  /** why the last name typed was refused (a number input's name is a formula's word) */
  let nameError = $state('')
  const setName = (field: HTMLInputElement) => {
    const name = field.value.trim()
    const problem = number ? inputNameProblem(editor.doc, name, el.id) : undefined
    nameError =
      problem === 'invalid'
        ? t('A name starts with a letter or _ and has only letters, digits and _')
        : problem === 'taken'
          ? t('Another number input is already named “{name}”', { name })
          : ''
    if (problem) field.value = el.fieldName
    else set({ fieldName: name })
  }
  /** a number field's text: empty is none (undefined); anything else must be a number */
  const numberOf = (field: HTMLInputElement): number | undefined | null => {
    const text = field.value.trim()
    if (text === '') return undefined
    const n = Number(text)
    return Number.isFinite(n) ? n : null
  }
  /** min or max: a number, or empty for none */
  const setBound = (key: 'min' | 'max', field: HTMLInputElement) => {
    const v = numberOf(field)
    if (v === null) {
      field.value = el[key] === undefined ? '' : String(el[key])
      return
    }
    editor.updateElements([el.id], (e) => {
      if (e.type !== 'form') return
      if (v === undefined) delete e[key]
      else e[key] = v
    })
  }
</script>

<Popover width={272}>
  {#snippet trigger(open)}
    <button
      type="button"
      data-command="toolbar.form.Form control"
      class="{GHOST_BTN} {open ? 'open' : ''}">{t('Form control')}</button
    >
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
        >{number ? t('Name|number input') : t('Field name')}<input
          class={FIELD}
          value={el.fieldName}
          spellcheck="false"
          onchange={(e) => setName(e.currentTarget)}
        /></label
      >
      {#if nameError}
        <p class="problem" role="status" data-name-problem>{nameError}</p>
      {/if}
      {#if el.control !== 'button'}
        <label
          >{t('Initial value')}
          {#if el.control === 'textarea'}
            <textarea
              class={FIELD}
              rows="4"
              value={el.value}
              onchange={(e) => set({ value: e.currentTarget.value })}></textarea>
          {:else if number}
            <!-- a number; empty counts as 0 -->
            <input
              type="number"
              step="any"
              class="field-number artboard-number"
              value={el.value}
              onchange={(e) => {
                const v = numberOf(e.currentTarget)
                if (v === null) e.currentTarget.value = el.value
                else set({ value: v === undefined ? '' : String(v) })
              }}
            />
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
            class="field-number artboard-number"
            value={el.step}
            onchange={(e) => {
              const step = e.currentTarget.valueAsNumber
              if (Number.isFinite(step) && step > 0) set({ step })
              else e.currentTarget.value = String(el.step)
            }}
          /></label
        >
        <div class="bounds">
          {#each [['min', t('Min|number input')], ['max', t('Max|number input')]] as const as [key, label] (key)}
            <label
              >{label}<input
                type="number"
                step="any"
                class="field-number artboard-number"
                placeholder={t('None')}
                value={el[key] ?? ''}
                onchange={(e) => setBound(key, e.currentTarget)}
              /></label
            >
          {/each}
        </div>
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
<!-- pt in a deck, px elsewhere, as a text box's size (design-slides-more.md) -->
<NumberField
  ariaLabel={t('Font size')}
  command="toolbar.form.Font size"
  value={textLengthShown(el.fontSize, deck)}
  min={textLengthShown(1, deck)}
  unit={textUnit(deck)}
  parse={(text) => parseTextLength(text, deck)}
  width={40}
  onCommit={(size) => set({ fontSize: Math.max(1, textLengthPx(size, deck)) })}
/>
<IconBtn
  label={t('Bold')}
  data-command="toolbar.form.Bold"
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
    command="toolbar.form.Line width"
    value={el.strokeWidth}
    min={0}
    width={32}
    onCommit={(strokeWidth) => set({ strokeWidth })}
  />
  <NumberField
    label={t('Radius')}
    command="toolbar.form.Radius"
    value={el.radius}
    min={0}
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

  .problem {
    margin: 0;
    color: var(--danger);
  }

  .bounds {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 0.5rem;
  }

  .check {
    display: flex;
    align-items: center;
    gap: 0.5rem;
  }

  .field-number {
    width: 100%;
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
