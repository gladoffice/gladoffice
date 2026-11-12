<!-- SPDX-License-Identifier: Apache-2.0 -->
<svelte:options namespace="svg" />

<script module lang="ts">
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
   * part is a hit area the canvas reads through `data-bone-id` and `data-bone-part`.
   */
  let {
    bones,
    accentIds,
    zoom,
  }: {
    bones: DisplayedBone[]
    /** the selected bone and its IK target */
    accentIds: string[]
    zoom: number
  } = $props()
</script>

<g class="bone-overlay">
  {#each bones as bone (bone.id)}
    {@const long = Math.hypot(bone.tip.x - bone.origin.x, bone.tip.y - bone.origin.y) > 1e-6}
    <g class={['bone', accentIds.includes(bone.id) && 'is-selected']} data-bone={bone.id}>
      {#if long}
        <path
          class="bone-body"
          d={boneShape(bone, 14 / zoom)}
          data-bone-id={bone.id}
          data-bone-part="body"
          vector-effect="non-scaling-stroke"
        />
        <circle
          class="bone-tip"
          cx={bone.tip.x}
          cy={bone.tip.y}
          r={5 / zoom}
          data-bone-id={bone.id}
          data-bone-part="tip"
        />
      {/if}
      {#if bone.ikTarget}
        <g class="bone-target" data-bone-id={bone.id} data-bone-part="joint">
          <circle
            cx={bone.origin.x}
            cy={bone.origin.y}
            r={8 / zoom}
            vector-effect="non-scaling-stroke"
          />
          <path d={cross(bone.origin, 12 / zoom)} vector-effect="non-scaling-stroke" />
        </g>
      {:else}
        <circle
          class="bone-joint"
          cx={bone.origin.x}
          cy={bone.origin.y}
          r={4.5 / zoom}
          data-bone-id={bone.id}
          data-bone-part="joint"
          vector-effect="non-scaling-stroke"
        />
      {/if}
    </g>
  {/each}
</g>
