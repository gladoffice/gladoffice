<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { menuAt } from '@gladoffice/ui/menu-position'
  import { escapeIsInner, onPressOutside } from '@gladoffice/ui/popover-dismiss'
  import UnitBox from '@gladoffice/ui/svelte/UnitBox.svelte'
  import { typedUnit } from '../ui/typed-unit'
  import type { Unit } from '@gladoffice/ui/units'
  import { Trash2 } from 'lucide'
  import { editor } from '../../store/editorStore.svelte'
  import { t } from '../../i18n'
  import {
    laneKeyframes,
    stepValuesAt,
    type KeyframeRef,
    type KeyframeValues,
  } from '../../video/keyframe-lane'
  import { deleteKeyframe, editKeyframe, moveKeyframeTo } from '../../video/ops'
  import Icon from '@gladoffice/ui/svelte/Icon.svelte'
  import { clock } from './state.svelte'
  import { EASINGS } from '../../animation/easing-labels'
  import Select from '@gladoffice/ui/svelte/Select.svelte'

  /**
   * A keyframe's popover on the timeline (docs/spec/video.md, 3, Keyframe lane): its time on
   * the scene's clock, X, Y, Scale, Rotation, Opacity, Blur, Skew X and Y, Clip and Easing.
   * An empty field is a property the keyframe leaves out; each field shows the step's value
   * there as its placeholder. A change (or Enter) is one undo step; Esc or a click outside
   * closes it.
   */
  let {
    kfRef,
    x,
    y,
    onMoved,
    onClose,
  }: {
    kfRef: KeyframeRef
    /** where it opens, px in the window */
    x: number
    y: number
    /** the keyframe's place in its list changed (a new time) */
    onMoved: (ref: KeyframeRef) => void
    /** why it closed: Esc, a click outside, Delete keyframe, or the keyframe is gone */
    onClose: (how: 'escape' | 'outside' | 'deleted' | 'gone') => void
  } = $props()
  const uid = $props.id()

  const same = (a: KeyframeRef, b: KeyframeRef) =>
    a.id === b.id && a.index === b.index && a.key === b.key
  const lane = $derived(laneKeyframes(editor.page, kfRef.id).find((k) => same(k, kfRef)))
  const values = $derived(lane ? stepValuesAt(editor.page, kfRef, lane.t) : null)

  $effect(() => {
    // the keyframe is gone (an undo, another edit): nothing left to show
    if (!lane) onClose('gone')
  })

  type NumberProp = Exclude<keyof KeyframeValues, 'inset'>
  /** the fields: the property, its label, the factor from the stored value to the shown, and
   *  the unit inside the field (none for a position: a video is px only, owner 2026-12-07) */
  const FIELDS: { prop: NumberProp; label: string; scale: number; step: number; unit?: Unit }[] = [
    { prop: 'x', label: 'X', scale: 1, step: 1 },
    { prop: 'y', label: 'Y', scale: 1, step: 1 },
    { prop: 'scale', label: 'Scale', scale: 100, step: 1, unit: '%' },
    { prop: 'rotate', label: 'Rotation', scale: 1, step: 1, unit: '°' },
    { prop: 'opacity', label: 'Opacity', scale: 100, step: 1, unit: '%' },
    { prop: 'blur', label: 'Blur', scale: 1, step: 1, unit: 'px' },
    { prop: 'skewX', label: 'Skew X', scale: 1, step: 1, unit: '°' },
    { prop: 'skewY', label: 'Skew Y', scale: 1, step: 1, unit: '°' },
  ]
  const SIDES = ['Top', 'Right', 'Bottom', 'Left'] as const

  const ease = $derived(lane?.keyframe.ease === 'linear' ? '' : (lane?.keyframe.ease ?? ''))

  /** a shown number, to a hundredth */
  const shown = (n: number) => String(Math.round(n * 100) / 100)

  /** a field's text as a stored value: '' is null (left out), anything else a finite number */
  function parse(text: string, scale: number): number | null | undefined {
    if (text.trim() === '') return null
    const n = Number(text)
    return Number.isFinite(n) ? n / scale : undefined
  }

  function setNumber(prop: NumberProp, scale: number, input: HTMLInputElement) {
    if (!lane) return
    const v = parse(input.value, scale)
    const was = lane.keyframe[prop]
    if (v === undefined) {
      input.value = was === undefined ? '' : shown(was * scale)
      return
    }
    if ((v ?? undefined) === was) return
    editKeyframe(kfRef, { [prop]: v })
  }

  /** a side of the clip: with any side given, the others take the step's value there */
  function setSide(side: number) {
    if (!lane || !values || !node) return
    const fields = [...node.querySelectorAll<HTMLInputElement>('[data-kf-clip]')]
    const texts = fields.map((f) => f.value.trim())
    if (texts.every((s) => s === '')) {
      if (lane.keyframe.inset) editKeyframe(kfRef, { inset: null })
      return
    }
    const was = lane.keyframe.inset
    const inset = texts.map((s, i) => {
      if (was && i !== side) return was[i]!
      const n = s === '' ? NaN : Number(s)
      return Number.isFinite(n) ? Math.min(100, Math.max(0, n)) : values.inset[i]!
    }) as KeyframeValues['inset']
    // an emptied side beside others is not empty: it shows the value it takes
    fields[side]!.value = shown(inset[side]!)
    if (was && was.every((n, i) => n === inset[i])) return
    editKeyframe(kfRef, { inset })
  }

  /** `m:ss.d` or seconds, to ms */
  function parseTime(text: string): number | null {
    const m = /^\s*(?:(\d+):)?(\d+(?:\.\d+)?)\s*$/.exec(text)
    return m ? Math.round((Number(m[1] ?? 0) * 60 + Number(m[2])) * 1000) : null
  }

  function setTime(input: HTMLInputElement) {
    if (!lane) return
    const ms = parseTime(input.value)
    if (ms === null || ms === lane.t) {
      input.value = clock(lane.t)
      return
    }
    onMoved(moveKeyframeTo(kfRef, ms))
  }

  function setEase(id: string) {
    if (id !== ease) editKeyframe(kfRef, { ease: id || null })
  }

  let typed: EventTarget | null = null

  /** Enter commits the field as its change does (a second change of the same value is none) */
  function enter(e: KeyboardEvent, commit: () => void) {
    if (e.key !== 'Enter') return
    e.preventDefault()
    if (typed === e.target) commit()
    typed = null
  }

  let node = $state<HTMLElement>()

  $effect(() => {
    node?.querySelector<HTMLElement>('input')?.focus()
  })
  $effect(() => {
    const offPress = onPressOutside(
      () => node,
      () => {
        if (node) onClose('outside')
      },
    )
    const key = (e: KeyboardEvent) => {
      // Escape in the open Easing list closes the list first (the next one the popover)
      if (e.key !== 'Escape') return
      typed = null
      if (escapeIsInner(e)) return
      e.stopPropagation()
      onClose('escape')
    }
    window.addEventListener('keydown', key, true)
    return () => {
      offPress()
      window.removeEventListener('keydown', key, true)
    }
  })
</script>

{#if lane && values}
  {@const kf = lane.keyframe}
  <div
    bind:this={node}
    class="kf-pop"
    tabindex="-1"
    {@attach menuAt({ x, y })}
    role="dialog"
    aria-label={t('Keyframe at {time}', { time: clock(lane.t) })}
    data-keyframe-popover
    oninput={(e) => (typed = e.target)}
    onfocusout={() => (typed = null)}
    onkeydown={(e) => {
      // the fields' keys are theirs, not the timeline's or the editor's
      if (e.key !== 'Escape') e.stopPropagation()
    }}
  >
    <div class="grid">
      <label class="field wide">
        <span class="field-label">{t('Time')}</span>
        <input
          class="boxed time"
          type="text"
          inputmode="decimal"
          value={clock(lane.t)}
          data-kf-field="time"
          onchange={(e) => setTime(e.currentTarget)}
          onkeydown={(e) => enter(e, () => setTime(e.currentTarget))}
        />
      </label>
      {#each FIELDS as f (f.prop)}
        <label class="field">
          <span class="field-label">{t(f.label)}</span>
          <UnitBox unit={f.unit ?? ''}>
            {#snippet children(unitId)}
              <input
                class="artboard-number"
                type="text"
                inputmode="decimal"
                {@attach typedUnit(f.unit ?? 'px', true)}
                step={f.step}
                value={kf[f.prop] === undefined ? '' : shown(kf[f.prop]! * f.scale)}
                placeholder={shown(values[f.prop] * f.scale)}
                data-kf-field={f.prop}
                aria-describedby={unitId}
                onchange={(e) => setNumber(f.prop, f.scale, e.currentTarget)}
                onkeydown={(e) => enter(e, () => setNumber(f.prop, f.scale, e.currentTarget))}
              />
            {/snippet}
          </UnitBox>
        </label>
      {/each}
      <fieldset class="clip wide">
        <legend class="field-label">{t('Clip')}</legend>
        {#each SIDES as side, i (side)}
          <UnitBox unit="%">
            {#snippet children(unitId)}
              <input
                class="artboard-number"
                type="text"
                inputmode="decimal"
                {@attach typedUnit('%', true)}
                min="0"
                max="100"
                step="1"
                value={kf.inset ? shown(kf.inset[i]!) : ''}
                placeholder={shown(values.inset[i]!)}
                aria-label={t(side)}
                aria-describedby={unitId}
                title={t(side)}
                data-kf-clip={i}
                onchange={() => setSide(i)}
                onkeydown={(e) => enter(e, () => setSide(i))}
              />
            {/snippet}
          </UnitBox>
        {/each}
      </fieldset>
      <div class="field wide">
        <span class="field-label" id="{uid}-ease">{t('Easing')}</span>
        <!-- a file's own easing (a CSS curve) is kept and shown as written -->
        <Select
          labelledby="{uid}-ease"
          value={ease}
          data-kf-field="ease"
          options={[
            ...EASINGS.map((o) => ({ value: o.id, label: t(o.label) })),
            ...(EASINGS.some((o) => o.id === ease) ? [] : [{ value: ease, label: ease }]),
          ]}
          onchange={(e) => setEase(e.currentTarget.value)}
        />
      </div>
    </div>
    <button
      type="button"
      class="delete"
      data-kf-delete
      onclick={() => {
        deleteKeyframe(kfRef)
        onClose('deleted')
      }}
    >
      <Icon icon={Trash2} size={13} />
      <span>{t('Delete keyframe')}</span>
    </button>
  </div>
{/if}

<style>
  .kf-pop {
    position: fixed;
    z-index: 50;
    display: flex;
    width: 264px;
    flex-direction: column;
    gap: 0.5rem;
    border-radius: 0.5rem;
    border-style: solid;
    border-width: 1px;
    border-color: var(--color-ink-200);
    background-color: var(--color-surface);
    padding: 0.5rem;
    font-size: 0.75rem;
    line-height: calc(1 / 0.75);
    color: var(--color-ink-700);
    box-shadow:
      0 10px 15px -3px var(--ab-black-10),
      0 4px 6px -4px var(--ab-black-10);
  }

  .grid {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 0.375rem 0.5rem;
  }

  .field {
    display: flex;
    flex-direction: column;
    gap: 0.125rem;
    min-width: 0;
  }

  .wide {
    grid-column: 1 / -1;
  }

  .field-label {
    color: var(--color-ink-500);
  }

  .clip {
    display: grid;
    grid-template-columns: repeat(4, 1fr);
    gap: 0.25rem;
    margin: 0;
    border: 0;
    padding: 0;
  }

  /* a number field with its unit fills its cell */
  .field > :global(.gladoffice-unit-box),
  .clip > :global(.gladoffice-unit-box) {
    display: flex;
  }

  .field > :global(.gladoffice-unit-box > input),
  .clip > :global(.gladoffice-unit-box > input) {
    width: 100%;
    min-width: 0;
  }

  .clip legend {
    margin-bottom: 0.125rem;
    padding: 0;
  }

  .boxed {
    width: 100%;
    min-width: 0;
    height: 28px;
    border-radius: 0.25rem;
    border-style: solid;
    border-width: 1px;
    border-color: var(--color-ink-200);
    background-color: var(--color-surface);
    padding-inline: 0.25rem;
    color: var(--color-ink-800);
  }

  .boxed::placeholder {
    color: var(--color-ink-400);
  }

  .boxed:focus-visible {
    outline: 2px solid var(--color-brand-500);
    outline-offset: -1px;
  }

  .delete {
    display: flex;
    align-items: center;
    gap: 0.375rem;
    align-self: flex-start;
    border-radius: 0.25rem;
    padding-inline: 0.375rem;
    padding-block: 0.25rem;
    color: var(--color-danger);
    cursor: pointer;
  }

  @media (hover: hover) {
    .delete:hover {
      background-color: var(--color-ink-50);
    }
  }

  .delete:focus-visible {
    outline: 2px solid var(--color-brand-500);
    outline-offset: 1px;
  }
</style>
