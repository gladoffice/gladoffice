<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import '../late/words'
  import ViewTools from '@gladoffice/ui/svelte/ViewTools.svelte'
  import ZoomGroup, { zoomKey } from '@gladoffice/ui/svelte/ZoomGroup.svelte'
  import { MAX_ZOOM, MIN_ZOOM, zoomAbout } from '../view'
  import { choose, zoomBy } from './commands'
  import type { EditorState } from './state.svelte'

  /** the status bar's zoom group and the shared zoom keys, loaded after the editor's first open (docs/spec/image-editor.md, Status bar; Budgets) */
  let { ed }: { ed: EditorState } = $props()

  /** Fit width & height (the fit a picture opens with) or Fit width */
  const fit = (byWidth: boolean) =>
    (ed.view = ed.fit(ed.doc.width, ed.doc.height, ed.vw, ed.vh, byWidth))
  const zoomTo = (zoom: number) => (ed.view = zoomAbout(ed.view, zoom, ed.vw / 2, ed.vh / 2))
  /** what each shared zoom key does (editor/keys.ts runs it) */
  const KEYS = {
    in: () => zoomBy(ed, 1),
    out: () => zoomBy(ed, -1),
    fit: () => fit(false),
    fitWidth: () => fit(true),
    actual: () => zoomTo(1),
  }
  $effect(() => {
    ed.zoomKey = (e) => {
      const key = zoomKey(e)
      return key && KEYS[key]
    }
    return () => (ed.zoomKey = undefined)
  })
</script>

<ZoomGroup
  zoom={ed.view.zoom}
  min={MIN_ZOOM}
  max={MAX_ZOOM}
  labels={{
    zoom: ed.t('zoomTool'),
    zoomOut: ed.t('zoomOut'),
    zoomIn: ed.t('zoomIn'),
    zoomLevel: ed.t('zoomLevel'),
    fitWidth: ed.t('fitWidth'),
    fitPage: ed.t('fitPage'),
  }}
  tip={(label, keys) => ({
    title: keys ? `${label} (${ed.keyHint(keys === '⌘0' ? 'fit' : 'fitWidth')})` : label,
  })}
  onZoomTo={zoomTo}
  onZoomOut={() => zoomBy(ed, -1)}
  onZoomIn={() => zoomBy(ed, 1)}
  onFitWidth={() => fit(true)}
  onFitPage={() => fit(false)}
  class="pe-zoom-group"
  sliderClass="pe-zoom-slider"
  percentClass="pe-num pe-zoom-percent"
  fieldClass="pe-num pe-zoom-percent"
>
  {#snippet before()}
    <!-- the Pixel grid button while Pixel art mode is on, loaded with the mode (Pixel art) -->
    {#if ed.pixel.on}
      {#await import('../pixel/GridButton.svelte') then grid}<grid.default {ed} />{/await}
    {/if}
    <!-- Hand and Zoom, before Zoom out (Look, Status bar; editors.md, View tools) -->
    <ViewTools
      tool={ed.tool === 'hand' ? 'hand' : ed.tool === 'zoomTool' ? 'zoom' : null}
      zoomOut={ed.zoomOut}
      labels={{
        hand: ed.t('hand'),
        zoom: ed.t('zoomToolButton'),
        zoomIn: ed.t('zoomIn'),
        zoomOut: ed.t('zoomOut'),
      }}
      titles={{
        hand: `${ed.t('hand')} (${ed.keyHint('tool:hand')})`,
        zoom: `${ed.t('zoomToolButton')} (${ed.keyHint('tool:zoom')})`,
      }}
      onHand={() => void choose(ed, 'hand')}
      onZoom={() => void choose(ed, 'zoomTool')}
      onZoomMode={(out) => (ed.zoomOut = out)}
      commands={{
        hand: 'image.tool.hand',
        zoomIn: 'image.zoomTool.in',
        zoomOut: 'image.zoomTool.out',
      }}
      buttonClass="pe-view-tool"
    />
  {/snippet}
</ZoomGroup>

<style>
  /* right after the keyboard button, as Present before Zoom out in the design editor */
  :global(.pe-zoom-group) {
    display: flex;
    align-items: center;
    gap: 2px;
    margin-inline-start: -10px;
  }
  :global(.pe-zoom-slider) {
    display: flex;
  }
  /* the view tools are pressed in the kind colour, as the rail's current tool */
  :global(.pe-view-tool[aria-pressed='true']) {
    color: var(--accent);
    background: var(--bg-selected);
  }
  :global(.pe-zoom-percent) {
    width: 48px;
    text-align: center;
  }
  /* a phone: no slider, as in the other editors */
  @media (max-width: 640px) {
    :global(.pe-zoom-slider) {
      display: none;
    }
  }
</style>
