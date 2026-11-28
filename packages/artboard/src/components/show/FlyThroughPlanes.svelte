<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import type { ArtboardDocument } from '../../types'
  import type { PlaneShot } from '../../fly-through/kind'
  import type { FlyThroughStopRef } from '../../fly-through/track'
  import { pageHeight } from '../../utils/pages'
  import { revealPage } from '../../fly-through/reveal'
  import PageRenderer from '../canvas/PageRenderer.svelte'

  /**
   * The slides' contents during a fly-through move (docs/spec/fly-through.md, 2.4): each plane's
   * page in a frame-sized box with its transform, opacity and stacking, over the fly-through. A plane
   * that moves in depth carries its own perspective in its transform.
   */
  let {
    doc,
    stops,
    planes,
    reveal = () => 1,
  }: {
    doc: ArtboardDocument
    stops: readonly FlyThroughStopRef[]
    planes: readonly PlaneShot[]
    /** how much of a stop's revealing content shows, by its stop index (zoom reveal, 11.3) */
    reveal?: (index: number) => number
  } = $props()

  const pageAt = (index: number) => {
    const id = stops[index]?.id
    return doc.pages.find((p) => p.id === id)
  }
</script>

<div class="fly-through-planes" style:width="{doc.width}px" style:height="{doc.height}px">
  {#each planes as plane (plane.index)}
    {@const page = pageAt(plane.index)}
    {#if page}
      <div
        class="fly-through-plane"
        data-fly-through-plane={plane.index}
        style:transform={plane.transform}
        style:opacity={plane.opacity}
        style:z-index={plane.z}
      >
        <PageRenderer
          page={{
            ...revealPage(page, reveal(plane.index)),
            background: 'transparent',
            backgroundImage: undefined,
          }}
          width={doc.width}
          height={pageHeight(doc, page)}
          number={doc.pages.indexOf(page) + 1}
        />
      </div>
    {/if}
  {/each}
</div>

<style>
  .fly-through-planes {
    position: absolute;
    left: 0;
    top: 0;
    overflow: hidden;
    transform-style: preserve-3d;
  }
  .fly-through-plane {
    position: absolute;
    inset: 0;
    transform-origin: 50% 50%;
  }
</style>
