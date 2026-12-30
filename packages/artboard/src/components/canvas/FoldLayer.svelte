<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { editor } from '../../store/editorStore.svelte'
  import { foldLayout, type FoldPanel } from '../../fold/fold'
  import { t } from '../../i18n'
  import { ui } from '../uiState.svelte'

  /**
   * A folded page's fold lines, safe boxes and panel names (docs/spec/leaflets.md, Editor), in
   * page px. The names stand beside the page, never on it.
   */
  let { height }: { height: number } = $props()

  const z = $derived(editor.zoom)
  const width = $derived(editor.doc.width)
  const layout = $derived(ui.foldGuides ? foldLayout(editor.doc, editor.page) : null)
  const stacked = $derived(editor.page.fold?.direction === 'horizontal')

  function label({ name, number: n = 1, turned }: FoldPanel): string {
    const text = {
      cover: () => t('Cover|leaflet'),
      'cover-left': () => t('Cover, left half'),
      'cover-right': () => t('Cover, right half'),
      'cover-top': () => t('Cover, top half'),
      'cover-bottom': () => t('Cover, bottom half'),
      back: () => t('Back cover'),
      flap: () => t('Inside flap'),
      outside: () => t('Outside {n}', { n }),
      inside: () => t('Inside {n}', { n }),
      opening: () => t('Opening {n}', { n }),
    }[name]()
    return turned ? t('{panel} (upside down)', { panel: text }) : text
  }

  /** where a panel's name stands: beside the page edge the panel is on */
  function place(panel: FoldPanel) {
    // the page fitted to the window has 19 px above it, and a name is 15 px high
    const gap = 3 / z
    if (stacked)
      return panel.x < 1
        ? { x: -gap, y: panel.y + panel.height / 2, shift: '-100%, -50%', room: undefined }
        : { x: width + gap, y: panel.y + panel.height / 2, shift: '0, -50%', room: undefined }
    const x = panel.x + panel.width / 2
    const room = panel.width * z
    return panel.y < 1
      ? { x, y: -gap, shift: '-50%, -100%', room }
      : { x, y: height + gap, shift: '-50%, 0', room }
  }
</script>

{#if layout}
  {#each layout.panels as panel, i (i)}
    {@const at = place(panel)}
    <div
      class="safe"
      style:left="{panel.safe.x}px"
      style:top="{panel.safe.y}px"
      style:width="{panel.safe.width}px"
      style:height="{panel.safe.height}px"
      style:border-width="{1 / z}px"
    ></div>
    <span
      class="name"
      data-fold-panel={panel.name}
      style:left="{at.x}px"
      style:top="{at.y}px"
      style:max-width={at.room ? `${at.room}px` : undefined}
      style:transform="scale({1 / z}) translate({at.shift})">{label(panel)}</span
    >
  {/each}
  {#each layout.lines as { orient, pos }, i (i)}
    <div
      class="line"
      data-fold-line={orient}
      style:left="{orient === 'v' ? pos : 0}px"
      style:top="{orient === 'v' ? 0 : pos}px"
      style:width="{orient === 'v' ? 0 : width}px"
      style:height="{orient === 'v' ? height : 0}px"
      style:border-left-width="{orient === 'v' ? 1.5 / z : 0}px"
      style:border-top-width="{orient === 'v' ? 0 : 1.5 / z}px"
    ></div>
  {/each}
{/if}

<style>
  .safe,
  .line,
  .name {
    position: absolute;
    z-index: 4;
    pointer-events: none;
  }

  .safe {
    box-sizing: border-box;
    border: 0 dotted var(--ab-ruler-guide);
    opacity: 0.6;
  }

  .line {
    border: 0 dashed var(--ab-ruler-guide);
  }

  .name {
    overflow: hidden;
    transform-origin: 0 0;
    font: 500 11px/1.4 var(--font-sans);
    color: var(--color-ink-600);
    text-overflow: ellipsis;
    white-space: nowrap;
  }
</style>
