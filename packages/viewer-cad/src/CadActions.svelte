<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  /**
   * The CAD viewer's buttons in the File row (docs/spec/viewers.md, CAD drawing › View):
   * Fit, zoom out, zoom in, Layers (a popover with a checkbox per layer) and the ground.
   */
  import Icon from '@gladoffice/ui/svelte/Icon.svelte'
  import { closeOnEscape, installPopoverDismiss } from '@gladoffice/ui/popover-dismiss'
  import { Layers, Maximize, Moon, Sun, ZoomIn, ZoomOut } from 'lucide'
  import { ZOOM_STEP, type CadController } from './controller.svelte'
  import { text, type Key } from './i18n'
  import type { CadUi } from './viewer.svelte'

  let { ui, view }: { ui: CadUi; view: CadController } = $props()

  const t = (key: Key) => text(ui.strings, ui.lang, key)
  let open = $state(false)
  let trigger: HTMLButtonElement | undefined = $state()
  let panel: HTMLDivElement | undefined = $state()

  $effect(() => {
    if (!open || !panel) return
    const close = () => (open = false)
    const stopDismiss = installPopoverDismiss(close, { inside: () => [panel, trigger] })
    const stopEscape = closeOnEscape(panel, () => {
      close()
      trigger?.focus()
    })
    return () => {
      stopDismiss()
      stopEscape()
    }
  })
</script>

<button
  type="button"
  class="ca-btn"
  data-cad-fit
  data-command="cad.toolbar.fit"
  onclick={() => view.fit()}
>
  <Icon icon={Maximize} size={16} />{t('fit')}
</button>
<button
  type="button"
  class="ca-btn"
  data-cad-zoom-out
  data-command="cad.toolbar.zoom-out"
  aria-label={t('zoomOut')}
  title={t('zoomOut')}
  onclick={() => view.zoomBy(1 / ZOOM_STEP)}
>
  <Icon icon={ZoomOut} size={16} />
</button>
<button
  type="button"
  class="ca-btn"
  data-cad-zoom-in
  data-command="cad.toolbar.zoom-in"
  aria-label={t('zoomIn')}
  title={t('zoomIn')}
  onclick={() => view.zoomBy(ZOOM_STEP)}
>
  <Icon icon={ZoomIn} size={16} />
</button>
<span class="ca-wrap">
  <button
    bind:this={trigger}
    type="button"
    class="ca-btn"
    data-cad-layers
    data-command="cad.toolbar.layers"
    aria-expanded={open}
    aria-haspopup="true"
    onclick={() => (open = !open)}
  >
    <Icon icon={Layers} size={16} />{t('layers')}
  </button>
  {#if open}
    <div bind:this={panel} class="ca-pop" role="group" aria-label={t('layers')} data-cad-layer-list>
      {#each view.drawing.layers as layer, index (index)}
        <label class="ca-layer">
          <input
            type="checkbox"
            data-cad-layer={index}
            data-command="cad.toolbar.layer"
            checked={view.visible[index]}
            onchange={(event) => view.setLayer(index, event.currentTarget.checked)}
          />
          <span class="ca-name">{layer.name}</span>
        </label>
      {/each}
    </div>
  {/if}
</span>
<button
  type="button"
  class="ca-btn"
  data-cad-ground
  data-command="cad.toolbar.ground"
  onclick={() => view.toggleGround()}
>
  <Icon icon={view.ground === 'dark' ? Sun : Moon} size={16} />{t(
    view.ground === 'dark' ? 'lightGround' : 'darkGround',
  )}
</button>

<style>
  .ca-btn {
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
  .ca-btn:hover {
    background: var(--bg-hover);
  }
  .ca-btn[aria-expanded='true'] {
    background: var(--active-bg);
    border-color: var(--border);
  }
  .ca-wrap {
    position: relative;
    display: inline-flex;
  }
  .ca-pop {
    position: absolute;
    top: calc(100% + var(--space-1));
    left: 0;
    z-index: 20;
    display: flex;
    flex-direction: column;
    min-width: 12rem;
    max-width: min(24rem, 90vw);
    max-height: 60vh;
    overflow: auto;
    padding: var(--space-1);
    border: 1px solid var(--border);
    border-radius: var(--radius-md);
    background: var(--surface);
    box-shadow: var(--shadow-menu);
  }
  .ca-layer {
    display: flex;
    align-items: center;
    gap: var(--space-2);
    padding: var(--space-1) var(--space-2);
    border-radius: var(--radius-sm);
    font-size: var(--text-sm);
    color: var(--text);
    cursor: pointer;
  }
  .ca-layer:hover {
    background: var(--bg-hover);
  }
  .ca-layer input {
    cursor: pointer;
  }
  .ca-name {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
</style>
