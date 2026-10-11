<!-- SPDX-License-Identifier: Apache-2.0 — From artboard (same author as GladOffice); see NOTICE. -->
<script lang="ts">
  import type { LineCap, LineElement } from '../../types'
  import { connectorSvg, lineCapSvg } from '../../utils/connectors'

  let { el }: { el: LineElement } = $props()

  const w = $derived(Math.max(el.width, 1))
  const h = $derived(Math.max(el.height, el.strokeWidth + 2))
  const y = $derived(h / 2)
  const sw = $derived(el.strokeWidth)
  const capSize = $derived(Math.max(sw * 3, 10))
  const dash = $derived(
    el.strokeStyle === 'dashed'
      ? `${sw * 3} ${sw * 2.2}`
      : el.strokeStyle === 'dotted'
        ? `${sw * 0.1} ${sw * 2}`
        : el.strokeStyle === 'dash-dot'
          ? `${sw * 3} ${sw * 1.5} ${sw} ${sw * 1.5}`
          : undefined,
  )
  const inset = (cap: LineCap) => (cap === 'none' ? 0 : capSize * 0.55)
</script>

{#if el.connector}
  <!-- a connector: page px, its ends at the box corners (the box can be 0 high) -->
  <svg
    width={el.width}
    height={el.height}
    style:display="block"
    style:overflow="visible"
    data-connector={el.connector.kind}
  >
    {@html connectorSvg(el, dash)}
  </svg>
{:else}
  <svg
    viewBox="0 0 {w} {h}"
    preserveAspectRatio="none"
    style:width="100%"
    style:height="100%"
    style:display="block"
    style:overflow="visible"
  >
    <line
      x1={inset(el.startCap)}
      y1={y}
      x2={w - inset(el.endCap)}
      y2={y}
      stroke={el.stroke}
      stroke-width={sw}
      stroke-dasharray={dash}
      stroke-linecap={el.strokeStyle === 'dotted' ? 'round' : 'butt'}
    />
    <!-- built from the cap kinds and numbers by lineCapSvg, which strips the colour -->
    {@html lineCapSvg(el.startCap, 0, y, -1, capSize, sw, el.stroke) +
      lineCapSvg(el.endCap, w, y, 1, capSize, sw, el.stroke)}
  </svg>
{/if}
