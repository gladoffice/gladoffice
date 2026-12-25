<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  /**
   * a website's Desktop / Tablet / Phone, an app's phone sizes and tablet (editors.md); hidden
   * on a phone window, where the top bar has no room and the page's width handle stays
   */
  import { Laptop, Maximize2, Monitor, Smartphone, Tablet } from 'lucide'
  import { typedNumber } from '@gladoffice/platform/digits'
  import { t } from '../../i18n'
  import Icon from '@gladoffice/ui/svelte/Icon.svelte'
  import { preview, type Preset } from './preview.svelte'

  const ICONS = {
    screen: Maximize2,
    desktop: Monitor,
    laptop: Laptop,
    tablet: Tablet,
    phone: Smartphone,
    small: Smartphone,
    large: Smartphone,
  }
  const SIZE: Record<Preset['icon'], number> = {
    screen: 14,
    desktop: 14,
    laptop: 14,
    tablet: 14,
    phone: 14,
    small: 12,
    large: 16,
  }
  /** a button is pressed while the preview is its width */
  const pressed = (p: Preset) => preview.width === p.width

  const AXES = ['width', 'height'] as const
  /** what is typed in a size field; null shows the preview's size */
  let typed = $state<{ axis: 'width' | 'height'; text: string } | null>(null)
  const shown = (axis: 'width' | 'height') =>
    typed?.axis === axis ? typed.text : String(preview[axis] ?? '')
  /** a typed size applies, clamped (preview.set, setHeight); no number restores */
  function apply(axis: 'width' | 'height') {
    if (typed?.axis !== axis) return
    const n = typedNumber(typed.text)
    typed = null
    if (!n) return
    if (axis === 'width') preview.set(n.value)
    else preview.setHeight(n.value)
  }
  const keys = (axis: 'width' | 'height') => (e: KeyboardEvent) => {
    if (e.key === 'Enter') {
      e.preventDefault()
      apply(axis)
    } else if (e.key === 'Escape') {
      e.preventDefault()
      e.stopPropagation()
      typed = null
    }
  }
</script>

<div class="width-switch" role="group" aria-label={t('Preview width')} data-width-switch>
  {#each preview.presets as o (o.icon)}
    {@const w = o.width}
    <button
      type="button"
      aria-pressed={pressed(o)}
      title={t(o.title, { name: t(o.label), width: w, height: o.height })}
      aria-label={t(o.label)}
      data-width={o.icon}
      data-command="responsive.width.{o.label}"
      onclick={() => preview.show(w, o.height)}
      class="width-btn"
      class:pressed={pressed(o)}
    >
      <Icon icon={ICONS[o.icon]} size={SIZE[o.icon]} />
    </button>
  {/each}
  <span class="size">
    {#each AXES as axis (axis)}
      {#if axis === 'height'}<span aria-hidden="true">×</span>{/if}
      <input
        type="text"
        inputmode="numeric"
        class="size-field"
        aria-label={t(axis === 'width' ? 'Preview width' : 'Preview height')}
        title={t(axis === 'width' ? 'Preview width' : 'Preview height')}
        data-command="responsive.size.{axis}"
        data-preview-width={axis === 'width' ? '' : undefined}
        data-preview-height={axis === 'height' ? '' : undefined}
        placeholder="–"
        size="4"
        value={shown(axis)}
        oninput={(e) => (typed = { axis, text: e.currentTarget.value })}
        onkeydown={keys(axis)}
        onblur={() => apply(axis)}
      />
    {/each}
  </span>
</div>

<style>
  .width-switch {
    display: none;
    flex-shrink: 0;
    align-items: center;
    gap: 0.25rem;
    border-radius: 0.5rem;
    background-color: var(--color-ink-100);
    padding-inline: 0.125rem;
  }

  @media (width >= 40rem) {
    .width-switch {
      display: flex;
    }
  }

  .width-btn {
    display: flex;
    height: 1.75rem;
    width: 2rem;
    align-items: center;
    justify-content: center;
    border-radius: 0.375rem;
    color: var(--color-ink-500);
    transition-property:
      color, background-color, border-color, outline-color, text-decoration-color, fill, stroke;
    transition-timing-function: cubic-bezier(0.4, 0, 0.2, 1);
    transition-duration: 150ms;
  }

  .width-btn:focus-visible {
    box-shadow: 0 0 0 2px var(--color-brand-300);
  }

  .pressed {
    background-color: var(--color-surface);
    color: var(--color-ink-900);
    box-shadow:
      0 1px 3px 0 var(--ab-black-10),
      0 1px 2px -1px var(--ab-black-10);
  }

  @media (hover: hover) {
    .width-btn:not(.pressed):hover {
      color: var(--color-ink-800);
    }
  }

  .size {
    display: flex;
    align-items: center;
    padding-inline: 0.25rem;
    font-size: 11px;
    color: var(--color-ink-500);
    font-variant-numeric: tabular-nums;
  }

  /* the numbers alone until hovered or focused (website-app.md, Width preview) */
  .size-field {
    width: 4.5ch;
    height: 1.375rem;
    padding-inline: 0.125rem;
    border: 1px solid transparent;
    border-radius: 0.25rem;
    background: transparent;
    color: inherit;
    font: inherit;
    text-align: center;
    cursor: text;
  }

  .size-field:hover {
    border-color: var(--color-ink-200);
  }

  .size-field:focus {
    border-color: var(--color-brand-400);
    background-color: var(--color-surface);
    color: var(--color-ink-900);
    outline: none;
  }

  .width-btn.pressed:focus-visible {
    box-shadow:
      0 0 0 2px var(--color-brand-300),
      0 1px 3px 0 var(--ab-black-10),
      0 1px 2px -1px var(--ab-black-10);
  }
</style>
