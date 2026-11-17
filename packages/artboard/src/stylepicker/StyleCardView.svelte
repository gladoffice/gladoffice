<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { Blend, ExternalLink, Star } from 'lucide'
  import Icon from '@gladoffice/ui/svelte/Icon.svelte'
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
</script>

<div class="style-card" class:current data-style-card={card.id} role="listitem">
  <!-- the whole card chooses the style; the controls below sit above this button -->
  <button
    type="button"
    class="style-choose"
    title={t('Choose this style')}
    aria-label={t('Choose the style {name}', { name: label })}
    aria-current={current ? 'true' : undefined}
    onclick={() => onPick(choice)}
    data-style-choose
  ></button>
  <div class="pictures">
    <StylePictures pictures={card.pictures} {url} />
  </div>
  <div class="style-name" title={label} data-style-name>
    {label}
  </div>
  <div class="style-controls" data-style-controls>
    {#if count !== undefined}
      <span class="template-count" title={t('{count} templates', { count })} data-template-count
        >{count}</span
      >
    {/if}
    {#if onSimilar}
      <button
        type="button"
        class="control"
        title={t('More styles like this')}
        aria-label={t('More like {name}', { name: label })}
        onclick={() => onSimilar?.(card)}
        data-similar
        data-command="stylepicker.card.More styles like this"
      >
        <Icon icon={Blend} size={14} />
      </button>
    {/if}
    <button
      type="button"
      class="control"
      class:favourite
      title={favourite ? t('Remove from favorites') : t('Add to favorites')}
      aria-label={favourite ? t('Remove from favorites') : t('Add to favorites')}
      aria-pressed={favourite}
      onclick={onFavourite}
      data-favourite
    >
      <Icon icon={Star} size={14} class="star" />
    </button>
    {#if href}
      <a
        {href}
        target="_blank"
        rel="noopener noreferrer"
        class="style-details"
        title={t('Open the style page in a new tab')}
        data-style-details>{t('Details')}<Icon icon={ExternalLink} size={11} /></a
      >
    {/if}
  </div>
</div>

<style>
  .style-card {
    position: relative;
    display: flex;
    height: 100%;
    flex-direction: column;
    border-radius: 0.75rem;
    border-style: solid;
    border-width: 1px;
    border-color: var(--color-ink-100);
    background-color: var(--color-surface);
    padding: 0.375rem;
    transition-property: box-shadow;
    transition-timing-function: cubic-bezier(0.4, 0, 0.2, 1);
    transition-duration: 150ms;
  }

  .style-card.current {
    border-color: var(--color-brand-500);
    box-shadow: 0 0 0 1px var(--color-brand-500);
  }

  @media (hover: hover) {
    .style-card:hover {
      box-shadow:
        0 4px 6px -1px var(--ab-black-10),
        0 2px 4px -2px var(--ab-black-10);
    }

    .style-card.current:hover {
      box-shadow:
        0 0 0 1px var(--color-brand-500),
        0 4px 6px -1px var(--ab-black-10),
        0 2px 4px -2px var(--ab-black-10);
    }
  }

  .style-choose {
    position: absolute;
    inset: 0;
    cursor: pointer;
    border-radius: 0.75rem;
  }

  .style-choose:where(:focus-visible) {
    outline-style: solid;
    outline-width: 2px;
    outline-color: var(--color-brand-500);
  }

  .pictures {
    pointer-events: none;
    flex-shrink: 0;
  }

  .style-name {
    pointer-events: none;
    margin-top: 0.25rem;
    min-width: 0;
    flex-shrink: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    padding-inline: 0.125rem;
    font-size: 0.75rem;
    line-height: 1rem;
    font-weight: 600;
    color: var(--color-ink-800);
  }

  .style-controls {
    position: relative;
    margin-top: 0.125rem;
    display: flex;
    min-width: 0;
    flex-shrink: 0;
    align-items: center;
    gap: 0.125rem;
    align-self: flex-start;
  }

  .template-count {
    flex-shrink: 0;
    padding-inline: 0.125rem;
    font-size: 11px;
    color: var(--color-ink-400);
    font-variant-numeric: tabular-nums;
  }

  .control {
    display: flex;
    height: 1.5rem;
    width: 1.5rem;
    flex-shrink: 0;
    cursor: pointer;
    align-items: center;
    justify-content: center;
    border-radius: 0.375rem;
    color: var(--color-ink-400);
  }

  .control.favourite {
    color: var(--color-brand-600);
  }

  .control.favourite :global(.star) {
    fill: currentcolor;
  }

  .style-details {
    display: flex;
    height: 1.5rem;
    flex-shrink: 0;
    cursor: pointer;
    align-items: center;
    gap: 0.125rem;
    border-radius: 0.375rem;
    padding-inline: 0.25rem;
    font-size: 11px;
    font-weight: 500;
    color: var(--color-ink-500);
  }

  @media (hover: hover) {
    .control:hover {
      background-color: var(--color-ink-100);
    }

    .control:not(.favourite):hover {
      color: var(--color-ink-700);
    }

    .style-details:hover {
      color: var(--color-ink-800);
      background-color: var(--color-ink-100);
    }
  }
</style>
