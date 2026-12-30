<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import '../late/words'
  import { platformShortcuts } from '@gladoffice/i18n'
  import { menuAt } from '@gladoffice/ui/menu-position'
  import Icon from '@gladoffice/ui/svelte/Icon.svelte'
  import { lateText } from '../late/strings.svelte'
  import { captureSelection, choose, layersModel, selectLayer } from './commands'
  import { smartUpscale } from './actions'
  import { closePopups } from './popups'
  import type { EditorState } from './state.svelte'

  /**
   * a rail group's flyout and the New adjustment layer menu, at their anchor (docs/spec/
   * image-editor.md, Menus beside File); the menus beside File are HeadMenus.svelte
   */
  let { ed }: { ed: EditorState } = $props()

  /** a new adjustment layer of `id` above the active one (Layers › New adjustment layer) */
  async function newAdjustmentLayer(id: string) {
    // the selection and layer at the click, applied in the command's own turn (Busy)
    captureSelection(ed)
    const surface = ed.doc.captureSurface()
    await ed.enqueue(async () => {
      await layersModel(ed)
      await (await import('../layers/adjustment.svelte')).newAdjustmentLayer(ed.ctx, id, surface)
    })
  }
</script>

{#if ed.flyout}
  <div
    class="gladoffice-menu pe-popup"
    role="menu"
    aria-label={ed.t('moreTools')}
    {@attach menuAt({ x: ed.flyout.x, y: ed.flyout.y })}
    bind:this={ed.popup}
    data-pe-flyout={ed.flyout.group.group.id}
  >
    {#each ed.flyout.group.tools as def (def.id)}
      <button
        type="button"
        role="menuitemradio"
        aria-checked={def.id === ed.tool}
        onclick={() => {
          closePopups(ed)
          void choose(ed, def.id)
        }}
        data-pe-flyout-tool={def.id}
        data-command="image.tool.{def.id}"
        ><span class="gladoffice-menu-label"
          ><span class="gladoffice-menu-check" aria-hidden="true"
            >{def.id === ed.tool ? '✓' : ''}</span
          ><Icon icon={def.icon} size={16} />{ed.t(def.name)}</span
        ></button
      >
    {/each}
    {#if ed.flyout.group.group.id === 'crop'}
      <!-- a one-shot command after Crop, under a separator; never the group's shown tool
           (Smart Upscale & Enhance; its name is a late string) -->
      <div role="separator"></div>
      <button
        type="button"
        role="menuitem"
        disabled={ed.busy || !!ed.several || !!ed.doc.layers[ed.doc.active]?.kind}
        onclick={() => {
          closePopups(ed)
          void smartUpscale(ed)
        }}
        data-pe-flyout-command="upscale"
        ><span class="gladoffice-menu-label"
          ><span class="gladoffice-menu-check" aria-hidden="true"></span><span
            class="pe-popup-no-icon"
            aria-hidden="true"
          ></span>{lateText(ed.code, 'upscaleEnhance')}…</span
        ></button
      >
    {/if}
    <!-- the group's keys once, not on every row (Tool rail); ⇧ and the letter only where
         there is a next tool (Crop's flyout has one tool and a command) -->
    <div class="pe-flyout-keys" role="none" data-pe-flyout-keys>
      <kbd>{ed.flyout.group.group.letter}</kbd>
      {#if ed.flyout.group.tools.length > 1}
        ·
        <kbd>{platformShortcuts(`⇧${ed.flyout.group.group.letter}`, ed.code)}</kbd>
        {ed.t('toolNext')}
      {/if}
    </div>
  </div>
{/if}
{#if ed.menu?.id === 'layers'}
  <!-- Move's right-click: the layers under the pointer, the topmost first (Tools › Move) -->
  <div
    class="gladoffice-menu pe-popup"
    role="menu"
    aria-label={ed.t('layersHere')}
    {@attach menuAt({ x: ed.menu.x, y: ed.menu.y })}
    bind:this={ed.popup}
    data-pe-menu="layers"
  >
    {#each ed.menu.layers ?? [] as i (i)}
      {@const layer = ed.doc.layers[i]}
      {#if layer}
        <button
          type="button"
          role="menuitemradio"
          aria-checked={i === ed.doc.active}
          onclick={() => {
            closePopups(ed)
            if (ed.doc.layers[i] === layer) selectLayer(ed, i)
          }}
          data-pe-layer-pick={i}
          ><span class="gladoffice-menu-label"
            ><span class="gladoffice-menu-check" aria-hidden="true"
              >{i === ed.doc.active ? '✓' : ''}</span
            >{layer.name}</span
          ></button
        >
      {/if}
    {/each}
  </div>
{/if}
{#if ed.menu?.id === 'adjustment'}
  <div
    class="gladoffice-menu pe-popup"
    role="menu"
    aria-label={ed.t('newAdjustmentLayer')}
    {@attach menuAt({ x: ed.menu.x, y: ed.menu.y })}
    bind:this={ed.popup}
    data-pe-menu="adjustment"
  >
    {#each ed.adjustments as adjustment (adjustment.id)}
      <button
        type="button"
        role="menuitem"
        onclick={() => {
          closePopups(ed)
          void newAdjustmentLayer(adjustment.id)
        }}
        {...{ [`data-pe-adjustment-${adjustment.id}`]: '' }}
        data-command="image.adjustment.{adjustment.id}"
        ><span class="gladoffice-menu-label">{ed.t(adjustment.name)}</span></button
      >
    {/each}
  </div>
{/if}

<style>
  /* the shared menu's surface and rows (@gladoffice/ui/menu-bar.css), opened at its anchor */
  .gladoffice-menu.pe-popup {
    z-index: 1050;
  }
  /* a command row lines its name up with the tools' names after their icons */
  .pe-popup-no-icon {
    display: inline-block;
    width: 16px;
    flex: none;
  }
  .pe-flyout-keys {
    margin-top: var(--space-1);
    padding: 6px 10px 4px;
    border-top: 1px solid var(--border);
    color: var(--text-dim);
    font-size: var(--text-sm);
    white-space: nowrap;
  }
</style>
