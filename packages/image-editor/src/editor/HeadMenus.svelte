<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { IS_MAC } from '@gladoffice/i18n'
  import '@gladoffice/ui/menu-bar.css'
  import type { Key } from '../i18n'
  import type { CommandDef } from '../tools/context'
  import { formatCombo } from '../keys'
  import { contentAwareFill, copyFromMenu, fitCanvas, pasteFromMenu, removeBackground, turnImage } from './actions'
  import { redo, undo } from './commands'
  import { runCommand } from './context'
  import { closePopups, openMenu } from './popups'
  import { deselect, feather, invert, reselect, selectAll } from './select'
  import type { EditorState, MenuId } from './state.svelte'

  /**
   * The Edit, Select, Image and Filter menus beside File (docs/spec/image-editor.md, Menus
   * beside File): the SVG family's menu bar and menus (`@gladoffice/ui/menu-bar.css`), drawn
   * here rather than with the shared MenuBar because the rows carry the editor's data hooks
   * and Select has its Feather field. Separators part each menu's groups.
   */
  let { ed, canUndo, canRedo }: { ed: EditorState; canUndo: boolean; canRedo: boolean } = $props()

  type Row = { id: string; label: string; keys?: string; run: () => void; disabled?: boolean; mark?: string }
  type Section = (Row | 'feather')[]

  const commandRow = (command: CommandDef): Row => ({
    id: command.id,
    label: command.dialog ? `${ed.t(command.name)}…` : ed.t(command.name),
    keys: command.shortcut?.[0] ? formatCombo(command.shortcut[0], IS_MAC) : '',
    run: () => runCommand(ed, command),
    disabled: ed.commandsOff.has(command.id),
    mark: `data-pe-command-${command.id}`,
  })
  /** the packs' commands for a menu, one section for each pack */
  const packSections = (id: MenuId): Section[] =>
    ed.added.map((pack) => pack.commands.filter((c) => c.menu === id).map(commandRow))

  function sections(id: MenuId): Section[] {
    const turn = (id: string, label: Key, way: Parameters<typeof turnImage>[1], mark: string): Row => ({
      id,
      label: ed.t(label),
      run: () => void turnImage(ed, way),
      disabled: ed.busy,
      mark,
    })
    const all: Section[] =
      id === 'edit'
        ? [
            [
              { id: 'undo', label: ed.t('undo'), keys: ed.keyHint('undo'), run: () => undo(ed), disabled: !canUndo, mark: 'data-pe-undo' },
              { id: 'redo', label: ed.t('redo'), keys: ed.keyHint('redo'), run: () => redo(ed), disabled: !canRedo, mark: 'data-pe-redo' },
            ],
            [
              { id: 'cut', label: ed.t('cut'), keys: ed.keyHint('cut'), run: () => copyFromMenu(ed, true), mark: 'data-pe-cut' },
              { id: 'copy', label: ed.t('copy'), keys: ed.keyHint('copy'), run: () => copyFromMenu(ed, false), mark: 'data-pe-copy' },
              { id: 'paste', label: ed.t('paste'), keys: ed.keyHint('paste'), run: () => void pasteFromMenu(ed), mark: 'data-pe-paste' },
            ],
          ]
        : id === 'select'
          ? [
              [
                { id: 'select-all', label: ed.t('selectAll'), keys: ed.keyHint('selectAll'), run: () => selectAll(ed) },
                { id: 'deselect', label: ed.t('deselect'), keys: ed.keyHint('deselect'), run: () => deselect(ed), disabled: !ed.hasSelection },
                { id: 'reselect', label: ed.t('reselect'), keys: ed.keyHint('reselect'), run: () => reselect(ed), disabled: !ed.dropped },
                { id: 'invert', label: ed.t('invert'), keys: ed.keyHint('invert'), run: () => invert(ed), mark: 'data-pe-invert' },
              ],
              ['feather'],
              [
                {
                  id: 'content-aware-fill',
                  label: ed.t('contentAwareFill'),
                  run: () => void contentAwareFill(ed),
                  disabled: ed.busy || !ed.hasSelection,
                  mark: 'data-pe-menu-fill',
                },
                ...packSections('select').flat(),
              ],
            ]
          : id === 'image'
            ? [
                ...packSections('image'),
                [
                  turn('rotate-left', 'rotateLeft', 'left', 'data-pe-rotate-left'),
                  turn('rotate-right', 'rotateRight', 'right', 'data-pe-rotate-right'),
                  turn('rotate-180', 'rotate180', 'half', 'data-pe-rotate-180'),
                  turn('flip-horizontal', 'flipH', 'flipH', 'data-pe-flip-image-h'),
                  turn('flip-vertical', 'flipV', 'flipV', 'data-pe-flip-image-v'),
                  { id: 'fit-canvas', label: ed.t('fitCanvas'), run: () => void fitCanvas(ed), disabled: ed.busy, mark: 'data-pe-fit-canvas' },
                ],
                [
                  {
                    id: 'remove-background',
                    label: `${ed.t('removeBackground')}…`,
                    run: () => void removeBackground(ed),
                    disabled: ed.busy,
                    mark: 'data-pe-remove-background',
                  },
                ],
              ]
            : packSections(id)
    return all.filter((section) => section.length)
  }

  const menus = $derived<{ id: MenuId; name: 'editMenu' | 'selectMenu' | 'imageMenu' | 'filterMenu' }[]>([
    { id: 'edit', name: 'editMenu' },
    { id: 'select', name: 'selectMenu' },
    { id: 'image', name: 'imageMenu' },
    ...(ed.hasFilters ? [{ id: 'filter' as const, name: 'filterMenu' as const }] : []),
  ])
</script>

<div class="gladoffice-menubar pe-menubar">
  {#each menus as menu (menu.id)}
    <div class="gladoffice-menubar-item">
      <button
        type="button"
        class={['gladoffice-menubar-button', ed.menu?.id === menu.id && 'is-open']}
        aria-haspopup="menu"
        aria-expanded={ed.menu?.id === menu.id}
        onclick={(e) => openMenu(ed, menu.id, e.currentTarget)}
        onpointerenter={(e) => {
          // while one menu is open, pointing at another opens that one
          if (ed.menu && ed.menu.id !== menu.id && ed.menu.id !== 'adjustment') openMenu(ed, menu.id, e.currentTarget)
        }}
        {...{ [`data-pe-${menu.id}-menu`]: '' }}>{ed.t(menu.name)}</button
      >
      {#if ed.menu?.id === menu.id}
        <div class="gladoffice-menu" role="menu" aria-label={ed.t(menu.name)} bind:this={ed.popup} data-pe-menu={menu.id}>
          {#each sections(menu.id) as section, s (s)}
            {#if s > 0}<div role="separator"></div>{/if}
            {#each section as row, r (r)}
              {#if row === 'feather'}
                <div class="pe-menu-feather">
                  <button
                    type="button"
                    role="menuitem"
                    disabled={!ed.hasSelection}
                    data-command="image.select.feather"
                    onclick={() => {
                      closePopups(ed)
                      feather(ed)
                    }}><span class="gladoffice-menu-label">{ed.t('feather')}</span></button
                  >
                  <input type="number" min="1" max="200" bind:value={ed.featherRadius} class="pe-number" aria-label={ed.t('feather')} />
                </div>
              {:else}
                <button
                  type="button"
                  role="menuitem"
                  disabled={row.disabled}
                  onclick={() => {
                    closePopups(ed)
                    row.run()
                  }}
                  data-command="image.{menu.id}.{row.id}"
                  {...row.mark ? { [row.mark]: '' } : {}}
                  ><span class="gladoffice-menu-label">{row.label}</span>{#if row.keys}<kbd>{row.keys}</kbd>{/if}</button
                >
              {/if}
            {/each}
          {/each}
        </div>
      {/if}
    </div>
  {/each}
</div>

<style>
  /* the bar wraps on a narrow window with the head row (Menus beside File) */
  .pe-menubar {
    flex-wrap: wrap;
  }
  /* the Feather row: the shared row's look for its button, with the radius field at its end */
  .pe-menu-feather {
    display: flex;
    align-items: center;
    gap: var(--space-1);
  }
  .pe-menu-feather > button {
    flex: 1;
    display: flex;
    align-items: center;
    margin: 0;
    padding: 7px 10px;
    border: 0;
    border-radius: 5px;
    background: transparent;
    color: var(--text);
    font: inherit;
    text-align: start;
  }
  .pe-menu-feather > button:is(:hover, :focus-visible):not(:disabled) {
    background: var(--hover);
    outline: none;
  }
  @media (pointer: coarse) {
    .pe-menu-feather > button {
      min-height: 44px;
    }
  }
</style>
