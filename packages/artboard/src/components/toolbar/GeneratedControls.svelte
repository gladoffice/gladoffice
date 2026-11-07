<!-- SPDX-License-Identifier: Apache-2.0 — From the design editor (same author as GladOffice); see NOTICE. -->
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
  import { refreshGenerated } from '../../utils/generated'
  import ColorPickerPopover from '../pickers/ColorPickerPopover.svelte'
  import GestureSlider from '../ui/GestureSlider.svelte'
  import Icon from '../ui/Icon.svelte'
  import Popover from '../ui/Popover.svelte'

  /** Toolbar for editor-drawn pictures: recolor icons, re-encode QR codes. */
  let { el }: { el: ImageElement } = $props()

  const g = $derived(el.generated!)

  const edit = (patch: Partial<GeneratedImage>, transient = false) =>
    editor.updateElements(
      [el.id],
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
    const geometry = await iconMarkup('phosphor', g.name, weight)
    if (geometry) edit({ weight, ...geometry })
  }

  const qrText = $derived(g.kind === 'qr' ? g.text : '')
  /** the QR text being typed (reset when the code's text changes); committed on blur / Enter */
  let draft = $derived(qrText)

  const commit = () => {
    const next = draft.trim()
    if (next && next !== qrText) edit({ text: next })
    else draft = qrText
  }
</script>

{#if g.kind === 'icon' && g.library === 'phosphor'}
  <ColorPickerPopover label="Icon color" value={g.color} onChange={color('color')} />
  <select
    value={g.weight ?? 'regular'}
    onchange={(e) => setWeight(e.currentTarget.value as IconWeight)}
    data-icon-weight
    aria-label={t('Icon weight')}
    title={t('Icon weight')}
    class="h-8 shrink-0 rounded-lg border border-ink-200 bg-surface px-2 text-xs font-semibold text-ink-700 outline-none focus:border-brand-400"
  >
    {#each ICON_WEIGHTS as weight (weight)}
      <option value={weight}>{t(ICON_WEIGHT_LABELS[weight])}</option>
    {/each}
  </select>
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
        class="flex h-8 shrink-0 items-center gap-1.5 rounded-lg border border-ink-200 px-2.5 text-xs font-semibold text-ink-700 hover:bg-ink-50 {open
          ? 'ring-2 ring-brand-300'
          : ''}"
      >
        {t('Line weight')}
        {g.strokeWidth}
      </button>
    {/snippet}
    {#snippet children()}
      <div class="p-3">
        <GestureSlider
          value={g.strokeWidth}
          min={0.5}
          max={4}
          step={0.25}
          label={t('Line weight')}
          onChange={(v) => edit({ strokeWidth: v }, true)}
        />
      </div>
    {/snippet}
  </Popover>
{:else}
  <label
    class="flex h-8 shrink-0 items-center gap-1.5 rounded-lg border border-ink-200 px-2 text-xs focus-within:border-brand-400"
  >
    <Icon icon={QrCode} size={14} class="shrink-0 text-ink-400" />
    <input
      value={draft}
      oninput={(e) => (draft = e.currentTarget.value)}
      aria-label={t('QR code link or text')}
      placeholder={t('QR code link or text')}
      onblur={commit}
      onkeydown={(e) => {
        if (e.key === 'Enter') e.currentTarget.blur()
        if (e.key === 'Escape') {
          draft = qrText
          e.currentTarget.blur()
        }
      }}
      class="w-48 bg-transparent text-ink-800 outline-none"
    />
  </label>
  <ColorPickerPopover label="QR color" value={g.color} onChange={color('color')} />
  <ColorPickerPopover label="QR background" value={g.background} onChange={color('background')} />
{/if}
