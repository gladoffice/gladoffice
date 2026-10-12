<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- A font field in a Docs dialog (docs/spec/docs-format-dialogs-ui.md): shows the font
     and opens the shared font picker (docs/spec/fonts.md) under it. The picker's search
     box takes focus; a pick or Escape closes it and returns focus to the field, and
     Escape never reaches the dialog. -->
<script lang="ts">
  import { onMount } from 'svelte'
  import type { Lang } from '@gladoffice/i18n'
  import FontPicker from '@gladoffice/fonts/FontPicker.svelte'
  import { translate } from '@gladoffice/docs-core/i18n/locale'
  import { cssFontFamily } from '@gladoffice/docs-core/line-metrics'
  import { isSymbolFontFamily } from '@gladoffice/ui/symbol-fonts'
  import { gladofficeFontLoads, pickerTranslator } from '../renderer/gladoffice-fonts'

  let {
    value,
    label,
    lang,
    placeholder = '',
    disabled = false,
    documentFamilies = () => [],
    onPick,
  }: {
    value: string
    /** the field's accessible name */
    label: string
    lang: Lang
    /** shown while there is no font */
    placeholder?: string
    disabled?: boolean
    /** the document's fonts, read when the picker opens */
    documentFamilies?: () => readonly string[]
    onPick: (family: string) => void
  } = $props()
  const id = $props.id()
  let wrap: HTMLSpanElement
  let button: HTMLButtonElement
  let open = $state(false)
  let families = $state.raw<readonly string[]>([])
  const t = $derived(pickerTranslator((key, params) => translate(lang, key, params)))

  function show() {
    if (disabled) return
    families = documentFamilies()
    open = true
  }
  function close() {
    open = false
    button.focus({ preventScroll: true })
  }
  function keydown(event: KeyboardEvent) {
    if (event.key !== 'Escape' || event.isComposing) return
    event.preventDefault()
    event.stopPropagation()
    close()
  }
  $effect(() => {
    if (disabled) open = false
  })
  onMount(() => {
    const outside = (event: MouseEvent) => {
      if (!wrap.contains(event.target as Node)) open = false
    }
    wrap.ownerDocument.addEventListener('mousedown', outside, true)
    return () => wrap.ownerDocument.removeEventListener('mousedown', outside, true)
  })
</script>

<span class="gs-dd font-field" bind:this={wrap}>
  <button
    bind:this={button}
    type="button"
    role="combobox"
    class="gs-dd-btn"
    {disabled}
    data-value={value}
    aria-haspopup="listbox"
    aria-expanded={open}
    aria-controls={open ? `${id}-picker` : undefined}
    aria-label={label}
    onclick={() => (open ? (open = false) : show())}
    onkeydown={(event) => {
      if (open) return keydown(event)
      if (event.isComposing) return
      if (!['ArrowDown', 'ArrowUp', 'Enter', ' '].includes(event.key)) return
      event.preventDefault()
      event.stopPropagation()
      show()
    }}
  >
    <span
      class="gs-dd-value"
      style:font-family={value && !isSymbolFontFamily(value) ? cssFontFamily(value) : undefined}
      >{value || placeholder}</span
    >
    <span class="gs-dd-caret" aria-hidden="true"
      ><svg width="11" height="11" viewBox="0 0 24 24" fill="none"
        ><path
          d="M5.5 9.25 12 15.75l6.5-6.5"
          stroke="currentColor"
          stroke-width="2.6"
          stroke-linecap="round"
          stroke-linejoin="round"
        /></svg
      ></span
    >
  </button>
  {#if open}
    <!-- the dialogs wrap a field in its <label>: a click on a picker row (not a control)
         would otherwise also click the field and close the picker -->
    <!-- svelte-ignore a11y_no_static_element_interactions, a11y_click_events_have_key_events -->
    <div
      class="gs-dd-pop font-field-pop"
      id={`${id}-picker`}
      onkeydown={keydown}
      onclick={(event) => event.preventDefault()}
    >
      <FontPicker
        {value}
        {t}
        {lang}
        documentFamilies={families}
        loads={gladofficeFontLoads}
        height={240}
        onPick={(family) => {
          close()
          onPick(family)
        }}
      />
    </div>
  {/if}
</span>

<style>
  .font-field-pop {
    width: 280px;
    max-height: none;
    padding: 0;
    overflow: hidden;
  }
</style>
