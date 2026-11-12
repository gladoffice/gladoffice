<!-- SPDX-License-Identifier: Apache-2.0 -->
<svelte:options namespace="svg" />

<script module lang="ts">
  import type { BBox } from '../../model/geometry'
  import type { DisplayedBone } from '../../store/editor.svelte'

  /** The cross of an IK target, `arm` long each way from its centre. */
  function cross(centre: { x: number; y: number }, arm: number): string {
    const { x, y } = centre
    return `M${x - arm} ${y}H${x + arm}M${x} ${y - arm}V${y + arm}`
  }

  /** A tapered bone from its pivot to its tip, at most `width` wide (artboard units). */
  function boneShape(bone: DisplayedBone, width: number): string {
    const dx = bone.tip.x - bone.origin.x
    const dy = bone.tip.y - bone.origin.y
    const length = Math.hypot(dx, dy)
    const half = Math.min(length * 0.12, width / 2)
    const ux = dx / length
    const uy = dy / length
    const shoulder = {
      x: bone.origin.x + ux * length * 0.18,
      y: bone.origin.y + uy * length * 0.18,
    }
    const point = (x: number, y: number) => `${x} ${y}`
    return (
      `M${point(bone.origin.x, bone.origin.y)}` +
      `L${point(shoulder.x - uy * half, shoulder.y + ux * half)}` +
      `L${point(bone.tip.x, bone.tip.y)}` +
      `L${point(shoulder.x + uy * half, shoulder.y - ux * half)}Z`
    )
  }
</script>

<script lang="ts">
  /**
   * The bones on the canvas (docs/spec/svg-bones.md, Editing): drawn above the artwork in
   * screen-sized strokes, outside the artwork group, so no export ever contains them. Each
   * part is a hit area the canvas reads through `data-bone-id` and `data-bone-part`. The
   * selected bone's attached parts get a dashed outline, and a zero-length bone that is no
   * IK target a cross, so a stray click with the Bone tool is seen.
   */
  let {
    bones,
    accentIds,
    parts = [],
    zoom,
    coarse = false,
  }: {
    bones: DisplayedBone[]
    /** the selected bone and its IK target */
    accentIds: string[]
    /** the selected bone's attached parts, outlined */
    parts?: { id: string; box: BBox }[]
    zoom: number
    /** a coarse pointer: every hit target is 44 px (docs/spec/svg-editor.md, Look) */
    coarse?: boolean
  } = $props()

  // transparent targets in screen px: joint, tip and IK target r 12, the body a 10 px stroke
  const pointHit = $derived((coarse ? 22 : 12) / zoom)
  const bodyHit = $derived((coarse ? 44 : 10) / zoom)
</script>

<g class="bone-overlay">
  {#each parts as { id, box } (id)}
    <rect
      class="bone-part-highlight"
      x={box.x}
      y={box.y}
      width={box.width}
      height={box.height}
      fill="none"
      pointer-events="none"
      vector-effect="non-scaling-stroke"
      data-part-id={id}
    />
  {/each}
  {#each bones as bone (bone.id)}
    {@const long = Math.hypot(bone.tip.x - bone.origin.x, bone.tip.y - bone.origin.y) > 1e-6}
    <g class={['bone', accentIds.includes(bone.id) && 'is-selected']} data-bone={bone.id}>
      {#if long}
        {@const body = boneShape(bone, 14 / zoom)}
        <g data-bone-id={bone.id} data-bone-part="body">
          <path class="canvas-hit bone-body-hit" d={body} stroke-width={bodyHit} />
          <path class="bone-body" d={body} vector-effect="non-scaling-stroke" />
        </g>
        <circle
          class="canvas-hit bone-tip"
          cx={bone.tip.x}
          cy={bone.tip.y}
          r={pointHit}
          data-bone-id={bone.id}
          data-bone-part="tip"
        />
      {/if}
      {#if bone.ikTarget}
        <g class="bone-target" data-bone-id={bone.id} data-bone-part="joint">
          <circle class="canvas-hit" cx={bone.origin.x} cy={bone.origin.y} r={pointHit} />
          <circle
            cx={bone.origin.x}
            cy={bone.origin.y}
            r={8 / zoom}
            vector-effect="non-scaling-stroke"
          />
          <path d={cross(bone.origin, 12 / zoom)} vector-effect="non-scaling-stroke" />
        </g>
      {:else}
        <g class="bone-joint-target" data-bone-id={bone.id} data-bone-part="joint">
          <circle class="canvas-hit" cx={bone.origin.x} cy={bone.origin.y} r={pointHit} />
          <circle
            class="bone-joint"
            cx={bone.origin.x}
            cy={bone.origin.y}
            r={4.5 / zoom}
            vector-effect="non-scaling-stroke"
          />
          {#if !long}
            <path
              class="bone-pivot-cross"
              d={cross(bone.origin, 10 / zoom)}
              vector-effect="non-scaling-stroke"
            />
          {/if}
        </g>
      {/if}
    </g>
  {/each}
</g>
