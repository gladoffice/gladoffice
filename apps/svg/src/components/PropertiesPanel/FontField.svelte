<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Properties › Text › Font (docs/spec/svg-editor.md, Text): the family on a button that
     opens the suite's shared font picker (docs/spec/fonts.md), fetched on first open. -->
<script lang="ts">
  import { format, isLang } from '@gladoffice/i18n'
  import { dismissPopover } from '@gladoffice/ui/popover-dismiss'
  import { getEditor } from '../../store/editor.svelte'
  import { firstFamily, loadFontPicker, PICKER_KEYS } from '../../utils/text-fonts'
  import Icon from '../Icon.svelte'

  let {
    value,
    documentFamilies,
    onPick,
  }: {
    /** the text's font-family value */
    value: string
    /** the families the drawing's text names */
    documentFamilies: readonly string[]
    onPick(family: string): void
  } = $props()

  const editor = getEditor()
  const { t } = editor
  const family = $derived(firstFamily(value))
  let open = $state(false)
  let wrap = $state<HTMLDivElement>()
  let button = $state<HTMLButtonElement>()
  let picker = $state<ReturnType<typeof loadFontPicker>>()

  const pickerT = (source: string, params?: Record<string, string | number>) => {
    const key = PICKER_KEYS[source]
    return key ? t(key, params) : format(source, params)
  }

  $effect(() => {
    if (!open) return
    return dismissPopover(
      () => (open = false),
      () => [wrap],
    )
  })

  function close() {
    open = false
    button?.focus()
  }
</script>

<!-- svelte-ignore a11y_no_static_element_interactions -->
<div
  class="font-field"
  bind:this={wrap}
  onkeydown={(event) => {
    // Escape closes the picker only; the selection stays
    if (event.key !== 'Escape' || !open) return
    event.stopPropagation()
    close()
  }}
>
  <button
    bind:this={button}
    type="button"
    class="font-field-button"
    aria-label={t('props.font')}
    title={t('props.font')}
    aria-haspopup="listbox"
    aria-expanded={open}
    onclick={() => {
      picker ??= loadFontPicker()
      open = !open
    }}
  >
    <span class="font-field-name">{family}</span><Icon name="chevronDown" />
  </button>
  {#if open && picker}
    <div class="font-field-drop">
      {#await picker then { default: FontPicker }}
        <FontPicker
          value={family}
          t={pickerT}
          lang={isLang(editor.lang) ? editor.lang : 'en'}
          {documentFamilies}
          height={280}
          onPick={(picked) => {
            close()
            onPick(picked)
          }}
        />
      {:catch}
        <!-- offline before the chunk was cached: nothing to show -->
      {/await}
    </div>
  {/if}
</div>
