<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  /**
   * The CAD viewer's buttons in the File row (docs/spec/viewers.md, CAD drawing › View):
   * Fit, zoom out, zoom in, Layers (a menu with a checkbox row per layer) and the ground,
   * as the SVG family's toolbar buttons (shell.md, Editor families).
   */
  import Icon from '@gladoffice/ui/svelte/Icon.svelte'
  import { menuAt } from '@gladoffice/ui/menu-position'
  import { focusFirstRow, menuRowsKey } from '@gladoffice/ui/svelte/menu'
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
  let item: HTMLDivElement | undefined = $state()

  $effect(() => {
    if (!open || !panel || !item) return
    const close = () => (open = false)
    focusFirstRow(item)
    const stopDismiss = installPopoverDismiss(close, { inside: () => [panel, trigger] })
    // on the button too: a click leaves the focus there, not in the menu
    const stopEscape = closeOnEscape(item, () => {
      close()
      trigger?.focus()
    })
    return () => {
      stopDismiss()
      stopEscape()
    }
  })

  /** 2 px under the button and kept in the window (shell.md, Menus stay in the window) */
  function belowButton(node: HTMLElement) {
    const box = trigger!.getBoundingClientRect()
    const rtl = getComputedStyle(node).direction === 'rtl'
    return menuAt({ x: rtl ? box.right : box.left, y: box.bottom + 2 }, { rtl })(node)
  }
</script>

{#snippet tool(label: string, icon: typeof Maximize, data: string, run: () => void)}
  <button
    type="button"
    class="gladoffice-tool-button"
    {...{ [`data-cad-${data}`]: '' }}
    data-command="cad.toolbar.{data}"
    aria-label={label}
    title={label}
    onclick={run}
  >
    <Icon {icon} size={16} />
  </button>
{/snippet}

{@render tool(t('fit'), Maximize, 'fit', () => view.fit())}
{@render tool(t('zoomOut'), ZoomOut, 'zoom-out', () => view.zoomBy(1 / ZOOM_STEP))}
{@render tool(t('zoomIn'), ZoomIn, 'zoom-in', () => view.zoomBy(ZOOM_STEP))}
<span class="gladoffice-tool-separator" aria-hidden="true"></span>
<div class="gladoffice-menubar-item" bind:this={item}>
  <button
    bind:this={trigger}
    type="button"
    class="gladoffice-tool-button"
    data-cad-layers
    data-command="cad.toolbar.layers"
    aria-label={t('layers')}
    title={t('layers')}
    aria-expanded={open}
    aria-haspopup="menu"
    onclick={() => (open = !open)}
  >
    <Icon icon={Layers} size={16} />
  </button>
  {#if open}
    <div
      bind:this={panel}
      class="gladoffice-menu ca-layers"
      role="menu"
      aria-label={t('layers')}
      tabindex="-1"
      data-cad-layer-list
      onkeydown={(event) => menuRowsKey(event, () => (open = false))}
      {@attach belowButton}
    >
      {#each view.drawing.layers as layer, index (index)}
        <button
          type="button"
          role="menuitemcheckbox"
          aria-checked={view.visible[index]}
          data-cad-layer={index}
          data-command="cad.toolbar.layer"
          onclick={() => view.setLayer(index, !view.visible[index])}
        >
          <span class="gladoffice-menu-label"
            ><span class="gladoffice-menu-check" aria-hidden="true"
              >{view.visible[index] ? '✓' : ''}</span
            ><span class="ca-name">{layer.name}</span></span
          >
        </button>
      {/each}
    </div>
  {/if}
</div>
{@render tool(
  t(view.ground === 'dark' ? 'lightGround' : 'darkGround'),
  view.ground === 'dark' ? Sun : Moon,
  'ground',
  () => view.toggleGround(),
)}

<style>
  /* a drawing may have hundreds of layers: the menu scrolls */
  .ca-layers {
    max-height: 60vh;
    overflow: auto;
  }
  .ca-name {
    overflow: hidden;
    text-overflow: ellipsis;
  }
</style>
