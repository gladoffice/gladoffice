<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- The lyrics field on the score (docs/spec/music.md, Lyrics entry); the logic is lyrics.ts. -->
<script lang="ts">
  import { untrack } from 'svelte'
  import { scrollIntoViewGently } from '@gladoffice/ui/scroll-into-view'
  import type { MusicController } from './controller.svelte'
  import {
    endLyric,
    lyricInput,
    lyricKey,
    lyricOf,
    pasteLyrics,
    type LyricEnd,
    type LyricField,
    type LyricStep,
  } from './lyrics'

  let {
    controller,
    field,
    label,
    x,
    y,
    size,
    apply,
    onMove,
  }: {
    controller: MusicController
    field: LyricField
    /** the accessible name: verse, bar and note */
    label: string
    /** the note's centre and its verse's baseline in the system, and the lyric size */
    x: number
    y: number
    size: number
    /** run ops as one undoable step; false when they were refused */
    apply: (ops: unknown[]) => boolean
    /** the field's next place, or null when it closes */
    onMove: (next: LyricField | null) => void
  } = $props()

  let input: HTMLInputElement
  let length = $state(0)
  /**
   * The place whose syllable the input holds: the text is written there, even when the
   * field has already moved on (an input left behind in another system blurs late).
   */
  let shown: LyricField | null = null

  // a new place shows its note's syllable, selected, so typing replaces it
  $effect(() => {
    // the field may read null for a moment while it closes
    if (!field) return
    const { at, verse } = field
    untrack(() => {
      shown = { at, verse }
      input.value = lyricOf(controller.doc, controller.track, at, verse)?.text ?? ''
      length = input.value.length
      input.focus({ preventScroll: true })
      input.select()
    })
    // after the score's own scroll to the selected note, so the field ends up in view too
    const frame = requestAnimationFrame(() =>
      scrollIntoViewGently(input, { block: 'nearest', inline: 'nearest' }),
    )
    return () => cancelAnimationFrame(frame)
  })

  function go(step: LyricStep, move = true): void {
    // refused ops keep the field in place, unless it is leaving (its note may be gone)
    if (step.ops.length && !apply(step.ops) && step.next) return
    if (move) onMove(step.next)
  }
  const finish = (text: string, end: LyricEnd, move = true) => {
    if (shown) go(endLyric(controller.doc, controller.track, shown, text, end), move)
  }

  function keydown(event: KeyboardEvent): void {
    const end = lyricKey(event)
    if (!end) return
    event.preventDefault()
    event.stopPropagation()
    finish(input.value, end)
  }

  /** On-screen keyboards send no key codes for Space and hyphen: the text tells. */
  function typed(): void {
    length = input.value.length
    const parsed = lyricInput(input.value)
    if (!parsed) return
    if ('phrase' in parsed)
      go(pasteLyrics(controller.doc, controller.track, shown ?? field, parsed.phrase))
    else finish(parsed.text, parsed.end)
  }

  // a press outside the score writes the syllable and leaves
  $effect(() => {
    const press = (event: PointerEvent) => {
      const target = event.target as Element | null
      if (target?.closest?.('.music-score')) return
      finish(input.value, 'leave')
    }
    window.addEventListener('pointerdown', press, true)
    return () => window.removeEventListener('pointerdown', press, true)
  })
</script>

<input
  bind:this={input}
  class="music-lyric-field"
  type="text"
  inputmode="text"
  enterkeyhint="next"
  autocapitalize="off"
  autocomplete="off"
  autocorrect="off"
  spellcheck="false"
  aria-label={label}
  style:left="{x}px"
  style:top="{y - size * 0.35}px"
  style:font-size="{size}px"
  style:width="{Math.max(4, length + 2)}ch"
  onkeydown={keydown}
  oninput={(event) => {
    if (!(event as Event & { isComposing?: boolean }).isComposing) typed()
  }}
  oncompositionend={typed}
  onblur={() => {
    // focus moved on (a click on the score): the syllable is kept, the field stays
    if (input.isConnected) finish(input.value, 'leave', false)
  }}
/>
