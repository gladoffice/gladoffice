<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- A histogram for the Levels and Threshold dialogs (docs/spec/picture-editor.md, More
     adjustments): 256 columns, and vertical lines at `marks` (e.g. Threshold's level). -->
<script lang="ts">
  let { bins, marks = [] }: { bins: ArrayLike<number>; marks?: readonly number[] } = $props()

  const WIDTH = 256
  const HEIGHT = 96
  let canvas = $state<HTMLCanvasElement>()

  /** a theme token's colour, for the canvas */
  const token = (name: string, fallback: string) => getComputedStyle(canvas!).getPropertyValue(name).trim() || fallback

  $effect(() => {
    const c = canvas?.getContext('2d')
    if (!c) return
    const scale = window.devicePixelRatio || 1
    canvas!.width = WIDTH * scale
    canvas!.height = HEIGHT * scale
    c.setTransform(scale, 0, 0, scale, 0, 0)
    c.clearRect(0, 0, WIDTH, HEIGHT)
    let top = 1
    for (let v = 0; v < 256; v++) top = Math.max(top, bins[v] ?? 0)
    c.fillStyle = token('--border-strong', 'gray')
    for (let v = 0; v < 256; v++) {
      const h = ((bins[v] ?? 0) / top) * HEIGHT
      c.fillRect(v, HEIGHT - h, 1, h)
    }
    c.fillStyle = token('--color-text-primary', 'black')
    for (const x of marks) c.fillRect(Math.round(x), 0, 1, HEIGHT)
  })
</script>

<canvas class="pe-histogram" bind:this={canvas} width={WIDTH} height={HEIGHT} data-pe-histogram></canvas>

<style>
  .pe-histogram {
    width: 256px;
    height: 96px;
    border: 1px solid var(--border);
    background: var(--surface);
    box-sizing: content-box;
  }
</style>
