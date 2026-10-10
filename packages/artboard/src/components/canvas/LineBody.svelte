<!-- SPDX-License-Identifier: Apache-2.0 — From artboard (same author as GladOffice); see NOTICE. -->
<script lang="ts">
  import type { LineCap, LineElement } from '../../types'
  import { connectorSvg } from '../../utils/connectors'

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

{#snippet cap(kind: LineCap, atStart: boolean)}
  {@const dir = atStart ? -1 : 1}
  {@const cx = atStart ? capSize / 2 : w - capSize / 2}
  {@const s = capSize}
  {#if kind === 'arrow'}
    <path
      d="M{cx - dir * s * 0.5},{y - s * 0.5} L{cx + dir * s * 0.5},{y} L{cx - dir * s * 0.5},{y +
        s * 0.5}"
      fill="none"
      stroke={el.stroke}
      stroke-width={sw}
      stroke-linecap="round"
      stroke-linejoin="round"
    />
  {:else if kind === 'triangle'}
    <path
      d="M{cx - dir * s * 0.5},{y - s * 0.45} L{cx + dir * s * 0.5},{y} L{cx - dir * s * 0.5},{y +
        s * 0.45}Z"
      fill={el.stroke}
    />
  {:else if kind === 'circle'}
    <circle {cx} cy={y} r={s * 0.4} fill={el.stroke} />
  {:else if kind === 'square'}
    <rect x={cx - s * 0.4} y={y - s * 0.4} width={s * 0.8} height={s * 0.8} fill={el.stroke} />
  {:else if kind === 'bar'}
    <line
      x1={cx}
      y1={y - s * 0.5}
      x2={cx}
      y2={y + s * 0.5}
      stroke={el.stroke}
      stroke-width={sw}
      stroke-linecap="round"
    />
  {/if}
{/snippet}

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
    {@render cap(el.startCap, true)}
    {@render cap(el.endCap, false)}
  </svg>
{/if}
