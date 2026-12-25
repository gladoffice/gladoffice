<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- The lyrics field on the score (docs/spec/music.md, Lyrics entry); the logic is lyrics.ts. -->
<script lang="ts" module>
  import type { LyricField as Field } from './lyrics'
  /**
   * The unwritten text of the open field, kept for the same place (the same field object)
   * when a re-break of the systems mounts the field again in another system.
   */
  let draft: { field: Field; text: string; start: number; end: number } | null = null
</script>

<script lang="ts">
  import { untrack } from 'svelte'
  import { isComposing } from '@gladoffice/ui/composing'
  import { scrollIntoViewGently } from '@gladoffice/ui/scroll-into-view'
  import { sameAddress, type MusicController } from './controller.svelte'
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
    onCut,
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
    /** words were left out, as no note is left for them */
    onCut: () => void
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
      // past the last note: the next word goes on after the written one, never over it
      const stays = !!shown && sameAddress(shown.at, at) && shown.verse === verse
      shown = { at, verse }
      const kept = draft?.field === field ? draft : null
      input.value = kept
        ? kept.text
        : (lyricOf(controller.doc, controller.track, at, verse)?.text ?? '')
      length = input.value.length
      input.focus({ preventScroll: true })
      if (kept) input.setSelectionRange(kept.start, kept.end)
      else if (stays) input.setSelectionRange(length, length)
      else input.select()
    })
    // after the score's own scroll to the selected note, so the field ends up in view too
    const frame = requestAnimationFrame(() =>
      scrollIntoViewGently(input, { block: 'nearest', inline: 'nearest' }),
    )
    return () => cancelAnimationFrame(frame)
  })

  function go(step: LyricStep, move = true): void {
    // refused ops keep the field in place, unless it is leaving (its note may be gone)
    const applied = !step.ops.length || apply(step.ops)
    if (!applied && step.next) return
    if (move) onMove(step.next)
    if (applied && step.cut) onCut()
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
    draft = {
      field,
      text: input.value,
      start: input.selectionStart ?? length,
      end: input.selectionEnd ?? length,
    }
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
  dir="auto"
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
    if (!isComposing(event as Event & { isComposing?: boolean })) typed()
  }}
  oncompositionend={typed}
  onblur={() => {
    // focus moved on (a click on the score): the syllable is kept, the field stays
    if (input.isConnected) finish(input.value, 'leave', false)
  }}
/>
