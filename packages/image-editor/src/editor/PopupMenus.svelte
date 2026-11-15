<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { IS_MAC } from '@gladoffice/i18n'
  import { menuAt } from '@gladoffice/ui/menu-position'
  import Icon from '../Icon.svelte'
  import { formatCombo } from '../keys'
  import { contentAwareFill, copyFromMenu, fitCanvas, pasteFromMenu, removeBackground, turnImage } from './actions'
  import { choose, newAdjustmentLayer, redo, undo } from './commands'
  import { runCommand } from './context'
  import { closePopups } from './popups'
  import { deselect, feather, invert, reselect, selectAll } from './select'
  import type { EditorState } from './state.svelte'

  /** a rail group's flyout and the menus beside File (docs/spec/image-editor.md, Menus beside File) */
  let { ed, canUndo, canRedo }: { ed: EditorState; canUndo: boolean; canRedo: boolean } = $props()
</script>

{#if ed.flyout}
  <div class="pe-popup" role="menu" aria-label={ed.t('moreTools')} {@attach menuAt({ x: ed.flyout.x, y: ed.flyout.y })} bind:this={ed.popup} data-pe-flyout={ed.flyout.group.group.id}>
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
        ><Icon icon={def.icon} size={16} /><span>{ed.t(def.name)}</span><kbd>{ed.flyout.group.group.letter}</kbd></button
      >
    {/each}
  </div>
{/if}
{#if ed.menu}
  {@const menuName = ({ edit: 'editMenu', select: 'selectMenu', image: 'imageMenu', filter: 'filterMenu', adjustment: 'newAdjustmentLayer' } as const)[ed.menu.id]}
  <div class="pe-popup" role="menu" aria-label={ed.t(menuName)} {@attach menuAt({ x: ed.menu.x, y: ed.menu.y })} bind:this={ed.popup} data-pe-menu={ed.menu.id}>
    {#snippet row(label: string, keys: string, run: () => void, disabled = false, mark = '')}
      <button
        type="button"
        role="menuitem"
        {disabled}
        onclick={() => {
          closePopups(ed)
          run()
        }}
        {...mark ? { [mark]: '' } : {}}><span>{label}</span><kbd>{keys}</kbd></button
      >
    {/snippet}
    {#if ed.menu.id === 'edit'}
      {@render row(ed.t('undo'), ed.keyHint('undo'), () => undo(ed), !canUndo, 'data-pe-undo')}
      {@render row(ed.t('redo'), ed.keyHint('redo'), () => redo(ed), !canRedo, 'data-pe-redo')}
      {@render row(ed.t('cut'), ed.keyHint('cut'), () => copyFromMenu(ed, true), false, 'data-pe-cut')}
      {@render row(ed.t('copy'), ed.keyHint('copy'), () => copyFromMenu(ed, false), false, 'data-pe-copy')}
      {@render row(ed.t('paste'), ed.keyHint('paste'), () => void pasteFromMenu(ed), false, 'data-pe-paste')}
    {/if}
    {#if ed.menu.id === 'select'}
      {@render row(ed.t('selectAll'), ed.keyHint('selectAll'), () => selectAll(ed))}
      {@render row(ed.t('deselect'), ed.keyHint('deselect'), () => deselect(ed), !ed.hasSelection)}
      {@render row(ed.t('reselect'), ed.keyHint('reselect'), () => reselect(ed), !ed.dropped)}
      {@render row(ed.t('invert'), ed.keyHint('invert'), () => invert(ed), false, 'data-pe-invert')}
      <div class="pe-menu-feather">
        <button type="button" role="menuitem" disabled={!ed.hasSelection} onclick={() => {
          closePopups(ed)
          feather(ed)
        }}><span>{ed.t('feather')}</span></button>
        <input type="number" min="1" max="200" bind:value={ed.featherRadius} class="pe-number" aria-label={ed.t('feather')} />
      </div>
      {@render row(ed.t('contentAwareFill'), '', () => void contentAwareFill(ed), ed.busy || !ed.hasSelection, 'data-pe-menu-fill')}
    {/if}
    {#each ed.commands.filter((c) => c.menu === ed.menu!.id) as command (command.id)}
      {@render row(
        command.dialog ? `${ed.t(command.name)}…` : ed.t(command.name),
        command.shortcut?.[0] ? formatCombo(command.shortcut[0], IS_MAC) : '',
        () => runCommand(ed, command),
        ed.commandsOff.has(command.id),
        `data-pe-command-${command.id}`,
      )}
    {/each}
    {#if ed.menu.id === 'image'}
      {@render row(ed.t('rotateLeft'), '', () => void turnImage(ed, 'left'), ed.busy, 'data-pe-rotate-left')}
      {@render row(ed.t('rotateRight'), '', () => void turnImage(ed, 'right'), ed.busy, 'data-pe-rotate-right')}
      {@render row(ed.t('rotate180'), '', () => void turnImage(ed, 'half'), ed.busy, 'data-pe-rotate-180')}
      {@render row(ed.t('flipH'), '', () => void turnImage(ed, 'flipH'), ed.busy, 'data-pe-flip-image-h')}
      {@render row(ed.t('flipV'), '', () => void turnImage(ed, 'flipV'), ed.busy, 'data-pe-flip-image-v')}
      {@render row(ed.t('fitCanvas'), '', () => void fitCanvas(ed), ed.busy, 'data-pe-fit-canvas')}
      {@render row(`${ed.t('removeBackground')}…`, '', () => void removeBackground(ed), ed.busy, 'data-pe-remove-background')}
    {/if}
    {#if ed.menu.id === 'adjustment'}
      {#each ed.adjustments as adjustment (adjustment.id)}
        {@render row(ed.t(adjustment.name), '', () => void newAdjustmentLayer(ed, adjustment.id), false, `data-pe-adjustment-${adjustment.id}`)}
      {/each}
    {/if}
  </div>
{/if}

<style>
  .pe-popup {
    position: fixed;
    z-index: 1050;
    display: flex;
    flex-direction: column;
    min-width: 200px;
    max-width: 260px;
    padding: 4px;
    border: 1px solid var(--border);
    border-radius: var(--radius-8, 8px);
    background: var(--surface);
    box-shadow: var(--shadow-menu);
  }
  .pe-popup button {
    justify-content: flex-start;
    gap: 8px;
    width: 100%;
    white-space: nowrap;
  }
  /* the checked row's look is in ImageEditor.svelte, after the shared hover rule it outranks */
  .pe-popup kbd {
    margin-inline-start: auto;
    padding-inline-start: 16px;
    font: inherit;
    font-size: 11px;
    color: var(--color-text-tertiary);
  }
  .pe-menu-feather {
    display: flex;
    align-items: center;
    gap: 4px;
  }
  .pe-menu-feather button {
    flex: 1;
  }
  /* a touch screen: 44 px (usability review, 2026-11-13) */
  @media (pointer: coarse) {
    .pe-popup button {
      height: 44px;
    }
  }
</style>
