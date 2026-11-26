<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import type { ArtboardDocument } from '../../types'
  import type { StageKind } from '../../types-stage'
  import type { PlaneShot } from '../../stage/kind'
  import type { StageStopRef } from '../../stage/track'
  import { pageHeight } from '../../utils/pages'
  import PageRenderer from '../canvas/PageRenderer.svelte'

  /**
   * The slides' contents during a stage move (docs/spec/slides-stage.md, 2.4): each plane's
   * page in a frame-sized box with its transform, opacity and stacking, over the stage. A road
   * lays its billboards out in perspective (fov 42°).
   */
  let {
    doc,
    stops,
    planes,
    kind,
  }: {
    doc: ArtboardDocument
    stops: readonly StageStopRef[]
    planes: readonly PlaneShot[]
    kind: StageKind
  } = $props()

  const perspective = $derived(
    kind === 'road' ? doc.height / (2 * Math.tan((21 * Math.PI) / 180)) : undefined,
  )
  const pageAt = (index: number) => {
    const id = stops[index]?.id
    return doc.pages.find((p) => p.id === id)
  }
</script>

<div
  class="stage-planes"
  style:width="{doc.width}px"
  style:height="{doc.height}px"
  style:perspective={perspective === undefined ? undefined : `${perspective}px`}
>
  {#each planes as plane (plane.index)}
    {@const page = pageAt(plane.index)}
    {#if page}
      <div
        class="stage-plane"
        data-stage-plane={plane.index}
        style:transform={plane.transform}
        style:opacity={plane.opacity}
        style:z-index={plane.z}
      >
        <PageRenderer
          page={{ ...page, background: 'transparent', backgroundImage: undefined }}
          width={doc.width}
          height={pageHeight(doc, page)}
          number={doc.pages.indexOf(page) + 1}
        />
      </div>
    {/if}
  {/each}
</div>

<style>
  .stage-planes {
    position: absolute;
    left: 0;
    top: 0;
    overflow: hidden;
    transform-style: preserve-3d;
  }
  .stage-plane {
    position: absolute;
    inset: 0;
    transform-origin: 50% 50%;
  }
</style>
