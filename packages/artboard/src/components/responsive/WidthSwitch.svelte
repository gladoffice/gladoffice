<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  /**
   * a website's Desktop / Tablet / Phone, an app's phone sizes and tablet (editors.md); hidden
   * on a phone window, where the top bar has no room and the page's width handle stays
   */
  import { Laptop, Monitor, Smartphone, Tablet } from 'lucide'
  import { t } from '../../i18n'
  import Icon from '../ui/Icon.svelte'
  import { preview, type Preset } from './preview.svelte'

  const ICONS = {
    desktop: Monitor,
    laptop: Laptop,
    tablet: Tablet,
    phone: Smartphone,
    small: Smartphone,
    large: Smartphone,
  }
  const SIZE: Record<Preset['icon'], number> = {
    desktop: 14,
    laptop: 14,
    tablet: 14,
    phone: 14,
    small: 12,
    large: 16,
  }
  /** a button is pressed while the preview is its width */
  const pressed = (p: Preset) => preview.width === p.width
</script>

<div
  class="hidden shrink-0 items-center gap-1 rounded-lg bg-ink-100 p-0.5 sm:flex"
  role="group"
  aria-label={t('Preview width')}
  data-width-switch
>
  {#each preview.presets as o (o.width)}
    {@const w = o.width}
    <button
      type="button"
      aria-pressed={pressed(o)}
      title={t(o.title, { name: t(o.label), width: w, height: o.height })}
      aria-label={t(o.label)}
      data-width={o.icon}
      onclick={() => preview.show(w, o.height)}
      class="flex h-7 w-8 items-center justify-center rounded-md transition-colors focus-visible:ring-2 focus-visible:ring-brand-300 {pressed(
        o,
      )
        ? 'bg-surface text-ink-900 shadow-sm'
        : 'text-ink-500 hover:text-ink-800'}"
    >
      <Icon icon={ICONS[o.icon]} size={SIZE[o.icon]} />
    </button>
  {/each}
  <span class="px-1.5 text-[11px] tabular-nums text-ink-500"
    ><span data-preview-width>{preview.width}</span>{#if preview.height}&nbsp;×&nbsp;<span
        data-preview-height>{preview.height}</span
      >{/if}</span
  >
</div>
