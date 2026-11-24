<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { platformShortcuts } from '@gladoffice/i18n'
  import { menuAt } from '@gladoffice/ui/menu-position'
  import Icon from '../Icon.svelte'
  import { choose, newAdjustmentLayer } from './commands'
  import { closePopups } from './popups'
  import type { EditorState } from './state.svelte'

  /**
   * a rail group's flyout and the New adjustment layer menu, at their anchor (docs/spec/
   * image-editor.md, Menus beside File); the menus beside File are HeadMenus.svelte
   */
  let { ed }: { ed: EditorState } = $props()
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
    <!-- the group's keys once, not on every row (Tool rail) -->
    <div class="pe-flyout-keys" role="none" data-pe-flyout-keys>
      <kbd>{ed.flyout.group.group.letter}</kbd> · <kbd
        >{platformShortcuts(`⇧${ed.flyout.group.group.letter}`, ed.code)}</kbd
      >
      {ed.t('toolNext')}
    </div>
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
          void newAdjustmentLayer(ed, adjustment.id)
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
  .pe-flyout-keys {
    margin-top: var(--space-1);
    padding: 6px 10px 4px;
    border-top: 1px solid var(--border);
    color: var(--text-dim);
    font-size: var(--text-sm);
    white-space: nowrap;
  }
</style>
