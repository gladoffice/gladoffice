<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Insert › SmartArt's layouts (docs/spec/smartart.md, Element and editor; Editing in Docs):
     each a thumbnail of its sample drawn by our layout, shared by Slides, the design editors
     and Docs. Names are Office's in English, passed through the host's `label`. -->
<script lang="ts">
  import {
    curveAsBand,
    DIAGRAM_LAYOUT_NAMES,
    diagramDrawing,
    sampleDiagram,
    shapeOutline,
    type DiagramLayout,
    type DrawnShape,
  } from '@gladoffice/diagram-core'

  let {
    label,
    onpick,
    commandPrefix,
    layouts,
    disabled = false,
    buttonClass = '',
  }: {
    label: (english: string) => string
    onpick: (layout: DiagramLayout) => void
    /** `data-command` of a layout's button is `<commandPrefix>.<layout>` */
    commandPrefix: string
    layouts: readonly DiagramLayout[]
    disabled?: boolean
    buttonClass?: string
  } = $props()

  const W = 72
  const H = 48
  // the samples' text would be unreadable at this size: shapes only
  const thumbs = $derived(
    layouts.map((id) => ({
      id,
      shapes: diagramDrawing(sampleDiagram(id, ''), W, H)
        .filter((s) => !s.texts || s.fillHex)
        .map((s) => curveAsBand(s)),
    })),
  )

  const points = (s: DrawnShape, outline: [number, number][]) =>
    outline.map(([x, y]) => `${s.xPx + x * s.wPx},${s.yPx + y * s.hPx}`).join(' ')
  const turn = (s: DrawnShape) =>
    s.rotDeg ? `rotate(${s.rotDeg} ${s.xPx + s.wPx / 2} ${s.yPx + s.hPx / 2})` : undefined
  const fill = (s: DrawnShape) => (s.fillHex ? `#${s.fillHex}` : 'none')
</script>

<div class="diagram-layouts" data-insert-smartart>
  {#each thumbs as thumb (thumb.id)}
    <button
      type="button"
      class="diagram-layout {buttonClass}"
      data-smartart={thumb.id}
      data-command="{commandPrefix}.{thumb.id}"
      {disabled}
      onclick={() => onpick(thumb.id)}
    >
      <svg width={W} height={H} viewBox="0 0 {W} {H}" aria-hidden="true">
        {#each thumb.shapes as s, i (i)}
          {@const outline = shapeOutline(s)}
          {#if s.prst === 'line'}
            <line
              x1={s.flipH ? s.xPx + s.wPx : s.xPx}
              y1={s.yPx}
              x2={s.flipH ? s.xPx : s.xPx + s.wPx}
              y2={s.yPx + s.hPx}
              stroke="#{s.lnHex}"
              stroke-width="1"
            />
          {:else if outline}
            <polygon
              points={points(s, outline)}
              fill={fill(s)}
              fill-opacity={s.fillAlpha}
              transform={turn(s)}
            />
          {:else if s.prst === 'ellipse'}
            <ellipse
              cx={s.xPx + s.wPx / 2}
              cy={s.yPx + s.hPx / 2}
              rx={s.wPx / 2}
              ry={s.hPx / 2}
              fill={fill(s)}
              fill-opacity={s.fillAlpha}
            />
          {:else}
            <rect
              x={s.xPx}
              y={s.yPx}
              width={s.wPx}
              height={s.hPx}
              rx={s.prst === 'roundRect'
                ? Math.min(s.wPx, s.hPx) * 0.12
                : s.prst === 'flowChartTerminator'
                  ? s.hPx / 2
                  : 0}
              fill={fill(s)}
              fill-opacity={s.fillAlpha}
              transform={turn(s)}
            />
          {/if}
        {/each}
      </svg>
      <span>{label(DIAGRAM_LAYOUT_NAMES[thumb.id])}</span>
    </button>
  {/each}
</div>

<style>
  .diagram-layouts {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 0.5rem;
  }
  .diagram-layout {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 4px;
    padding: 6px 4px;
    border: 0;
    background: none;
    border-radius: var(--radius-sm);
    font-size: 12px;
    line-height: 1.2;
    text-align: center;
    color: var(--text);
    cursor: pointer;
  }
  .diagram-layout:hover:not(:disabled) {
    background: var(--hover);
  }
  .diagram-layout:disabled {
    opacity: var(--disabled-opacity);
  }
</style>
