<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts" module>
  /** the menus beside File in the bar's order, with their names (the command search reads it too) */
  export const barMenus = (filters: boolean) =>
    [
      ['edit', 'editMenu'],
      ['select', 'selectMenu'],
      ['image', 'imageMenu'],
      ['layer', 'layerMenu'],
      ...(filters ? ([['filter', 'filterMenu']] as const) : []),
    ] as const
</script>

<script lang="ts">
  import MenuBar, { type MenuBarMenu } from '@gladoffice/ui/svelte/MenuBar.svelte'
  import type { EditorState } from './state.svelte'

  /**
   * The Edit, Select, Image, Layer and Filter menus beside File (docs/spec/image-editor.md, Menus
   * beside File): the SVG family's shared menu bar (`@gladoffice/ui/svelte/MenuBar.svelte`)
   * with the editor's rows. Separators part each menu's groups; Select's Feather row, with
   * its radius field, is the menu's `extra`. Each row keeps its `data-pe-*` hook and carries
   * `data-command="image.<menu>.<id>"`. The buttons draw at once; the rows (`menu-rows.ts`)
   * load when the bar is first pointed at or focused, or a menu opens (Budgets), and a menu
   * open before they arrive shows them when they do.
   */
  let { ed, canUndo, canRedo }: { ed: EditorState; canUndo: boolean; canRedo: boolean } = $props()

  let rows = $state<Pick<typeof import('./menu-rows'), 'entries' | 'FeatherRow'>>()
  let loading = false
  function load() {
    if (loading) return
    loading = true
    void import('./menu-rows').then(({ entries, FeatherRow }) => (rows = { entries, FeatherRow }))
  }
  $effect(() => {
    if (ed.barMenu) load()
  })

  const menus = $derived<MenuBarMenu[]>(
    barMenus(ed.hasFilters).map(([id, name]) => ({
      id,
      label: ed.t(name),
      entries: () => rows?.entries(ed, id, canUndo, canRedo) ?? [],
      data: `pe-${id}-menu`,
      panelAttrs: { 'data-pe-menu': id },
      ...(id === 'select' ? { extra: featherRow } : {}),
    })),
  )
</script>

{#snippet featherRow(close: () => void)}
  {#if rows}<rows.FeatherRow {ed} {close} />{/if}
{/snippet}

<!-- svelte-ignore a11y_no_static_element_interactions -->
<div class="pe-menubar" onpointerenter={load} onfocusin={load}>
  <MenuBar {menus} label={ed.t('menuBar')} bind:open={ed.barMenu} />
</div>
<style>
  /* the bar wraps on a narrow window with the head row (Menus beside File) */
  .pe-menubar :global(.gladoffice-menubar) {
    flex-wrap: wrap;
  }
</style>
