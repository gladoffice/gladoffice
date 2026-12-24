<!-- SPDX-License-Identifier: Apache-2.0 — From the design editor (Apache-2.0, same author as GladOffice); see NOTICE.md. -->
<script lang="ts">
  import { QrCode } from 'lucide'
  import { editor } from '../../store/editorStore.svelte'
  import {
    ICON_WEIGHTS,
    type GeneratedImage,
    type IconWeight,
    type ImageElement,
  } from '../../types'
  import { t } from '../../i18n'
  import { ICON_WEIGHT_LABELS, iconMarkup } from '../../icons/library'
  import { fitsQr, refreshGenerated } from '../../utils/generated'
  import { toast } from '../overlays.svelte'
  import ColorPickerPopover from '../pickers/ColorPickerPopover.svelte'
  import GestureSlider from '../ui/GestureSlider.svelte'
  import Icon from '@gladoffice/ui/svelte/Icon.svelte'
  import Popover from '../ui/Popover.svelte'
  import { isComposing } from '@gladoffice/ui/composing'
  import LazySelect from '@gladoffice/ui/svelte/LazySelect.svelte'

  /** Toolbar for editor-drawn pictures: recolor icons, re-encode QR codes. */
  let { el }: { el: ImageElement } = $props()

  const g = $derived(el.generated!)

  const edit = (patch: Partial<GeneratedImage>, transient = false, id = el.id) =>
    editor.updateElements(
      [id],
      (d) => {
        if (d.type !== 'image' || !d.generated) return
        d.generated = { ...d.generated, ...patch } as GeneratedImage
        refreshGenerated(d)
      },
      { transient },
    )

  const color = (key: 'color' | 'background' | 'accent') => (fill: unknown) => {
    if (typeof fill === 'string') edit({ [key]: fill }, true)
  }

  /** a Phosphor icon in another weight: its geometry is loaded, then one undo step */
  const setWeight = async (weight: IconWeight) => {
    if (g.kind !== 'icon') return
    // the selection can change before the geometry arrives
    const { id } = el
    const geometry = await iconMarkup('phosphor', g.name, weight)
    if (geometry) edit({ weight, ...geometry }, false, id)
  }

  const qrText = $derived(g.kind === 'qr' ? g.text : '')
  /** the QR text being typed (reset when the code's text changes); committed on blur / Enter */
  let draft = $derived(qrText)

  const commit = () => {
    const next = draft.trim()
    if (!fitsQr(next)) toast(t('This text is too long for a QR code'))
    else if (next && next !== qrText) edit({ text: next })
    else draft = qrText
  }
</script>

{#if g.kind === 'icon' && g.library === 'phosphor'}
  <ColorPickerPopover label="Icon color" value={g.color} onChange={color('color')} />
  <LazySelect
    value={g.weight ?? 'regular'}
    options={ICON_WEIGHTS.map((weight) => ({
      value: weight,
      label: t(ICON_WEIGHT_LABELS[weight]),
    }))}
    onchange={(e) => setWeight(e.currentTarget.value as IconWeight)}
    data-icon-weight=""
    data-command="toolbar.generated.Icon weight"
    aria-label={t('Icon weight')}
    title={t('Icon weight')}
    class="icon-weight"
  />
  {#if g.weight === 'duotone'}
    <ColorPickerPopover
      label="Icon accent color"
      value={g.accent ?? g.color}
      onChange={color('accent')}
    />
  {/if}
{:else if g.kind === 'icon'}
  <ColorPickerPopover label="Icon color" value={g.color} onChange={color('color')} />
  <Popover width={220}>
    {#snippet trigger(open)}
      <button
        type="button"
        title={t('Line weight')}
        data-command="toolbar.generated.Line weight"
        class="line-weight {open ? 'open' : ''}"
      >
        {t('Line weight')}
        {g.strokeWidth}
      </button>
    {/snippet}
    {#snippet children()}
      <div class="panel">
        <GestureSlider
          value={g.strokeWidth}
          min={0.5}
          max={4}
          step={0.25}
          label={t('Line weight')}
          command="toolbar.generated.Line weight"
          onChange={(v) => edit({ strokeWidth: v }, true)}
        />
      </div>
    {/snippet}
  </Popover>
{:else}
  <label class="qr">
    <Icon icon={QrCode} size={14} class="qr-icon" />
    <input
      value={draft}
      oninput={(e) => (draft = e.currentTarget.value)}
      aria-label={t('QR code link or text')}
      data-command="toolbar.generated.QR code link or text"
      placeholder={t('QR code link or text')}
      onblur={commit}
      onkeydown={(e) => {
        if (isComposing(e)) return
        if (e.key === 'Enter') e.currentTarget.blur()
        if (e.key === 'Escape') {
          draft = qrText
          e.currentTarget.blur()
        }
      }}
      class="qr-input"
    />
  </label>
  <ColorPickerPopover label="QR color" value={g.color} onChange={color('color')} />
  <ColorPickerPopover label="QR background" value={g.background} onChange={color('background')} />
{/if}

<style>
  /* the LazySelect's trigger (a child component's button) */
  :global(button.icon-weight) {
    flex-shrink: 0;
    font-size: 0.75rem;
    line-height: calc(1 / 0.75);
    font-weight: 600;
    color: var(--color-ink-700);
  }

  .line-weight {
    display: flex;
    height: 2rem;
    flex-shrink: 0;
    align-items: center;
    gap: 0.375rem;
    border-radius: 0.5rem;
    border-style: solid;
    border-width: 1px;
    border-color: var(--color-ink-200);
    padding-inline: 0.625rem;
    font-size: 0.75rem;
    line-height: calc(1 / 0.75);
    font-weight: 600;
    color: var(--color-ink-700);
  }

  @media (hover: hover) {
    .line-weight:hover {
      background-color: var(--color-ink-50);
    }
  }

  .open {
    box-shadow: 0 0 0 2px var(--color-brand-300);
  }

  .panel {
    padding: 0.75rem;
  }

  .qr {
    display: flex;
    height: 2rem;
    flex-shrink: 0;
    align-items: center;
    gap: 0.375rem;
    border-radius: 0.5rem;
    border-style: solid;
    border-width: 1px;
    border-color: var(--color-ink-200);
    padding-inline: 0.5rem;
    font-size: 0.75rem;
    line-height: calc(1 / 0.75);
  }

  .qr:focus-within {
    border-color: var(--color-brand-400);
  }

  .qr :global(.qr-icon) {
    flex-shrink: 0;
    color: var(--color-ink-400);
  }

  .qr-input {
    width: 12rem;
    background-color: transparent;
    color: var(--color-ink-800);
    outline-style: none;
  }
</style>
