<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import type { Page } from '../../types'
  import PageThumbnail from '../canvas/PageThumbnail.svelte'

  /** Drawn pages to pick from in a menu: a template's pages, suggested layouts, infographics. */
  let {
    head,
    choices,
    onPick,
  }: {
    head: string
    /** `data`: the button's data attributes; `caption`: the name shown under it */
    choices: {
      page: Page
      width: number
      height: number
      name: string
      caption?: boolean
      data?: Record<`data-${string}`, string | number>
    }[]
    onPick: (index: number) => void
  } = $props()

  const THUMB = 128
</script>

<div class="choices">
  <p class="head">{head}</p>
  <div class="grid">
    <!-- not by the page's id: suggested layouts are all the one page -->
    {#each choices as { page, width, height, name, caption, data }, i (i)}
      <button type="button" class="page" title={name} {...data} onclick={() => onPick(i)}>
        <PageThumbnail {page} {width} {height} targetWidth={THUMB} defer />
        {#if caption}<span class="name">{name}</span>{/if}
      </button>
    {/each}
  </div>
</div>

<style>
  .choices {
    padding: 0.5rem;
  }

  .head {
    margin-bottom: 0.375rem;
    font-size: 11px;
    font-weight: 600;
    color: var(--color-ink-500);
  }

  .grid {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 0.5rem;
    max-height: 16rem;
    overflow-y: auto;
  }

  .page {
    cursor: pointer;
    overflow: hidden;
    border-radius: 0.375rem;
    border: 1px solid var(--color-ink-200);
    padding: 0;
  }

  @media (hover: hover) {
    .page:hover {
      border-color: var(--color-brand-300);
    }
  }

  .name {
    display: block;
    padding: 0.25rem;
    font-size: 11px;
    color: var(--color-ink-600);
  }
</style>
