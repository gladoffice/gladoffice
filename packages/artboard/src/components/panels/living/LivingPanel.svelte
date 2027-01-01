<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { tick, untrack } from 'svelte'
  import { PERIOD_CHOICES } from '@gladoffice/living-photo'
  import type { MaskChannel } from '@gladoffice/living-photo/brush'
  import { elementLivingPlan, isLiving } from '../../../animation/living'
  import { loadLivingRuntime } from '../../../animation/living-runtime'
  import { t } from '../../../i18n'
  import { isSfxId } from '@gladoffice/music-core/sfx-ids'
  import { loopSoundOf } from '../../../sound/loop-sound'
  import { isVideo } from '../../../video/model'
  import { editor } from '../../../store/editorStore.svelte'
  import { errorToast, toast } from '../../overlays.svelte'
  import SliderRow from '../../toolbar/SliderRow.svelte'
  import NumberField from '../../ui/NumberField.svelte'
  import Segmented from '../../ui/Segmented.svelte'
  import Switch from '../../ui/Switch.svelte'
  import { ui } from '../../uiState.svelte'
  import SoundPicker from '../SoundPicker.svelte'
  import { AMBIENCE, ambienceOf, setAmbience } from './ambience'
  import {
    applyPreset,
    livingPicture,
    periodOf,
    presetOf,
    PRESET_CHOICES,
    removeLiving,
    setPeriod,
    setSeed,
    shuffledSeed,
    type PresetChoice,
  } from './edit'
  import { exportLivingPicture } from './export-picture'
  import LivingLayers from './LivingLayers.svelte'
  import { session } from './session.svelte'
  import Select from '@gladoffice/ui/svelte/Select.svelte'

  const uid = $props.id()

  /**
   * The Living Photo panel (docs/spec/living-photo.md, 4.2), in the Animate panel's place:
   * the rows of the spec, top to bottom, for the picture `ui.living`. Opening it on a picture
   * without `living` runs Detect and applies Sea (one undo step).
   */
  const report = (error: unknown) =>
    errorToast(error instanceof Error ? error.message : String(error), error)

  // a single picture selected is the panel's picture
  $effect(() => {
    const sel = editor.selectedElements
    const one = sel.length === 1 ? sel[0] : undefined
    if (one?.type === 'image' && one.src && one.id !== untrack(() => ui.living)) ui.living = one.id
  })
  const el = $derived(livingPicture(ui.living))
  const living = $derived(el?.living)
  // the picture left the page (deleted, another page shown): the panel closes
  $effect(() => {
    if (!el) editor.activePanel = null
  })
  $effect(() => () => session.close())

  // a picture without Living Photo gets Detect and Sea once, as the panel opens on it (after
  // what runs for another picture); one that loses it here (Remove, an undo) gets none
  let seen = ''
  $effect(() => {
    const pic = el
    if (!pic || seen === pic.id || (!pic.living && session.busy)) return
    seen = pic.id
    if (pic.living) return
    untrack(() => void session.detect(pic, true).catch(report))
  })
  // the masks in memory follow the document (and come back after an undo)
  $effect(() => {
    const pic = el
    void pic?.living?.masks
    // also an undo that took `living` away: a stroke after it starts from none
    if (pic && (pic.living || session.id === pic.id))
      untrack(() => void session.load(pic).catch(report))
  })

  // Preview: this one picture plays live in its crop box; off, its still shows
  const plan = $derived(el && isLiving(el) ? elementLivingPlan(el) : null)
  $effect(() => {
    const p = plan
    const pic = el
    if (!session.preview || !p || !pic) return
    let gone = false
    let mounted: { u: () => void } | null = null
    void tick()
      .then(() => loadLivingRuntime())
      .then((rt) => {
        const box = document.querySelector(
          `.artboard-page-shell [data-el-id="${CSS.escape(pic.id)}"] [data-living]`,
        )
        if (!gone && rt && box instanceof HTMLElement) mounted = rt.mount(box, p, 0, false)
      })
    return () => {
      gone = true
      mounted?.u()
    }
  })

  const preset = $derived<PresetChoice>(living ? presetOf(living.layers) : 'sea')
  const CHANNELS: { value: MaskChannel | 'erase'; label: string }[] = [
    { value: 'water', label: 'Water' },
    { value: 'sky', label: 'Sky' },
    { value: 'freeze', label: 'Freeze' },
    { value: 'erase', label: 'Erase' },
  ]
  /** a mask segment shows pressed only while the brush or Fill is armed; pressing it again puts it down */
  const pickChannel = (channel: MaskChannel | 'erase') => {
    if (session.tool === 'brush' && session.channel === channel) return void (session.tool = null)
    session.channel = channel
    session.tool = session.tool === 'fill' && channel !== 'erase' ? 'fill' : 'brush'
  }
  const toggleFill = () => (session.tool = session.tool === 'fill' ? 'brush' : 'fill')

  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'Escape' && session.tool) session.tool = null
  }
</script>

<svelte:window onkeydown={onKey} />

{#if el}
  {@const id = el.id}
  <div class="living-panel" data-living-panel>
    <div class="row toggles">
      <label class="toggle">
        <span>{t('Preview')}</span>
        <Switch
          on={session.preview}
          label={t('Preview')}
          command="living.preview"
          onChange={(on) => (session.preview = on)}
        />
      </label>
      <label class="toggle">
        <span>{t('Show masks')}</span>
        <Switch
          on={session.showMasks}
          label={t('Show masks')}
          command="living.masks"
          onChange={(on) => (session.showMasks = on)}
        />
      </label>
      <button
        type="button"
        class="btn"
        data-living-detect
        aria-busy={session.busy === 'detect'}
        disabled={!!session.busy}
        onclick={() => void session.detect(el, !living).catch(report)}
        >{session.busy === 'detect' ? t('Detecting…') : t('Detect')}</button
      >
    </div>

    <div class="row field">
      <span class="label" id="{uid}-preset">{t('Preset')}</span>
      <Select
        labelledby="{uid}-preset"
        data-living-preset=""
        value={preset}
        options={PRESET_CHOICES.map((o) => ({ value: o.value, label: t(o.label) }))}
        onchange={(e) => applyPreset(id, e.currentTarget.value as PresetChoice)}
      />
    </div>

    {#if living}
      <section class="row">
        <h3 class="label">{t('Effects')}</h3>
        <LivingLayers {id} {living} />
        {#if !session.hasWater && !session.busy}
          <p class="note" data-living-paint-water>{t('Paint or fill the water')}</p>
        {/if}
      </section>
    {/if}

    <section class="row" data-living-masks>
      <h3 class="label">{t('Masks')}</h3>
      <Segmented
        label={t('Masks')}
        value={(session.tool === 'sun' || !session.tool ? '' : session.channel) as MaskChannel}
        onChange={pickChannel}
        options={CHANNELS.map((c) => ({
          value: c.value,
          label: t(c.label),
          command: 'living.channel',
        }))}
      />
      <div class="sliders">
        <SliderRow
          label={t('Brush size')}
          display="{session.size} px"
          value={session.size}
          min={8}
          max={256}
          command="living.brush-size"
          onChange={(v) => (session.size = v)}
        />
        <SliderRow
          label={t('Softness')}
          display="{Math.round(session.softness * 100)}%"
          value={session.softness}
          min={0}
          max={1}
          step={0.01}
          command="living.softness"
          onChange={(v) => (session.softness = v)}
        />
      </div>
      <div class="buttons">
        <button
          type="button"
          class="btn"
          data-living-fill
          aria-pressed={session.tool === 'fill'}
          disabled={session.channel === 'erase'}
          onclick={toggleFill}>{t('Fill|Living Photo mask tool')}</button
        >
        <button
          type="button"
          class="btn"
          data-living-freeze
          aria-busy={session.busy === 'freeze'}
          disabled={!!session.busy}
          onclick={() =>
            void session.freezeSubject(el).then(
              (found) =>
                found === false && toast(t('No subject was found next to the water or the sky.')),
              (error) => errorToast(t('Freeze subject could not run.'), error),
            )}>{t('Freeze subject')}</button
        >
        <button
          type="button"
          class="btn"
          data-living-select
          disabled={!!session.busy || session.channel === 'erase'}
          onclick={() =>
            void session
              .selectInEditor(el)
              .catch((error) =>
                errorToast(
                  t('The image could not be edited. Check your connection and try again.'),
                  error,
                ),
              )}>{t('Select in the image editor…')}</button
        >
      </div>
      {#if session.download !== null}
        <progress max="100" value={session.download} aria-label={t('Freeze subject')}></progress>
        <p class="note">
          {t('Downloading the subject model… {percent}%', { percent: session.download })}
        </p>
      {/if}
    </section>

    <section class="row">
      <h3 class="label">{t('Horizon and sun')}</h3>
      <p class="note">
        {t('Drag the horizon line on the picture; click to place the sun, drag to move it.')}
      </p>
      {#if living?.sun == null}
        <button
          type="button"
          class="btn"
          data-living-place-sun="row"
          aria-pressed={session.tool === 'sun'}
          onkeydown={(e) => el && void session.placeSun(e, el.id)}
          onclick={() => (session.tool = session.tool === 'sun' ? null : 'sun')}
          >{t('Place sun')}</button
        >
      {/if}
    </section>

    <section class="row">
      <h3 class="label">{t('Loop')}</h3>
      <div class="field">
        <span class="sub" id="{uid}-period">{t('Loop length')}</span>
        <Select
          labelledby="{uid}-period"
          data-living-period=""
          value={String(periodOf(el))}
          options={PERIOD_CHOICES.map((ms) => ({
            value: String(ms),
            label: t('{n} s', { n: ms / 1000 }),
          }))}
          onchange={(e) => setPeriod(id, Number(e.currentTarget.value))}
        />
      </div>
      <div class="seed">
        <NumberField
          label={t('Seed')}
          command="living.seed"
          value={living?.seed ?? 0}
          min={0}
          max={4294967295}
          width={88}
          onCommit={(v) => setSeed(id, v)}
        />
        <button
          type="button"
          class="btn"
          data-living-shuffle
          onclick={() => setSeed(id, shuffledSeed())}>{t('Shuffle')}</button
        >
      </div>
    </section>

    <!-- a video has its sound on its lanes -->
    {#if living && !isVideo(editor.doc)}
      {@const sound = ambienceOf(editor.page)}
      <SoundPicker
        value={sound && loopSoundOf(sound)}
        only={AMBIENCE}
        command="living"
        onChange={(v) => void setAmbience(id, isSfxId(v) ? v : undefined).catch(report)}
      />
    {/if}

    <div class="row buttons end">
      <button type="button" class="btn" data-living-export onclick={() => exportLivingPicture(id)}
        >{t('Export as video or animation…')}</button
      >
      <button
        type="button"
        class="btn danger"
        data-living-remove
        onclick={() => {
          removeLiving(id)
          editor.activePanel = null
        }}>{t('Remove Living Photo')}</button
      >
    </div>
  </div>
{/if}

<style>
  .living-panel {
    display: flex;
    flex-direction: column;
    gap: 0.875rem;
    padding: 0 0.75rem 0.75rem;
    font-size: 0.75rem;
    color: var(--color-ink-700);
  }

  .row {
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
  }

  .toggles {
    flex-direction: row;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.5rem 0.75rem;
  }

  .toggle {
    display: flex;
    align-items: center;
    gap: 0.375rem;
    cursor: pointer;
  }

  .label {
    font-size: 0.75rem;
    font-weight: 700;
    color: var(--color-ink-800);
  }

  .sub {
    color: var(--color-ink-600);
  }

  .field {
    display: flex;
    flex-direction: column;
    gap: 0.25rem;
  }

  .note {
    font-size: 0.6875rem;
    color: var(--color-ink-500);
  }

  .buttons,
  .seed {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.5rem;
  }

  .end {
    flex-direction: row;
    border-top: 1px solid var(--color-ink-100);
    padding-top: 0.75rem;
  }

  .btn {
    border-radius: 0.5rem;
    border: 1px solid var(--color-ink-200);
    padding: 0.3125rem 0.625rem;
    font-size: 0.75rem;
    font-weight: 600;
    color: var(--color-ink-700);
    cursor: pointer;
    transition-property: color, background-color, border-color;
    transition-duration: 150ms;
  }

  .btn[aria-pressed='true'] {
    border-color: var(--color-brand-400);
    background-color: var(--color-brand-50);
    color: var(--color-brand-700);
  }

  .danger {
    color: var(--color-danger);
  }

  @media (hover: hover) {
    .btn:not(:disabled):hover {
      background-color: var(--color-ink-50);
    }
  }

  progress {
    width: 100%;
  }
</style>
