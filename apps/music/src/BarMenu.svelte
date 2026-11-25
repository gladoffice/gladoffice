<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- The bar menu (right-click or long press on a bar). Its rows are a model here
     (`barMenuRows`), which the command search lists and opens too (command-search.ts). -->
<script module lang="ts">
  /** A bar of a section and where its menu opens. */
  export interface BarMenuAt {
    section: string
    bar: number
    at: { x: number; y: number }
  }

  /** What the rows do in the editor that draws the menu. */
  export interface BarMenuEnv {
    apply(ops: unknown[]): unknown
    editChord(bar: BarMenuAt): void
    paste(section: string, bar: number): unknown
  }

  /** The rows' label keys, in order. */
  export const BAR_MENU_KEYS = [
    'addBarBefore',
    'addBarAfter',
    'duplicateBar',
    'deleteBar',
    'editChord',
    'pasteAsNewBars',
  ] as const

  /** Each row by its label's key, and what it does on bar `m`. */
  export const barMenuRows = (env: BarMenuEnv, m: BarMenuAt) =>
    [
      ['addBarBefore', () => env.apply([{ op: 'add_bar', section: m.section, at: m.bar }])],
      ['addBarAfter', () => env.apply([{ op: 'add_bar', section: m.section, at: m.bar + 1 }])],
      ['duplicateBar', () => env.apply([{ op: 'duplicate_bar', section: m.section, bar: m.bar }])],
      ['deleteBar', () => env.apply([{ op: 'delete_bar', section: m.section, bar: m.bar }])],
      ['editChord', () => env.editChord(m)],
      ['pasteAsNewBars', () => void env.paste(m.section, m.bar)],
    ] as const

  /** Where the command search opens the menu: just under the first bar's number. */
  export function besideBarNumber(editor: HTMLElement): { x: number; y: number } {
    const number = editor.querySelector('.music-bar-number')?.getBoundingClientRect()
    return { x: number?.left ?? 16, y: (number?.bottom ?? 16) + 4 }
  }
</script>

<script lang="ts">
  import { menuAt } from '@gladoffice/ui/menu-position'
  import type { MusicKey } from './strings'

  let {
    menu,
    env,
    t,
    onkeydown,
    onclose,
  }: {
    menu: BarMenuAt
    env: BarMenuEnv
    t: (key: MusicKey) => string
    onkeydown: (event: KeyboardEvent) => void
    onclose: () => void
  } = $props()
</script>

<div class="music-menu" role="menu" tabindex="-1" {@attach menuAt(menu.at)} {onkeydown}>
  {#each barMenuRows(env, menu) as [key, run] (key)}
    <button
      type="button"
      role="menuitem"
      data-command={`music.barMenu.${key}`}
      onclick={() => {
        // the item reads the menu's bar before the menu closes
        run()
        onclose()
      }}>{t(key)}</button
    >
  {/each}
</div>
