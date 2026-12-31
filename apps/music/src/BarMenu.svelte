<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- The bar menu (right-click or long press on a bar). Its rows are a model here
     (`barMenuRows`), whose keys the command search lists and opens too (bar-menu.ts). -->
<script module lang="ts">
  import type { BarMenuAt, BarMenuEnv } from './bar-menu'

  /** Each row by its label's key (BAR_MENU_KEYS' order), and what it does on bar `m`. */
  const barMenuRows = (env: BarMenuEnv, m: BarMenuAt) =>
    [
      ['addBarBefore', () => env.apply([{ op: 'addBar', section: m.section, at: m.bar }])],
      ['addBarAfter', () => env.apply([{ op: 'addBar', section: m.section, at: m.bar + 1 }])],
      ['duplicateBar', () => env.apply([{ op: 'duplicateBar', section: m.section, bar: m.bar }])],
      ['deleteBar', () => env.apply([{ op: 'deleteBar', section: m.section, bar: m.bar }])],
      ['editChord', () => env.editChord(m)],
      // opens its clefs below it
      ['clefFromHere', undefined],
      [
        'respellNotes',
        () => env.applyLate(env.spans(m).map((span) => ({ op: 'respellNotes', ...span }))),
      ],
      ['pasteAsNewBars', () => void env.paste(m.section, m.bar)],
    ] as const
</script>

<script lang="ts">
  import { menuAt } from '@gladoffice/ui/menu-position'
  import { TRACK_CLEFS, type TrackClef } from '@gladoffice/music-core'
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

  const staff = $derived(env.clefTrack(menu))
  let clefs = $state(false)
  function setClef(clef: TrackClef | null): void {
    const { section, bar } = menu
    env.apply([{ op: 'setTrackClef', track: staff!.track.id, clef, section, bar }])
    onclose()
  }
</script>

<div class="music-menu" role="menu" tabindex="-1" {@attach menuAt(menu.at)} {onkeydown}>
  {#each barMenuRows(env, menu) as [key, run] (key)}
    <button
      type="button"
      role="menuitem"
      data-command={`music.barMenu.${key}`}
      disabled={!run && !staff}
      aria-expanded={run ? undefined : clefs}
      onclick={() => {
        if (!run) return void (clefs = !clefs)
        // the item reads the menu's bar before the menu closes
        run()
        onclose()
      }}>{t(key)}{!run && staff?.several ? ` · ${staff.track.name}` : ''}</button
    >
    {#if !run && clefs}
      {#each [...TRACK_CLEFS, undefined] as clef (clef)}
        <button
          type="button"
          class="music-menu-choice"
          role="menuitemradio"
          aria-checked={staff?.change === clef}
          onclick={() => setClef(clef ?? null)}>{t(clef ? `clef_${clef}` : 'clefAsBefore')}</button
        >
      {/each}
    {/if}
  {/each}
</div>

<style>
  .music-menu .music-menu-choice {
    padding-inline-start: var(--space-6);
  }
  .music-menu-choice[aria-checked='true'] {
    font-weight: 600;
  }
</style>
