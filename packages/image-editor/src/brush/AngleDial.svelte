<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- The Angle dial of Brush settings (docs/spec/image-editor.md, Brush options UI › Angle
     dial): the tip's outline at its angle and roundness; a drag round it sets the angle
     (Shift snaps to 15°); a slider for the keys: arrows 1°, Shift+arrows 15°, Home 0°. With
     Follow stroke on, an arrow shows the stroke's direction the angle turns from. -->
<script lang="ts">
  let {
    angle = $bindable(),
    roundness,
    follows,
    label,
  }: { angle: number; roundness: number; follows: boolean; label: string } = $props()

  /** −180 to 180, whole degrees */
  const wrap = (a: number) => Math.round(((((a + 180) % 360) + 360) % 360) - 180)

  function fromPointer(e: PointerEvent) {
    const box = (e.currentTarget as Element).getBoundingClientRect()
    const a =
      (Math.atan2(e.clientY - box.y - box.height / 2, e.clientX - box.x - box.width / 2) * 180) /
      Math.PI
    angle = wrap(e.shiftKey ? Math.round(a / 15) * 15 : a)
  }

  function onkeydown(e: KeyboardEvent) {
    const by = e.shiftKey ? 15 : 1
    if (e.key === 'ArrowRight' || e.key === 'ArrowUp') angle = wrap(angle + by)
    else if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') angle = wrap(angle - by)
    else if (e.key === 'Home') angle = 0
    else return
    e.preventDefault()
  }
</script>

<span
  class="pe-angle-dial"
  role="slider"
  tabindex="0"
  aria-label={label}
  aria-valuemin={-180}
  aria-valuemax={180}
  aria-valuenow={angle}
  aria-valuetext="{angle}°"
  data-pe-angle-dial
  {onkeydown}
  onpointerdown={(e) => {
    ;(e.currentTarget as Element).setPointerCapture?.(e.pointerId)
    fromPointer(e)
  }}
  onpointermove={(e) => e.buttons && fromPointer(e)}
>
  <svg viewBox="-14 -14 28 28" aria-hidden="true">
    <circle r="13" class="pe-dial-ring" />
    {#if follows}<path d="M -11 0 H 9 M 6 -3 L 9 0 L 6 3" class="pe-dial-way" />{/if}
    <ellipse
      rx="10"
      ry={Math.max(1, (10 * roundness) / 100)}
      transform="rotate({angle})"
      class="pe-dial-tip"
    />
  </svg>
</span>

<style>
  .pe-angle-dial {
    display: inline-flex;
    width: 28px;
    height: 28px;
    cursor: pointer;
    border-radius: 50%;
    touch-action: none;
  }
  svg {
    width: 100%;
    height: 100%;
  }
  .pe-dial-ring {
    fill: var(--surface);
    stroke: var(--border);
  }
  .pe-dial-tip {
    fill: var(--text);
  }
  .pe-dial-way {
    fill: none;
    stroke: var(--text-muted);
    stroke-width: 1.5;
  }
  @media (pointer: coarse) {
    .pe-angle-dial {
      width: 44px;
      height: 44px;
    }
  }
</style>
