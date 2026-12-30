<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- The bar menu (right-click or long press on a bar). Its rows are a model here
     (`barMenuRows`), whose keys the command search lists and opens too (bar-menu.ts). -->
<script module lang="ts">
  import { loadLateOps } from '@gladoffice/music-core'
  import type { BarMenuAt, BarMenuEnv } from './bar-menu'

  /** Each row by its label's key (BAR_MENU_KEYS' order), and what it does on bar `m`. */
  const barMenuRows = (env: BarMenuEnv, m: BarMenuAt) =>
    [
      ['addBarBefore', () => env.apply([{ op: 'addBar', section: m.section, at: m.bar }])],
      ['addBarAfter', () => env.apply([{ op: 'addBar', section: m.section, at: m.bar + 1 }])],
      ['duplicateBar', () => env.apply([{ op: 'duplicateBar', section: m.section, bar: m.bar }])],
      ['deleteBar', () => env.apply([{ op: 'deleteBar', section: m.section, bar: m.bar }])],
      ['editChord', () => env.editChord(m)],
      [
        'respellNotes',
        () => {
          const ops = env.spans(m).map((span) => ({ op: 'respellNotes', ...span }))
          // not loaded: the op is refused, and the status line says so
          void loadLateOps().then(
            () => env.apply(ops),
            () => env.apply(ops),
          )
        },
      ],
      ['pasteAsNewBars', () => void env.paste(m.section, m.bar)],
    ] as const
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
