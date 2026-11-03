<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { Blend, ExternalLink, Star } from 'lucide'
  import Icon from '../components/ui/Icon.svelte'
  import { t } from '../i18n'
  import StylePictures from './StylePictures.svelte'
  import type { StyleCard, StyleChoice } from './types'

  /**
   * One style in the picker (docs/spec/editors.md, Style card): its pictures, its name and a
   * row of its template count, More like this, the favourite star and Details. A button
   * stretched over the whole card chooses the style; the controls sit above it, each its own
   * tab stop, so no control is inside another.
   */
  let {
    card,
    choice,
    label,
    url,
    favourite,
    current = false,
    count,
    href,
    onPick,
    onFavourite,
    onSimilar,
  }: {
    card: StyleCard
    /** what choosing the card applies */
    choice: StyleChoice
    /** the card's name */
    label: string
    url: (name: string) => string
    favourite: boolean
    current?: boolean
    /** its number of templates (the gallery's Style filter) */
    count?: number
    /** the style's page on the style site (Details); none: no link */
    href?: string
    onPick: (choice: StyleChoice) => void
    onFavourite: () => void
    onSimilar?: (card: StyleCard) => void
  } = $props()

  const control =
    'flex h-6 w-6 shrink-0 cursor-pointer items-center justify-center rounded-md hover:bg-ink-100'
</script>

<div
  class="group relative flex h-full flex-col rounded-xl border bg-surface p-1.5 transition-shadow hover:shadow-md {current
    ? 'border-brand-500 ring-1 ring-brand-500'
    : 'border-ink-100'}"
  data-style-card={card.id}
  role="listitem"
>
  <!-- the whole card chooses the style; the controls below sit above this button -->
  <button
    type="button"
    class="absolute inset-0 cursor-pointer rounded-xl focus-visible:outline-2 focus-visible:outline-brand-500"
    title={t('Choose this style')}
    aria-label={t('Choose the style {name}', { name: label })}
    aria-current={current ? 'true' : undefined}
    onclick={() => onPick(choice)}
    data-style-choose
  ></button>
  <div class="pointer-events-none shrink-0">
    <StylePictures pictures={card.pictures} {url} />
  </div>
  <div
    class="pointer-events-none mt-1 min-w-0 shrink-0 truncate px-0.5 text-xs leading-4 font-semibold text-ink-800"
    title={label}
    data-style-name
  >
    {label}
  </div>
  <div class="relative mt-0.5 flex min-w-0 shrink-0 items-center gap-0.5 self-start" data-style-controls>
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
        class="{control} text-ink-400 hover:text-ink-700"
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
      class="{control} {favourite ? 'text-brand-600' : 'text-ink-400 hover:text-ink-700'}"
      title={favourite ? t('Remove from favorites') : t('Add to favorites')}
      aria-label={favourite ? t('Remove from favorites') : t('Add to favorites')}
      aria-pressed={favourite}
      onclick={onFavourite}
      data-favourite
    >
      <Icon icon={Star} size={14} class={favourite ? 'fill-current' : ''} />
    </button>
    {#if href}
      <a
        {href}
        target="_blank"
        rel="noopener noreferrer"
        class="flex h-6 shrink-0 cursor-pointer items-center gap-0.5 rounded-md px-1 text-[11px] font-medium text-ink-500 hover:bg-ink-100 hover:text-ink-800"
        title={t('Open the style page in a new tab')}
        data-style-details
        >{t('Details')}<Icon icon={ExternalLink} size={11} /></a
      >
    {/if}
  </div>
</div>
