<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { pitchName, type KeyInfo } from '@gladoffice/music-core'

  /**
   * The on-screen piano (docs/spec/music.md, Piano keyboard): C2 to C7, scrolled to middle
   * C when it opens; a key writes its note at the cursor, Shift adds it to the chord.
   */
  let {
    keyInfo,
    label,
    disabled = false,
    onKey,
  }: {
    keyInfo: KeyInfo
    label: string
    disabled?: boolean
    onKey: (pitch: number, chord: boolean) => void
  } = $props()

  const LOW = 36
  const HIGH = 96
  const BLACK = new Set([1, 3, 6, 8, 10])
  const keys: { pitch: number; black: boolean; white: number }[] = []
  for (let pitch = LOW, white = 0; pitch <= HIGH; pitch++) {
    const black = BLACK.has(pitch % 12)
    keys.push({ pitch, black, white: black ? white : white++ })
  }
  let strip: HTMLDivElement
  $effect(() => {
    // middle C near the start of the view
    const c4 = strip.querySelector<HTMLElement>('[data-pitch="60"]')
    if (c4) strip.scrollLeft = Math.max(0, c4.offsetLeft - 3 * c4.offsetWidth)
  })
</script>

<div class="music-piano" role="group" aria-label={label} bind:this={strip}>
  <div class="music-piano-keys">
    {#each keys as k (k.pitch)}
      {@const name = pitchName(k.pitch, keyInfo)}
      <button
        type="button"
        class="music-piano-key"
        class:black={k.black}
        style:--white={k.white}
        data-pitch={k.pitch}
        aria-label={name}
        title={name}
        {disabled}
        onclick={(event) => onKey(k.pitch, event.shiftKey)}
        >{#if k.pitch % 12 === 0}<span>{name}</span>{/if}</button
      >
    {/each}
  </div>
</div>
