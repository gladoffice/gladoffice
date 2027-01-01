<!-- SPDX-License-Identifier: Apache-2.0 — From the design editor (Apache-2.0, same author as GladOffice); see NOTICE.md. -->
<script lang="ts">
  import { trustedHtml } from '@gladoffice/platform/trusted-types'
  import type { LineCap, LineElement } from '../../types'
  import { capPx, connectorSvg, lineCapSvg } from '../../utils/connectors'
  import { drawnGeometry, drawnSvg } from '../../utils/drawn'
  import { compoundBands } from '../../utils/outline'

  let { el }: { el: LineElement } = $props()

  const uid = $props.id()

  const w = $derived(Math.max(el.width, 1))
  const h = $derived(Math.max(el.height, el.strokeWidth + 2))
  const y = $derived(h / 2)
  const sw = $derived(el.strokeWidth)
  const capSize = $derived(Math.max(sw * 3, 10))
  const dash = $derived(
    el.strokeDash
      ? el.strokeDash.values.map((v) => v * el.strokeWidth).join(' ')
      : el.strokeStyle === 'dashed'
        ? `${sw * 3} ${sw * 2.2}`
        : el.strokeStyle === 'dotted'
          ? `${sw * 0.1} ${sw * 2}`
          : el.strokeStyle === 'dash-dot'
            ? `${sw * 3} ${sw * 1.5} ${sw} ${sw * 1.5}`
            : undefined,
  )
  const inset = (cap: LineCap) => (cap === 'none' ? 0 : capSize * 0.55)
  /** a drawn line (utils/drawn.ts) in place of the plain one */
  const drawn = $derived(
    el.strokeKind && sw > 0 && !el.connector
      ? drawnSvg(
          drawnGeometry({
            id: el.id,
            kind: el.strokeKind,
            params: el.strokeParams,
            width: sw,
            d: `M${inset(el.startCap)} ${y}L${w - inset(el.endCap)} ${y}`,
            dash: el.strokeStyle,
            compound: el.strokeCompound,
            rotation: el.rotation,
            passes: el.strokePasses,
          }),
          el.stroke,
        )
      : null,
  )
  /** a compound line: the stroke cut into bands by a mask, as a shape's outline */
  const bands = $derived(!drawn && sw > 0 ? compoundBands(el.strokeCompound) : [])
  const linecap = $derived(!el.strokeDash && el.strokeStyle === 'dotted' ? 'round' : 'butt')
</script>

{#if el.connector}
  <!-- a connector: page px, its ends at the box corners (the box can be 0 high) -->
  <svg
    width={Math.max(el.width, 1)}
    height={Math.max(el.height, 1)}
    style:display="block"
    style:overflow="visible"
    data-connector={el.connector.kind}
  >
    {@html trustedHtml(connectorSvg(el, dash, `${uid}-bands`))}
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
    {#if drawn}
      {@html trustedHtml(drawn)}
    {:else}
      {#if bands.length}
        <mask
          id="{uid}-bands"
          maskUnits="userSpaceOnUse"
          x={-sw}
          y={-sw}
          width={w + 2 * sw}
          height={h + 2 * sw}
        >
          {#each bands as band, i (i)}
            <line
              x1={inset(el.startCap)}
              y1={y}
              x2={w - inset(el.endCap)}
              y2={y}
              stroke={band.keep ? '#fff' : '#000'}
              stroke-width={sw * band.width}
              stroke-linecap={linecap}
            />
          {/each}
        </mask>
      {/if}
      <line
        x1={inset(el.startCap)}
        y1={y}
        x2={w - inset(el.endCap)}
        y2={y}
        stroke={el.stroke}
        stroke-width={sw}
        stroke-dasharray={dash}
        stroke-linecap={linecap}
        mask={bands.length ? `url(#${uid}-bands)` : undefined}
        data-compound={bands.length ? el.strokeCompound : undefined}
      />
    {/if}
    <!-- built from the cap kinds and numbers by lineCapSvg, which strips the colour -->
    {@html trustedHtml(
      lineCapSvg(
        el.startCap,
        0,
        y,
        -1,
        el.startCapSize ? capPx(el.startCapSize.length, sw) : capSize,
        sw,
        el.stroke,
        el.startCapSize ? capPx(el.startCapSize.width, sw) : undefined,
      ) +
        lineCapSvg(
          el.endCap,
          w,
          y,
          1,
          el.endCapSize ? capPx(el.endCapSize.length, sw) : capSize,
          sw,
          el.stroke,
          el.endCapSize ? capPx(el.endCapSize.width, sw) : undefined,
        ),
    )}
  </svg>
{/if}
