<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { onMount } from 'svelte'
  import { Play } from 'lucide'
  import Icon from '@gladoffice/ui/svelte/Icon.svelte'
  import { plainClick } from '@gladoffice/ui/plain-click'
  import { onPressOutside } from '@gladoffice/ui/popover-dismiss'
  import { COMMON_SFX, type SfxId } from '@gladoffice/music-core/sfx-ids'
  import { sfxInfo } from '@gladoffice/music-core/sfx-list'
  import { soundLabelsIn } from '@gladoffice/music-library/sound/label-names'
  import type { AudioController } from './controller.svelte'

  /**
   * The Sound effects popover (docs/spec/audio.md, Sound effects): the common built-in sounds, each
   * with a preview and its length, then a link to the sound effects library
   * (docs/spec/libraries.md, 4). Loaded when it first opens.
   */
  let {
    controller,
    onclose,
  }: {
    controller: AudioController
    /** closes the popover, the focus back on Sound effects */
    onclose: () => void
  } = $props()

  const c = $derived(controller)
  let root = $state<HTMLDivElement>()
  /** the sounds' names in the UI language */
  let names = $state.raw<Record<SfxId, string>>()

  $effect(() => {
    const lang = c.lang
    let live = true
    void soundLabelsIn(lang).then((found) => {
      if (live) names = found
    })
    return () => {
      live = false
    }
  })

  const sounds = $derived.by(() => {
    const found = names
    if (!found) return []
    const seconds = new Intl.NumberFormat(c.lang, {
      style: 'unit',
      unit: 'second',
      unitDisplay: 'narrow',
      maximumFractionDigits: 2,
    })
    return COMMON_SFX.map((id) => ({
      id,
      label: found[id],
      length: seconds.format(sfxInfo(id).seconds),
    })).sort((a, b) => a.label.localeCompare(b.label, c.lang))
  })

  // the first sound takes the keyboard once the list is there
  let focused = false
  $effect(() => {
    if (focused || !sounds.length) return
    focused = true
    root?.querySelector<HTMLElement>('[data-sfx-insert]')?.focus()
  })

  // a click outside closes it
  onMount(() =>
    onPressOutside(
      () => root,
      () => onclose(),
      { defer: true, capture: false },
    ),
  )

  /** back from a narrow window's right edge (shell.md, Menus stay in the window) */
  function keepInWindow(node: HTMLElement) {
    const over = node.getBoundingClientRect().right + 8 - innerWidth
    if (over > 0) node.style.left = `${-over}px`
  }

  function keydown(event: KeyboardEvent) {
    if (event.key !== 'Escape') return
    event.preventDefault()
    event.stopPropagation()
    onclose()
  }

  function insert(id: SfxId, label: string) {
    onclose()
    void c.insertSound(id, label)
  }

  /**
   * the library opens in the shell, to insert here at the cursor as the popover's sounds do
   * (libraries.md, 3 and 5); a modified click is the browser's (a new tab)
   */
  function library(event: MouseEvent) {
    const open = c.openLibrary
    if (!open || !plainClick(event)) return
    event.preventDefault()
    onclose()
    open('sounds', { insert: true })
  }
</script>

<div
  class="au-pop"
  role="dialog"
  aria-modal="false"
  aria-label={c.t('soundEffects')}
  tabindex="-1"
  bind:this={root}
  {@attach keepInWindow}
  onkeydown={keydown}
>
  <ul class="au-sounds">
    {#each sounds as s (s.id)}
      <li class="au-sound" data-sfx={s.id}>
        <button
          type="button"
          class="au-sound-play"
          aria-label={c.t('playSound', { name: s.label })}
          title={c.t('playSound', { name: s.label })}
          onclick={() => void c.previewSound(s.id)}><Icon icon={Play} size={12} /></button
        >
        <button
          type="button"
          class="au-sound-insert"
          data-sfx-insert
          onclick={() => insert(s.id, s.label)}
          ><span class="au-sound-name" data-sfx-name title={s.label}>{s.label}</span><span
            class="au-sound-length">{s.length}</span
          ></button
        >
      </li>
    {/each}
  </ul>
  <a
    class="au-sound-library"
    href="#/sound-lib"
    data-command="audio.Sound effects library"
    onclick={library}>{c.t('soundLibrary')}</a
  >
</div>

<style>
  .au-pop {
    position: absolute;
    top: 100%;
    left: 0;
    z-index: 5;
    display: flex;
    flex-direction: column;
    width: 260px;
    max-height: min(26rem, calc(100dvh - 8rem));
    padding: 4px;
    border: 1px solid var(--border);
    border-radius: var(--radius-md);
    background: var(--surface);
    box-shadow: var(--shadow-menu);
  }
  .au-sounds {
    min-height: 0;
    flex: 1;
    margin: 0;
    padding: 0;
    overflow-y: auto;
    list-style: none;
  }
  .au-sound {
    display: flex;
    align-items: center;
    gap: 2px;
  }
  .au-sound-play,
  .au-sound-insert {
    min-height: 28px;
    border: 0;
    border-radius: var(--radius-sm);
    background: none;
    color: var(--text);
    font: inherit;
    font-size: var(--text-sm);
    cursor: pointer;
  }
  .au-sound-play {
    display: grid;
    flex-shrink: 0;
    width: 28px;
    place-items: center;
    color: var(--text-muted);
  }
  .au-sound-insert {
    display: flex;
    flex: 1;
    min-width: 0;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    padding: 4px 8px;
    text-align: start;
  }
  .au-sound-name {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .au-sound-length {
    flex-shrink: 0;
    color: var(--text-muted);
    font-variant-numeric: tabular-nums;
  }
  .au-sound-play:hover,
  .au-sound-play:focus-visible,
  .au-sound-insert:hover,
  .au-sound-insert:focus-visible {
    background: var(--bg-hover);
  }
  .au-sound-library {
    display: flex;
    min-height: 28px;
    align-items: center;
    margin-top: 4px;
    padding: 4px 8px;
    border-top: 1px solid var(--border);
    border-radius: var(--radius-sm);
    color: var(--text);
    font-size: var(--text-sm);
    text-decoration: none;
    cursor: pointer;
  }
  .au-sound-library:hover,
  .au-sound-library:focus-visible {
    background: var(--bg-hover);
  }
  @media (pointer: coarse) {
    .au-sound-library,
    .au-sound-play,
    .au-sound-insert {
      min-height: 44px;
    }
    .au-sound-play {
      width: 44px;
    }
  }
</style>
