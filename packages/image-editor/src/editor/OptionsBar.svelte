<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { IS_MAC } from '@gladoffice/i18n'
  import Icon from '@gladoffice/ui/svelte/Icon.svelte'
  import { SlidersHorizontal } from '../vendor/lucide/icons'
  import SliderField from './SliderFieldLazy.svelte'
  import BrushSize from '../tools/BrushSize.svelte'
  import { formatCombo } from '../keys'
  import { startMode } from './commands'
  import type { EditorState } from './state.svelte'

  /** the active tool's options in one row (docs/spec/image-editor.md, Options bar) */
  let { ed }: { ed: EditorState } = $props()

  const brushes = (tool: string) => tool === 'brush' || tool === 'eraser' || tool === 'smudge'
  /** the other built-in tools' options: loaded when one is first chosen, and kept (Budgets) */
  let ToolOptions = $state<typeof import('./ToolOptions.svelte').default>()
  let loading = false
  $effect(() => {
    if (brushes(ed.tool) || ed.handler?.options || loading) return
    loading = true
    void import('./ToolOptions.svelte').then((module) => (ToolOptions = module.default))
  })
  // Brush settings closes with a tool without a brush (Brush options UI)
  $effect(() => {
    if (!brushes(ed.tool)) ed.brushSettings.open = false
  })
  /** the Preset button: with the long-actions chunk, at an idle moment after the first open (Budgets) */
  let PresetButton = $state<typeof import('../brush/PresetButton.svelte').default>()
  $effect(() => {
    if (PresetButton || !brushes(ed.tool)) return
    const load = () =>
      void import('../brush/PresetButton.svelte').then((module) => (PresetButton = module.default))
    if (typeof requestIdleCallback !== 'function') return load()
    const idle = requestIdleCallback(load, { timeout: 2000 })
    return () => cancelIdleCallback(idle)
  })
</script>

<!-- a text box stays open while its options change (Tools › Text) -->
<div
  class="pe-options"
  role="toolbar"
  tabindex="-1"
  aria-label={ed.t(ed.activeDef.name)}
  data-pe-options
  onfocusout={(e) => ed.text && void import('./text-box').then((box) => box.optionsFocusOut(ed, e))}
  onchange={() => ed.text && void import('./text-box').then((box) => box.optionsChanged(ed))}
>
  {#if ed.handler?.options}
    {@const Options = ed.handler.options}
    <Options ctx={ed.ctx} handler={ed.handler} />
  {:else if brushes(ed.tool)}
    <span class="pe-brush-fields">
      {#if PresetButton}<PresetButton {ed} />{:else}<span class="pe-preset-slot"></span>{/if}
      <BrushSize brush={ed.brush} label={ed.t('size')} />
      {#if ed.tool !== 'smudge'}
        <SliderField
          label={ed.t('opacity')}
          min={1}
          max={100}
          unit="%"
          bind:value={ed.brush.opacity}
          fieldClass="pe-number"
          fieldAttrs={{ 'data-pe-opacity': '', title: ed.t('opacityTip') }}
        />
        <SliderField
          label={ed.t('flow')}
          min={1}
          max={100}
          unit="%"
          bind:value={ed.brush.flow}
          fieldClass="pe-number"
          fieldAttrs={{ 'data-pe-flow': '', title: ed.t('flowTip') }}
        />
      {/if}
      <SliderField
        label={ed.t('smoothing')}
        min={0}
        max={90}
        unit="%"
        bind:value={ed.brush.smoothing}
        fieldClass="pe-number"
        fieldAttrs={{ 'data-pe-smoothing': '' }}
      />
      {#if ed.tool === 'smudge'}
        <SliderField
          label={ed.t('strength')}
          min={1}
          max={100}
          unit="%"
          bind:value={ed.brush.strength}
          fieldClass="pe-number"
          fieldAttrs={{ 'data-pe-strength': '' }}
        />
      {/if}
    </span>
    <button
      type="button"
      class="pe-icon-button pe-brush-settings-button"
      aria-label={ed.t('brushSettings')}
      title="{ed.t('brushSettings')} (F5)"
      aria-expanded={ed.brushSettings.open}
      aria-controls={ed.brushPanelId}
      onclick={() => ed.toggleBrushSettings()}
      data-command="image.brushSettings"
      data-pe-brush-settings><Icon icon={SlidersHorizontal} size={16} /></button
    >
  {:else if ToolOptions}
    <ToolOptions {ed} />
  {/if}
  {#if !ed.mode}
    {#each ed.extraOptions as def (def)}
      {@const Extra = def.tool === ed.tool ? ed.extras.get(def) : undefined}
      {#if Extra}<Extra ctx={ed.ctx} handler={ed.handler} text={ed.textBox} />{/if}
    {/each}
    {#each ed.modes as def (def.id)}
      {#if def.tool === ed.tool}
        {@const keys = def.shortcut?.[0]
          ? ` (${formatCombo(def.shortcut[0], IS_MAC, ed.code)})`
          : ''}
        <button
          type="button"
          class="pe-text-button"
          title={`${ed.t(def.name)}${keys}`}
          onclick={() => void startMode(ed, def)}
          data-pe-mode={def.id}
          data-command="image.mode.{def.id}">{ed.t(def.name)}</button
        >
      {/if}
    {/each}
    <!-- what comes after the modes (Move: Transform, a pending frame's Cancel and Apply, its hint) -->
    {#if ToolOptions}<ToolOptions {ed} after />{/if}
  {/if}
</div>

<style>
  /* the Preset button's place until it loads: its width without a name (PresetButton.svelte) */
  .pe-preset-slot {
    width: 64px;
  }
  /* the options bar: one row of a fixed height whatever the tool; it scrolls sideways when narrow */
  .pe-options {
    flex: none;
    display: flex;
    flex-wrap: nowrap;
    align-items: center;
    gap: 12px;
    height: 40px;
    padding: 0 12px;
    overflow-x: auto;
    overflow-y: hidden;
    white-space: nowrap;
    scrollbar-width: thin;
    border-bottom: 1px solid var(--border);
    background: var(--surface-subtle);
  }
  /* on a narrow window the bar scrolls sideways: a pending Cancel and Apply stick to its end
     edge until it is applied */
  .pe-options :global(.pe-pending) {
    position: sticky;
    inset-inline-end: 0;
    z-index: 1;
    display: flex;
    align-items: center;
    gap: 4px;
    background: var(--surface-subtle);
  }
  .pe-options > :global(*),
  .pe-brush-fields > :global(*) {
    flex: none;
  }
  /* Only the fields scroll, leaving Brush settings its own space at the end. */
  .pe-brush-fields {
    display: flex;
    flex-shrink: 1;
    align-items: center;
    gap: inherit;
    overflow-x: auto;
    scrollbar-width: thin;
  }
  .pe-brush-settings-button {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 28px;
    height: 28px;
    margin-inline-start: auto;
    cursor: pointer;
    color: inherit;
    border: 1px solid transparent;
    border-radius: var(--radius-sm);
    background: var(--surface-subtle);
  }
  .pe-brush-settings-button:hover {
    background: var(--bg-hover);
  }
  .pe-brush-settings-button[aria-expanded='true'] {
    background: var(--bg-selected);
  }
  @media (pointer: coarse) {
    .pe-brush-settings-button {
      width: 44px;
      height: 44px;
    }
  }
  @media (pointer: coarse) {
    .pe-options {
      height: 56px;
    }
  }
</style>
