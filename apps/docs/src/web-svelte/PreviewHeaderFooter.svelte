<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { makeGapHfEl, type HfStripGeom } from '@gladoffice/docs-core/editor/hf-dom'
  import type { HeaderFooter, HfImage } from '@gladoffice/docx-engine'
  let {
    kind,
    value,
    images,
    pageNo,
    pageTotal,
    boxGeom,
    fieldText,
  }: {
    kind: 'header' | 'footer'
    value: HeaderFooter
    images?: HfImage[]
    pageNo: string | number
    pageTotal: number
    boxGeom: HfStripGeom
    fieldText?: (instr: string) => string | null
  } = $props()
  function renderStrip(host: HTMLDivElement, params: Parameters<typeof makeGapHfEl>[0]) {
    function update(next: typeof params) {
      const strip = makeGapHfEl(next)
      // The core owns this otherwise empty host, using the same rich strip
      // renderer as canvas gaps and probes without gap-specific positioning.
      strip.classList.remove('page-gap-hf')
      host.replaceChildren(strip)
    }
    update(params)
    return { update, destroy: () => host.replaceChildren() }
  }
</script>

<div
  style="display: contents"
  use:renderStrip={{ kind, value, images, pageNo, pageTotal, geom: boxGeom, fieldText }}
></div>
