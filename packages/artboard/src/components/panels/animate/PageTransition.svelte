<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import UnitBox from '@gladoffice/ui/svelte/UnitBox.svelte'
  import { typedUnit } from '../../ui/typed-unit'
  import { transitionRow, transitionsFor, type MotionCategory } from '../../../animation/catalogue'
  import { setTransition, setTransitionParam, transitionToAll } from '../../../animation/effects'
  import { TRANSITIONS } from '../../../animation/effects/transitions'
  import type { ParamValue } from '../../../animation/registry'
  import { editor } from '../../../store/editorStore.svelte'
  import { ui } from '../../uiState.svelte'
  import { t } from '../../../i18n'
  import type { EffectSound, Page, TransitionEffect } from '../../../types'
  import { isVideo } from '../../../video/model'
  import { flyThroughOf } from '../../../fly-through/edit'
  import { slidesOf } from '../../../fly-through/slides'
  import NumberField from '../../ui/NumberField.svelte'
  import SoundPicker from '../SoundPicker.svelte'
  import PrintNote from './PrintNote.svelte'

  /**
   * The page's transition in the Animate panel: None, the picker, its duration and options,
   * its sound, Advance after, Apply to all and Rehearse timings. The panel holds the stack
   * and its label.
   */
  let {
    category,
    sounds,
    motion,
    editPage,
    onShowAnyway,
  }: {
    category: MotionCategory
    /** sounds are offered (presentations); a set sound stays editable anyway */
    sounds: boolean
    /** the panel's lazy chunk: the picker and the parameters */
    motion: Promise<typeof import('../motion')>
    editPage: (fn: (p: Page) => void) => void
    onShowAnyway: () => void
  } = $props()

  const page = $derived(editor.page)
  const transition = $derived(page.transition)
  const setTransitionSound = (sound: EffectSound | undefined) =>
    editPage((p) => {
      if (sound === undefined) delete p.transitionSound
      else p.transitionSound = sound
    })
  const transitionRows = $derived(transitionsFor(category))
  const pickTransition = (effect: 'none' | TransitionEffect) =>
    editPage((p) => setTransition(p, effect))
  /** the transition's own options (docs/spec/motion.md, 9.20) */
  const transitionOptions = $derived(transition ? transitionRow(transition.effect) : undefined)
  const setTransitionOption = (key: string, value: ParamValue | undefined) =>
    editPage((p) => setTransitionParam(p, key, value))
  /** the fly-through's move is the transition (a deck's or a video's fly-through) */
  const flyThrough = $derived(flyThroughOf(editor.doc))
  const hasFlyThrough = $derived(!!flyThrough && slidesOf(flyThrough) !== 'flat')
</script>

{#if hasFlyThrough}
  <!-- a deck's or a video's fly-through moves the camera in place of the transition
       (fly-through.md, 2.4 and 2.7) -->
  <p class="fly-through-note" data-fly-through-transition>
    {isVideo(editor.doc)
      ? t('The fly-through moves between scenes')
      : t('The fly-through moves between slides')}
  </p>
{:else if category === 'print' && !transition}
  <PrintNote {onShowAnyway} />
{:else}
  <button
    type="button"
    aria-pressed={!transition}
    data-transition="none"
    data-command="panel.animate.transition.none"
    data-picker
    onclick={() => pickTransition('none')}
    class="none-choice"
    class:on={!transition}>{t('None')}</button
  >
  {#await motion then m}
    <m.MotionPicker
      mode="transition"
      command="panel.animate.transition"
      rows={transitionRows}
      value={transition?.effect}
      onPick={(r) => pickTransition(r.id as TransitionEffect)}
    />
  {/await}
{/if}
{#if transition && !hasFlyThrough}
  <NumberField
    label={t('Duration')}
    command="panel.animate.transition.Duration"
    unit="ms"
    min={100}
    max={3000}
    step={100}
    value={transition.duration}
    onCommit={(duration) => editPage((p) => setTransition(p, transition.effect, duration))}
  />
  {#if transitionOptions?.params?.length}
    {#await motion then m}
      <m.MotionParams
        command="panel.animate.transition"
        row={transitionOptions}
        params={transition.params}
        defaults={TRANSITIONS[transition.effect]?.params}
        onChange={setTransitionOption}
      />
    {/await}
  {/if}
{/if}
{#if sounds || page.transitionSound}
  <!-- PowerPoint's transition sound: also without a transition -->
  <SoundPicker
    value={page.transitionSound}
    onChange={setTransitionSound}
    command="panel.animate.transition"
  />
{/if}
<!-- Advance Slide: on a click, and after a time (seconds) when one is set; a video's
     scene length is the timeline's (docs/spec/video.md, 1) -->
{#if !isVideo(editor.doc)}
  <label class="advance-after" data-advance-after>
    <span class="advance-after-text">{t('Advance after')}</span>
    <UnitBox unit="s">
      {#snippet children(unitId)}
        <input
          type="text"
          inputmode="decimal"
          {@attach typedUnit('s', true)}
          min="0"
          step="0.5"
          data-command="panel.animate.Advance after (seconds)"
          class="advance-input artboard-number"
          aria-describedby={unitId}
          value={page.advanceAfter === undefined ? '' : page.advanceAfter / 1000}
          onchange={(e) => {
            const v = e.currentTarget.value.trim()
            editPage((p) => {
              if (v === '' || !Number.isFinite(Number(v))) delete p.advanceAfter
              else p.advanceAfter = Math.max(0, Math.round(Number(v) * 1000))
            })
          }}
        />
      {/snippet}
    </UnitBox>
  </label>
{/if}
<button
  type="button"
  data-transition-all
  data-command="panel.animate.Apply to all pages"
  class="wide-action"
  onclick={() => editor.mapDocument((d) => transitionToAll(d, d.pages[editor.pageIndex]!))}
  >{isVideo(editor.doc) ? t('Apply to all scenes') : t('Apply to all pages')}</button
>
<button
  type="button"
  data-rehearse
  data-command="panel.animate.Rehearse timings"
  class="wide-action"
  onclick={() => {
    ui.rehearse = true
    ui.presenting = true
  }}>{t('Rehearse timings')}</button
>

<style>
  .fly-through-note {
    margin: 0;
    color: var(--color-ink-600);
  }

  .advance-after {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.5rem;
  }

  .advance-after-text {
    color: var(--color-ink-600);
  }

  /* the suite's number field: .artboard-number (editor.css) */
  .advance-input {
    width: 5rem;
    text-align: right;
    font-variant-numeric: tabular-nums;
  }

  .wide-action {
    width: 100%;
    border-radius: 0.5rem;
    border-style: solid;
    border-width: 1px;
    border-color: var(--color-ink-200);
    padding-block: 0.375rem;
    font-weight: 500;
    color: var(--color-ink-700);
  }

  @media (hover: hover) {
    .wide-action:hover {
      border-color: var(--color-ink-300);
      background-color: var(--color-ink-50);
    }
  }
</style>
