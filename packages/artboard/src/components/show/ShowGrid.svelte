<!-- SPDX-License-Identifier: Apache-2.0 — From the design editor (Apache-2.0, same author as GladOffice); see NOTICE.md. -->
<script lang="ts">
  // See All Slides of the show: pick one
  import type { ArtboardDocument } from '../../types'
  import { t } from '../../i18n'
  import { pageHeight } from '../../utils/pages'
  import { pageShot } from '../../fly-through/shot'
  import PageThumbnail from '../canvas/PageThumbnail.svelte'

  let { doc, index, pick }: { doc: ArtboardDocument; index: number; pick: (i: number) => void } =
    $props()
  const cell = $derived(doc.height > doc.width ? 110 : 200)
</script>

<div
  data-show-grid
  role="dialog"
  tabindex="-1"
  aria-label={t('See All Slides')}
  class="artboard-scroll overview"
  style:grid-template-columns="repeat(auto-fill, minmax({cell}px, 1fr))"
  onclick={(e) => e.stopPropagation()}
  onkeydown={(e) => e.stopPropagation()}
>
  {#each doc.pages as p, i (p.id)}
    <button
      type="button"
      aria-label={t('Slide {n} of {count}', { n: i + 1, count: doc.pages.length })}
      aria-current={i === index}
      onclick={() => pick(i)}
      class="thumb"
      class:current={i === index}
      class:hidden-slide={p.hidden}
    >
      <PageThumbnail
        page={p}
        width={doc.width}
        height={pageHeight(doc, p)}
        targetWidth={cell}
        number={i + 1}
        flyThrough={pageShot(doc, p, 'still', true)}
      />
      <span class="thumb-number">{i + 1}</span>
    </button>
  {/each}
</div>

<style>
  .overview {
    position: absolute;
    inset: 0;
    z-index: 10;
    display: grid;
    grid-auto-rows: min-content;
    gap: 1rem;
    overflow-y: auto;
    background-color: color-mix(in oklab, var(--color-scrim) 95%, transparent);
    padding: 2rem;
  }

  .thumb {
    border-radius: 0.25rem;
  }

  .current {
    outline-style: solid;
    outline-width: 2px;
    outline-color: var(--color-brand-400);
  }

  .hidden-slide {
    opacity: 50%;
  }

  .thumb-number {
    margin-top: 0.25rem;
    display: block;
    font-size: 0.75rem;
    line-height: calc(1 / 0.75);
    color: color-mix(in oklab, var(--color-on-scrim) 70%, transparent);
  }
</style>
