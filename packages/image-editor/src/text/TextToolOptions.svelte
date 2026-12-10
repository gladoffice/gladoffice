<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- The Text tool's options (docs/spec/image-editor.md, Tools › Text: styles on selected
     characters): font, size, bold, italic, underline and colour. They show and change the open
     box's selected characters, else its caret's typing style, else (no box, the active layer a
     text layer) all its characters, else the defaults of the next text. Loaded when the Text
     tool is first chosen. -->
<script lang="ts">
  import ColorDropdown from '@gladoffice/ui/svelte/ColorDropdown.svelte'
  import SliderField from '@gladoffice/ui/svelte/SliderField.svelte'
  import type { EditorState } from '../editor/state.svelte'
  import Icon from '../Icon.svelte'
  import { lateText } from '../late/strings.svelte'
  import { Bold, Italic, Underline } from '../vendor/lucide/late-icons'
  import FontButton from './FontButton.svelte'
  import {
    applyStyle,
    baseStyle,
    fromRuns,
    rangeStyle,
    runsOf,
    type MixedStyle,
    type StylePatch,
  } from './runs'

  import type { TextWarp } from './warp'

  let { ed }: { ed: EditorState } = $props()

  /** the active text layer the options restyle when no box is open */
  const layer = $derived.by(() => {
    void ed.version
    const l = ed.doc.layers[ed.doc.active]
    return !ed.text && l?.text && !l.kind ? l : null
  })
  const shown: MixedStyle = $derived.by(() => {
    if (ed.text && ed.textEdit) return ed.textEdit.shown
    if (layer) {
      void ed.version
      const spec = layer.text!.spec
      return rangeStyle(runsOf(spec), 0, spec.value.length, baseStyle(spec))
    }
    return {
      font: ed.font,
      size: ed.fontSize,
      bold: ed.bold,
      italic: ed.italic,
      underline: ed.underline,
      color: ed.colors.foreground,
    }
  })

  /** the defaults of the next text (and the foreground colour) */
  function setDefaults(patch: StylePatch) {
    if (patch.font !== undefined) ed.font = patch.font
    if (patch.size !== undefined) ed.fontSize = patch.size
    if (patch.bold !== undefined) ed.bold = patch.bold
    if (patch.italic !== undefined) ed.italic = patch.italic
    if (patch.underline !== undefined) ed.underline = patch.underline
    if (patch.color !== undefined) ed.colors.foreground = patch.color
  }
  /**
   * a change: to the box's selection or caret, else the text layer's characters, else the
   * defaults; under way until drawn (a font loads), so a long action waits for it
   */
  let restyling:
    { layer: NonNullable<typeof layer>; patch: StylePatch; turn: Promise<void> } | undefined
  function apply(patch: StylePatch, refocus = false) {
    if (ed.text && ed.textEdit) {
      if (ed.textEdit.apply(patch)) setDefaults(patch)
      // a button takes no change event: the box takes the focus back here
      if (refocus) void import('../editor/text-box').then((box) => box.optionsChanged(ed))
      return
    }
    const target = layer
    if (!target?.text) return setDefaults(patch)
    const continuous = patch.size !== undefined || patch.color !== undefined
    if (continuous && restyling?.layer === target && restyling.turn === ed.queue.lastTurn) {
      Object.assign(restyling.patch, patch)
      return
    }
    const work = ed.enqueue(async () => {
      if (!target.text || !ed.doc.layers.includes(target)) return
      const { textAt, restyleText } = await import('./commit')
      const at = textAt(target)
      await restyleText(ed.ctx, target, () => {
        const runs = applyStyle(runsOf(at), 0, at.value.length, patch)
        return { ...at, ...fromRuns(runs, { ...baseStyle(at), ...patch }) }
      })
    })
    if (!continuous || !ed.queue.lastTurn) return work
    restyling = { layer: target, patch, turn: ed.queue.lastTurn }
    return work.finally(() => {
      if (restyling?.patch === patch) restyling = undefined
    })
  }
  const pressed = (on: boolean | undefined) => (on === undefined ? 'mixed' : on)
  /** Warp Text on the active text layer: its dialog, then one redraw step (Tools › Text: Warp Text) */
  async function warpText() {
    const target = layer
    if (!target?.text) return
    const { default: dialog } = await import('./WarpText.svelte')
    ed.ctx.dialog(dialog, {
      start: target.text.spec.warp ?? null,
      apply: (warp: TextWarp | null) =>
        void ed.enqueue(async () => {
          if (!target.text || !ed.doc.layers.includes(target)) return
          const { textAt, restyleText } = await import('./commit')
          await restyleText(ed.ctx, target, () => {
            const { warp: _, ...at } = textAt(target)
            return warp ? { ...at, warp } : at
          })
        }),
    })
  }
</script>

<FontButton
  value={shown.font ?? ''}
  label={ed.t('font')}
  code={ed.code}
  onPick={(family) => void apply({ font: family }, true)}
/>
<SliderField
  label={ed.t('fontSize')}
  min={4}
  max={1000}
  unit="px"
  value={shown.size ?? ed.fontSize}
  mixed={shown.size === undefined}
  oninput={(size) => void apply({ size })}
  fieldClass="pe-number"
  fieldAttrs={{ 'data-pe-font-size': '' }}
/>
<span class="pe-text-toggles">
  {#each [['bold', Bold, ed.t('bold')], ['italic', Italic, lateText(ed.code, 'textItalic')], ['underline', Underline, lateText(ed.code, 'textUnderline')]] as const as [field, icon, name] (field)}
    <button
      type="button"
      class="pe-text-toggle"
      title={name}
      aria-label={name}
      aria-pressed={pressed(shown[field])}
      onclick={() => void apply({ [field]: shown[field] !== true }, true)}
      data-pe-text-style={field}><Icon {icon} size={16} /></button
    >
  {/each}
</span>
<span class="pe-text-swatch" class:pe-mixed={shown.color === undefined}>
  <ColorDropdown
    label={lateText(ed.code, 'textColor')}
    tip={lateText(ed.code, 'textColor')}
    value={shown.color ?? '#000000'}
    onPick={(hex) => {
      if (hex) void apply({ color: hex })
    }}
    data-pe-text-color=""
  />
</span>
{#if layer}
  <button type="button" class="pe-text-button" onclick={() => void warpText()} data-pe-warp-text
    >{lateText(ed.code, 'warpText')}…</button
  >
{/if}

<style>
  .pe-text-toggles {
    display: inline-flex;
    gap: 2px;
  }
  .pe-text-toggle {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 28px;
    height: 24px;
    padding: 0;
    border: 1px solid transparent;
    border-radius: var(--radius-6, 6px);
    background: none;
    color: inherit;
    cursor: pointer;
  }
  .pe-text-toggle[aria-pressed='true'] {
    border-color: var(--border-strong);
    background: var(--bg-selected);
  }
  .pe-text-toggle[aria-pressed='mixed'] {
    border-color: var(--border);
    border-style: dashed;
  }
  .pe-text-swatch :global(.color-well) {
    width: 28px;
    border-color: var(--border);
    border-radius: var(--radius-6, 6px);
  }
  /* the selected characters have several colours: a striped swatch (over the well's own
     inline colour) */
  .pe-text-swatch.pe-mixed :global(.color-well) {
    background: repeating-linear-gradient(
      45deg,
      var(--text-primary) 0 3px,
      var(--surface) 3px 6px
    ) !important;
  }
</style>
