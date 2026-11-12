<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { trustedHtml } from '@gladoffice/platform/trusted-types'
  import type { ChartElement } from '../../types'
  import { chartRendererLoaded, chartSvgNow, loadChartRenderer } from '../../chart/render'

  /**
   * A chart (docs/spec/editors.md, Charts), drawn by the PowerPoint chart layout once it
   * has loaded; a light frame stands in until then.
   */
  let { el }: { el: ChartElement } = $props()

  // exports load the renderer first (withRenderedPage): then the chart draws at once
  let ready = $state(chartRendererLoaded())
  $effect(() => {
    if (!ready) void loadChartRenderer().then(() => (ready = true))
  })
  // the SVG is sized to the box; the store hands a new chart object on every edit
  const svg = $derived(ready ? chartSvgNow(el) : null)
</script>

<div class="artboard-chart" style:width="100%" style:height="100%" data-chart>
  {#if svg}
    <!-- built from the chart's data by our own SVG writer, which escapes every text -->
    {@html trustedHtml(svg)}
  {/if}
</div>
