<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  /**
   * The 3D model viewer's content (docs/spec/viewers.md, 3D model): the model's canvas, its
   * size, triangles and vertices, and the outside files it names that were not loaded.
   */
  import { text, type Key } from './i18n'
  import type { SceneView } from '@gladoffice/scene3d-core/view'
  import type { ModelStats } from '@gladoffice/scene3d-core/io'
  import type { ModelUi } from './viewer.svelte'

  let {
    ui,
    view,
    stats,
    missing,
  }: { ui: ModelUi; view: SceneView; stats: ModelStats; missing: string[] } = $props()

  const t = (key: Key, params?: Record<string, string>) => text(ui.strings, ui.lang, key, params)
  const num = (n: number) =>
    new Intl.NumberFormat(ui.lang, { maximumSignificantDigits: 4 }).format(n)
  // the canvas takes the focus and the keys, so it has the name too
  $effect(() => view.canvas.setAttribute('aria-label', t('model')))
  const count = (n: number) => new Intl.NumberFormat(ui.lang).format(n)
</script>

<div class="mv">
  <div
    class="mv-canvas"
    role="application"
    aria-label={t('model')}
    {@attach (node) => {
      view.attach(node)
    }}
  ></div>
  <div class="mv-info" data-mv-stats>
    <span>{t('size', { x: num(stats.size[0]), y: num(stats.size[1]), z: num(stats.size[2]) })}</span
    >
    <span data-mv-triangles>{t('triangles', { count: count(stats.triangles) })}</span>
    <span>{t('vertices', { count: count(stats.vertices) })}</span>
    {#if missing.length}<span class="mv-missing" data-mv-missing
        >{t('missing', { names: missing.join(', ') })}</span
      >{/if}
  </div>
</div>

<style>
  .mv {
    position: absolute;
    inset: 0;
    display: flex;
    flex-direction: column;
  }
  .mv-canvas {
    position: relative;
    flex: 1;
    min-height: 0;
    overflow: hidden;
  }
  .mv-canvas :global(canvas) {
    display: block;
    width: 100%;
    height: 100%;
    outline: none;
  }
  .mv-canvas :global(canvas:focus-visible) {
    /* a full-bleed surface: the shared ring, inset (docs/spec/shell.md, UI consistency) */
    outline: 2px solid var(--accent);
    outline-offset: -2px;
  }
  .mv-info {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-1) var(--space-4);
    padding: var(--space-2) var(--space-3);
    border-top: 1px solid var(--border);
    color: var(--text-muted);
    font-size: var(--text-sm);
    font-variant-numeric: tabular-nums;
  }
  .mv-missing {
    color: var(--warning);
  }
</style>
