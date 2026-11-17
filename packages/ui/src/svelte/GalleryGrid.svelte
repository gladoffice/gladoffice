<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import type { Snippet } from 'svelte'
  import { inView } from '../in-view'

  /**
   * The gallery frame's card grid (docs/spec/gallery-frame.md, The frame): 2 columns, 3 from
   * 40rem, 4 from 80rem; with `minCard` (px) as many columns as cards of that width fit.
   * While `hasMore`, a sentinel after the grid calls `more` as it comes within 800px of the
   * viewport (and again while it stays there), so the DOM never holds the whole list.
   */
  let {
    children,
    hasMore = false,
    more,
    minCard,
  }: {
    /** the cards */
    children: Snippet
    /** whether `more` has another page to add */
    hasMore?: boolean
    /** add the next page */
    more?: () => void
    /** the smallest card width in px, for denser columns */
    minCard?: number
  } = $props()
</script>

<div
  class="card-grid"
  class:dense={minCard !== undefined}
  style:--gallery-min-card={minCard === undefined ? undefined : `${minCard}px`}
  data-gallery-grid
>
  {@render children()}
</div>
{#if hasMore && more}
  <!-- grows the grid as the user scrolls: the DOM never holds thousands of cards -->
  <div
    {@attach inView(() => more?.(), { rootMargin: '800px', repeat: true })}
    class="more"
    aria-hidden="true"
  ></div>
{/if}

<style>
  .card-grid {
    margin-top: 0.75rem;
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    align-items: flex-start;
    gap: 1rem;
  }

  @media (width >= 40rem) {
    .card-grid {
      grid-template-columns: repeat(3, minmax(0, 1fr));
    }
  }

  @media (width >= 80rem) {
    .card-grid {
      grid-template-columns: repeat(4, minmax(0, 1fr));
    }
  }

  .card-grid.dense {
    grid-template-columns: repeat(auto-fill, minmax(min(var(--gallery-min-card), 100%), 1fr));
  }

  .more {
    height: 2.5rem;
  }
</style>
