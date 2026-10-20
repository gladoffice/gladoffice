<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { Blend, Star } from 'lucide'
  import Icon from '../components/ui/Icon.svelte'
  import { t } from '../i18n'
  import type { ArtboardDocument } from '../types'
  import type { StylePreviewService } from './previews'
  import StylePictures from './StylePictures.svelte'
  import StylePreview from './StylePreview.svelte'
  import type { StyleCard, StyleChoice } from './types'

  /**
   * One style in the picker: the user's page in that style (in the editors), its pictures
   * (each with a magnifier), its name, a favourite star and More like this. The card
   * itself chooses the style.
   */
  let {
    card,
    choice,
    label,
    width,
    url,
    preview,
    favourite,
    current = false,
    tuned,
    count,
    onPick,
    onFavourite,
    onSimilar,
    onHover,
    onZoom,
  }: {
    card: StyleCard
    /** what choosing the card applies (a tuned favourite carries its items) */
    choice: StyleChoice
    /** the card's name (a favourite may have its own) */
    label: string
    /** px */
    width: number
    url: (name: string) => string
    /** the page the card shows in its style */
    preview?: { doc: ArtboardDocument; page: number; previews: StylePreviewService }
    favourite: boolean
    current?: boolean
    /** a tuned favourite: its tuned options, the Tuned badge's tooltip */
    tuned?: string
    /** its number of templates (the gallery's Style filter) */
    count?: number
    onPick: (choice: StyleChoice) => void
    onFavourite: () => void
    onSimilar?: (card: StyleCard) => void
    onHover?: (card: StyleCard | null, box?: DOMRect) => void
    /** a picture's magnifier: the lightbox at that picture */
    onZoom?: (index: number) => void
  } = $props()

  /** the inner width, inside the card's padding and border */
  const inner = $derived(Math.max(0, width - 14))
  let hoverTimer: ReturnType<typeof setTimeout> | undefined
  let cardBox = $state<HTMLDivElement>()

  function enter(event: PointerEvent) {
    // a mouse on a window wide enough to show the larger preview beside the card
    if (!onHover || event.pointerType !== 'mouse' || window.innerWidth < 640) return
    clearTimeout(hoverTimer)
    const box = cardBox?.getBoundingClientRect()
    hoverTimer = setTimeout(() => onHover?.(card, box), 350)
  }
  function leave() {
    clearTimeout(hoverTimer)
    onHover?.(null)
  }
</script>

<div
  bind:this={cardBox}
  class="group flex h-full flex-col rounded-xl border bg-surface p-1.5 transition-shadow hover:shadow-md {current
    ? 'border-brand-500 ring-1 ring-brand-500'
    : 'border-ink-100'}"
  data-style-card={card.id}
  role="listitem"
>
  {#if preview}
    <button
      type="button"
      class="shrink-0 overflow-hidden rounded-lg text-left focus-visible:outline-2 focus-visible:outline-brand-500"
      aria-label={label}
      aria-current={current ? 'true' : undefined}
      onclick={() => onPick(choice)}
      onpointerenter={enter}
      onpointerleave={leave}
    >
      <div class="overflow-hidden rounded-md border border-ink-100">
        <StylePreview
          doc={preview.doc}
          page={preview.page}
          style={{ id: choice.id, ...(choice.items ? { items: choice.items } : {}) }}
          previews={preview.previews}
          width={inner}
        />
      </div>
    </button>
  {/if}
  <!-- the pictures choose the style too; their magnifiers sit above the choosing button -->
  <div class="relative shrink-0 {preview ? 'mt-1' : ''}">
    <button
      type="button"
      class="absolute inset-0 rounded-md focus-visible:outline-2 focus-visible:outline-brand-500"
      aria-label={label}
      aria-current={current && !preview ? 'true' : undefined}
      tabindex={preview ? -1 : undefined}
      aria-hidden={preview ? 'true' : undefined}
      onclick={() => onPick(choice)}
      onpointerenter={enter}
      onpointerleave={leave}
    ></button>
    <StylePictures pictures={card.pictures} {url} {onZoom} />
  </div>
  <div class="mt-1 flex min-w-0 items-center gap-0.5">
    <p class="min-w-0 flex-1 truncate px-0.5 text-xs font-semibold text-ink-800" title={label}>
      {label}
    </p>
    {#if count !== undefined}
      <span
        class="shrink-0 px-0.5 text-[11px] text-ink-400 tabular-nums"
        title={t('{count} templates', { count })}
        data-template-count>{count}</span
      >
    {/if}
    {#if tuned}
      <span
        class="shrink-0 rounded bg-brand-50 px-1 py-px text-[10px] font-semibold text-brand-700"
        title={tuned}
        data-tuned-badge>{t('Tuned')}</span
      >
    {/if}
    {#if onSimilar}
      <button
        type="button"
        class="flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-ink-400 hover:bg-ink-100 hover:text-ink-700"
        title={t('More like this')}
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
</div>
