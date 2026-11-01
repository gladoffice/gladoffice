<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { Blend, Copy, Star } from 'lucide'
  import Icon from '../components/ui/Icon.svelte'
  import { t } from '../i18n'
  import StylePictures from './StylePictures.svelte'
  import type { StyleCard, StyleChoice } from './types'

  /**
   * One style in the picker: its pictures (each with a magnifier), its name, a favourite
   * star, More styles like this and Copy prompt. The card itself chooses the style.
   */
  let {
    card,
    choice,
    label,
    url,
    favourite,
    current = false,
    count,
    onPick,
    onFavourite,
    onSimilar,
    onZoom,
    onCopy,
    copying = false,
    describedBy,
  }: {
    /** the id of the description shown for this card, if any */
    describedBy?: string
    onCopy: () => void
    copying?: boolean
    card: StyleCard
    /** what choosing the card applies */
    choice: StyleChoice
    /** the card's name (a favourite may have its own) */
    label: string
    url: (name: string) => string
    favourite: boolean
    current?: boolean
    /** its number of templates (the gallery's Style filter) */
    count?: number
    onPick: (choice: StyleChoice) => void
    onFavourite: () => void
    onSimilar?: (card: StyleCard) => void
    /** a picture's magnifier: the lightbox at that picture */
    onZoom?: (index: number) => void
  } = $props()
</script>

<div
  class="group flex h-full flex-col rounded-xl border bg-surface p-1.5 transition-shadow hover:shadow-md {current
    ? 'border-brand-500 ring-1 ring-brand-500'
    : 'border-ink-100'}"
  data-style-card={card.id}
  role="listitem"
>
  <!-- the pictures choose the style too; their magnifiers sit above the choosing button -->
  <div class="relative shrink-0">
    <button
      type="button"
      class="absolute inset-0 rounded-md focus-visible:outline-2 focus-visible:outline-brand-500"
      aria-label={label}
      aria-current={current ? 'true' : undefined}
      aria-describedby={describedBy}
      onclick={() => onPick(choice)}
    ></button>
    <StylePictures pictures={card.pictures} {url} {onZoom} />
  </div>
  <div class="mt-1 flex min-w-0 items-center gap-0.5">
    <span class="min-w-0 flex-1 truncate px-0.5 text-xs font-semibold text-ink-800" title={label}>
      {label}
    </span>
    {#if count !== undefined}
      <span
        class="shrink-0 px-0.5 text-[11px] text-ink-400 tabular-nums"
        title={t('{count} templates', { count })}
        data-template-count>{count}</span
      >
    {/if}
    {#if onSimilar}
      <button
        type="button"
        class="flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-ink-400 hover:bg-ink-100 hover:text-ink-700"
        title={t('More styles like this')}
        aria-label={t('More like {name}', { name: label })}
        onclick={() => onSimilar?.(card)}
        data-similar
      >
        <Icon icon={Blend} size={14} />
      </button>
    {/if}
    <button
      type="button"
      class="flex h-6 w-6 shrink-0 items-center justify-center rounded-md hover:bg-ink-100 {favourite
        ? 'text-brand-600'
        : 'text-ink-400 hover:text-ink-700'}"
      title={favourite ? t('Remove from favorites') : t('Add to favorites')}
      aria-label={favourite ? t('Remove from favorites') : t('Add to favorites')}
      aria-pressed={favourite}
      onclick={onFavourite}
      data-favourite
    >
      <Icon icon={Star} size={14} class={favourite ? 'fill-current' : ''} />
    </button>
  </div>
  <button
    type="button"
    class="mt-1 flex items-center justify-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-ink-600 hover:bg-ink-100 disabled:opacity-50"
    onclick={onCopy}
    disabled={copying}
  >
    <Icon icon={Copy} size={12} />{t('Copy prompt')}
  </button>
</div>
