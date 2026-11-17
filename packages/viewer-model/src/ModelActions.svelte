<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  /**
   * The 3D model viewer's buttons in the File row: Edit in 3D editor (the same file in the 3D
   * editor, as File › Open with does; docs/spec/scene3d.md), Reset view, wireframe, grid and
   * axes. Edit in 3D editor only when 3D is on (docs/spec/scene3d.md, Feature switch). The
   * SVG family's menu button and toolbar buttons (shell.md, Editor families).
   */
  import { FEATURE_3D } from '@gladoffice/platform/features'
  import Icon from '@gladoffice/ui/svelte/Icon.svelte'
  import { Axis3d, Box, Grid3x3, RotateCcw } from 'lucide'
  import { text, type Key } from './i18n'
  import type { SceneView } from '@gladoffice/scene3d-core/view'
  import type { ModelUi } from './viewer.svelte'

  let {
    ui,
    view,
    with3d = FEATURE_3D,
  }: { ui: ModelUi; view: SceneView; with3d?: boolean } = $props()

  let wireframe = $state(false)
  let grid = $state(true)
  let axes = $state(false)
  const t = (key: Key) => text(ui.strings, ui.lang, key)
</script>

{#snippet tool(label: string, icon: typeof Box, data: string, run: () => void, pressed?: boolean)}
  <button
    type="button"
    class="gladoffice-tool-button"
    {...{ [`data-mv-${data}`]: '' }}
    aria-label={label}
    title={label}
    aria-pressed={pressed}
    onclick={run}
  >
    <Icon {icon} size={16} />
  </button>
{/snippet}

{#if with3d}
  <button
    type="button"
    class="gladoffice-menubar-button"
    data-mv-edit
    onclick={() =>
      window.dispatchEvent(
        new CustomEvent('gladoffice-open-with-request', { detail: { kind: 'scene3d' } }),
      )}>{t('editIn3d')}</button
  >
  <span class="gladoffice-tool-separator" aria-hidden="true"></span>
{/if}
{@render tool(t('resetView'), RotateCcw, 'reset', () => view.resetView())}
{@render tool(
  t('wireframe'),
  Box,
  'wireframe',
  () => view.setWireframe((wireframe = !wireframe)),
  wireframe,
)}
{@render tool(t('grid'), Grid3x3, 'grid', () => view.setGrid((grid = !grid)), grid)}
{@render tool(t('axes'), Axis3d, 'axes', () => view.setAxes((axes = !axes)), axes)}
