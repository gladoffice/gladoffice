<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  /**
   * The 3D model viewer's buttons in the File row: Edit in 3D editor (the same file in the 3D
   * editor, as File › Open with does; docs/spec/scene3d.md), Reset view, wireframe, grid and
   * axes.
   */
  import Icon from '@gladoffice/ui/svelte/Icon.svelte'
  import { Axis3d, Box, Grid3x3, PencilRuler, RotateCcw } from './vendor/lucide/icons'
  import { text, type Key } from './i18n'
  import type { SceneView } from '@gladoffice/scene3d-core/view'
  import type { ModelUi } from './viewer.svelte'

  let { ui, view }: { ui: ModelUi; view: SceneView } = $props()

  let wireframe = $state(false)
  let grid = $state(true)
  let axes = $state(false)
  const t = (key: Key) => text(ui.strings, ui.lang, key)
</script>

<button
  type="button"
  class="ma-btn"
  data-mv-edit
  onclick={() =>
    window.dispatchEvent(
      new CustomEvent('gladoffice-open-with-request', { detail: { kind: 'scene3d' } }),
    )}
>
  <Icon icon={PencilRuler} size={16} />{t('editIn3d')}
</button>
<button type="button" class="ma-btn" data-mv-reset onclick={() => view.resetView()}>
  <Icon icon={RotateCcw} size={16} />{t('resetView')}
</button>
<button
  type="button"
  class="ma-btn"
  aria-pressed={wireframe}
  data-mv-wireframe
  onclick={() => view.setWireframe((wireframe = !wireframe))}
>
  <Icon icon={Box} size={16} />{t('wireframe')}
</button>
<button
  type="button"
  class="ma-btn"
  aria-pressed={grid}
  data-mv-grid
  onclick={() => view.setGrid((grid = !grid))}
>
  <Icon icon={Grid3x3} size={16} />{t('grid')}
</button>
<button
  type="button"
  class="ma-btn"
  aria-pressed={axes}
  data-mv-axes
  onclick={() => view.setAxes((axes = !axes))}
>
  <Icon icon={Axis3d} size={16} />{t('axes')}
</button>

<style>
  .ma-btn {
    display: inline-flex;
    align-items: center;
    gap: var(--space-1);
    height: var(--control-height);
    padding: 0 var(--space-2);
    border: 1px solid transparent;
    border-radius: var(--radius-sm);
    background: transparent;
    color: var(--text);
    font: inherit;
    font-size: var(--text-sm);
    cursor: pointer;
  }
  .ma-btn:hover {
    background: var(--bg-hover);
  }
  .ma-btn[aria-pressed='true'] {
    background: var(--active-bg);
    border-color: var(--border);
  }
</style>
