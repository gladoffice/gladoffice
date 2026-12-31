<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- The kit's rows of 16ths, for the whole song or the section chosen in Mix for
     (docs/spec/music/editor.md, Tracks in the panel › Drum grid). -->
<script lang="ts">
  import { isComposing } from '@gladoffice/ui/composing'
  import type { DrumPattern, MusicDoc, Section, Track } from '@gladoffice/music-core'
  import { trackName } from './names'
  import { translate, type MusicKey, type MusicStrings } from './strings'
  import type { Params } from '@gladoffice/i18n'
  import './drum-grid.css'

  interface Props {
    doc: MusicDoc
    strings: MusicStrings
    section: Section | null
    apply(ops: unknown[]): boolean
  }
  const { doc, strings, section, apply }: Props = $props()

  const t = (key: MusicKey, params?: Params) => translate(strings, key, params)
  /** a hit from here on is loud, as the panel shows it and a click steps on from it */
  const LOUD = 0.75
  const SOFT = 0.5

  const rows = $derived(
    doc.tracks
      .filter((track) => track.pattern?.role === 'drums')
      .map((track) => {
        const own = section?.patterns && track.id in section.patterns
        const base = track.pattern as DrumPattern
        const played = own ? section!.patterns![track.id] : base
        // silenced there: an empty row
        const pattern =
          played?.role === 'drums' ? played : { ...base, steps: base.steps.map(() => 0) }
        return { track, own, pattern }
      }),
  )
  /** the one Tab stop; the arrow keys move it */
  let at = $state({ row: 0, step: 0 })
  const stop = $derived(within(at.row, at.step))
  /** a file's rows can differ in length */
  function within(row: number, step: number) {
    row = Math.max(0, Math.min(rows.length - 1, row))
    return { row, step: Math.max(0, Math.min((rows[row]?.pattern.steps.length ?? 1) - 1, step)) }
  }
  let grid: HTMLElement

  const level = (velocity: number): MusicKey =>
    velocity >= LOUD ? 'stepLoud' : velocity > 0 ? 'stepSoft' : 'stepOff'

  function write(track: Track, pattern: DrumPattern | 'inherit'): void {
    const where = section ? { section: section.id } : {}
    apply([{ op: 'setTrackPattern', track: track.id, pattern, ...where }])
  }
  function press({ track, pattern }: (typeof rows)[number], step: number): void {
    const next = (velocity: number) => (velocity >= LOUD ? SOFT : velocity > 0 ? 0 : 1)
    const steps = pattern.steps.map((velocity, i) => (i === step ? next(velocity) : velocity))
    write(track, { ...pattern, steps })
  }
  function onkeydown(event: KeyboardEvent): void {
    if (isComposing(event) || event.altKey || event.ctrlKey || event.metaKey) return
    const { row, step } = stop
    const move = {
      ArrowLeft: [row, step - 1],
      ArrowRight: [row, step + 1],
      ArrowUp: [row - 1, step],
      ArrowDown: [row + 1, step],
      Home: [row, 0],
      End: [row, Infinity],
    }[event.key]
    if (!move || !(event.target as Element).matches('.music-step')) return
    event.preventDefault()
    // the arrows are the score's too
    event.stopPropagation()
    const to = within(move[0]!, move[1]!)
    at = to
    grid
      .querySelectorAll<HTMLElement>('.music-steps')
      [to.row]!.querySelectorAll('button')
      [to.step]!.focus()
  }
</script>

<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
<div bind:this={grid} role="group" aria-label={t('drumGrid')} {onkeydown}>
  {#each rows as row, r (row.track.id)}
    {@const name = trackName(row.track, strings)}
    <div class="music-drum-row">
      <span title={name}>{name}</span>
      <!-- time runs left to right in every language -->
      <div
        class="music-steps"
        role="group"
        aria-label={name}
        dir="ltr"
        style:--steps={Math.min(16, row.pattern.steps.length)}
      >
        {#each row.pattern.steps as velocity, step (step)}
          <button
            type="button"
            class="music-step"
            class:beat={step % 4 === 0}
            class:soft={velocity > 0 && velocity < LOUD}
            aria-pressed={velocity > 0}
            aria-label={t(level(velocity), { n: step + 1 })}
            title={t(level(velocity), { n: step + 1 })}
            tabindex={r === stop.row && step === stop.step ? 0 : -1}
            onfocus={() => (at = { row: r, step })}
            onclick={() => press(row, step)}
          ></button>
        {/each}
      </div>
      {#if row.own}
        <button
          type="button"
          class="music-tool"
          title={t('likeWholeSong')}
          aria-label={t('likeWholeSong')}
          onclick={() => write(row.track, 'inherit')}>↺</button
        >
      {/if}
    </div>
  {/each}
</div>
