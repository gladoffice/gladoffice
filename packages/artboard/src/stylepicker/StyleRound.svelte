<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { t } from '../i18n'
  import { roundPicture } from './pictures'

  /** The style picker's Not sure?: one round, two pictures */
  let {
    round,
    roundNumber,
    thumb,
    onChoose,
  }: {
    round: { a: string; b: string }
    roundNumber: number
    /** a picture's thumbnail address */
    thumb: (name: string) => string
    onChoose: (side: 'a' | 'b') => void
  } = $props()
</script>

<!-- Not sure?: one round, two pictures -->
<div class="style-round" data-style-round>
  <p class="round-number">
    {t('Round {n}', { n: roundNumber })}
  </p>
  <div class="round-sides">
    {#each ['a', 'b'] as const as side (side)}
      <button
        type="button"
        class="round-side"
        aria-label={side === 'a' ? t('The first image') : t('The second image')}
        onclick={() => onChoose(side)}
        data-round-side={side}
        data-command={side === 'a'
          ? 'stylepicker.round.The first image'
          : 'stylepicker.round.The second image'}
      >
        <span class="round-frame" style:aspect-ratio="3 / 2">
          <img
            crossorigin="anonymous"
            src={thumb(roundPicture(round[side]))}
            alt=""
            class="round-picture"
            style:object-fit="contain"
          />
        </span>
      </button>
    {/each}
  </div>
</div>

<style>
  /* Not sure?: one round, two pictures */
  .style-round {
    display: flex;
    min-height: 0;
    flex: 1;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 1rem;
    padding: 1rem;
  }

  .round-number {
    font-size: 0.75rem;
    line-height: calc(1 / 0.75);
    font-weight: 600;
    color: var(--color-ink-500);
  }

  .round-sides {
    display: grid;
    width: 100%;
    max-width: 48rem;
    grid-template-columns: repeat(1, minmax(0, 1fr));
    gap: 1rem;
  }

  @media (width >= 40rem) {
    .round-sides {
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }
  }

  .round-side {
    overflow: hidden;
    border-radius: 0.75rem;
    border-style: solid;
    border-width: 1px;
    border-color: var(--color-ink-100);
    background-color: var(--color-ink-50);
    transition-property: transform, translate, scale, rotate;
    transition-timing-function: cubic-bezier(0.4, 0, 0.2, 1);
    transition-duration: 150ms;
  }

  .round-side:where(:focus-visible) {
    outline-style: solid;
    outline-width: 2px;
    outline-color: var(--color-brand-500);
  }

  .round-frame,
  .round-picture {
    display: block;
  }

  .round-picture {
    height: 100%;
    width: 100%;
  }

  @media (hover: hover) {
    .round-side:hover {
      scale: 1.01;
      box-shadow:
        0 10px 15px -3px var(--ab-black-10),
        0 4px 6px -4px var(--ab-black-10);
    }
  }
</style>
