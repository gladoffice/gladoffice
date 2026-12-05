<!-- SPDX-License-Identifier: Apache-2.0 -->
<script module lang="ts">
  import { tick } from 'svelte'
  import { on } from 'svelte/events'
  import { onPressOutside } from '@gladoffice/ui/popover-dismiss'
  import UnitField from '@gladoffice/ui/svelte/UnitField.svelte'

  import { isGradient, type GradientStop, type Paint } from '../../model/types'
  import { clamp } from '../../model/geometry'
  import {
    defaultGradient,
    defaultRadialGradient,
    gradientAngle,
    gradientAtAngle,
    paintPreview,
    parseColor,
    rgbaString,
  } from './color'
  import type ColorControlsComponent from './ColorControls.svelte'
  import { popoverPlacement } from '../../utils/popover-placement'

  let colorEditSequence = 0
  /** loaded on the first opening of any colour picker, then shared by all */
  let ColorControls = $state.raw<typeof ColorControlsComponent>()

  const ALL_KINDS: Paint['kind'][] = ['none', 'solid', 'linear-gradient', 'radial-gradient']
  /** The label of each paint type's button: Gradient stays the linear one. */
  const KIND_LABEL = {
    none: 'color.none',
    solid: 'color.solid',
    'linear-gradient': 'color.gradient',
    'radial-gradient': 'color.radial',
  } as const
  /** The gradient's angle presets, every 45° (docs/spec/svg-editor.md, Gradient direction). */
  const ANGLE_PRESETS = [0, 45, 90, 135, 180, 225, 270, 315]
</script>

<script lang="ts">
  import { getEditor } from '../../store/editor.svelte'
  const editor = getEditor()
  const { t } = editor
  let {
    paint,
    label,
    animated = false,
    kinds = ALL_KINDS,
    box,
    compact = false,
    command,
    onChange,
  }: {
    paint: Paint
    label: string
    /** the trigger's command id, for the command search; none for a swatch row of a list */
    command?: string
    animated?: boolean
    /** the paint types offered (the artboard background: None and Solid) */
    kinds?: Paint['kind'][]
    /** the shape's own box, which an angle spans; absent for the artboard background */
    box?: { x: number; y: number; width: number; height: number }
    /** the chip alone, without the value (the swatch panel) */
    compact?: boolean
    onChange(paint: Paint, mergeKey: string): void
  } = $props()

  let open = $state(false)
  let selectedStop = $state(0)
  let root = $state<HTMLDivElement>()
  let trigger = $state<HTMLButtonElement>()
  let popover = $state<HTMLDivElement>()
  /** Below the swatch, or above it when there is more room there; scrolls past `maxHeight`. */
  let placement = $state<{ above: boolean; maxHeight: number } | null>(null)
  let mergeKey = ''

  const gradient = $derived(isGradient(paint) ? paint : null)
  const stopIndex = $derived(gradient ? Math.min(selectedStop, gradient.stops.length - 1) : 0)
  const activeColor = $derived(
    paint.kind === 'solid'
      ? parseColor(paint.color)
      : gradient
        ? { ...parseColor(gradient.stops[stopIndex].color), a: gradient.stops[stopIndex].opacity }
        : parseColor('#4f8cff'),
  )
  const colorString = $derived(rgbaString({ ...activeColor, a: 1 }))
  const paintLabel = $derived(
    paint.kind === 'none'
      ? t('color.none')
      : paint.kind === 'solid'
        ? paint.color.replace(/^#/, '').toUpperCase()
        : t(paint.kind === 'radial-gradient' ? 'color.radialGradient' : 'color.linearGradient'),
  )

  $effect(() => {
    if (!open) return
    return onPressOutside(
      () => root,
      () => (open = false),
      { capture: false },
    )
  })

  // The popover stays inside the window and the panel (docs/spec/svg-editor.md, Colour
  // picker): measured once it is in the page, before the browser paints it.
  $effect.pre(() => {
    if (!open || !popover || !trigger) {
      placement = null
      return
    }
    placement = popoverPlacement(trigger, popover)
  })

  // The square, bars and hex field load on the first opening, not with the editor
  // (docs/spec/svg-editor.md, Colour picker); the popover is placed again once they are in.
  $effect(() => {
    if (!open || ColorControls) return
    void import('./ColorControls.svelte').then(async (module) => {
      ColorControls = module.default
      await tick()
      if (open && popover && trigger) placement = popoverPlacement(trigger, popover)
    })
  })

  // Escape closes the picker only: the editor's Escape (clear the selection) never sees it.
  $effect(() => {
    if (!open || !root) return
    return on(root, 'keydown', (event) => {
      if (event.key !== 'Escape') return
      event.preventDefault()
      event.stopPropagation()
      open = false
      trigger?.focus()
    })
  })

  function beginEdit() {
    colorEditSequence += 1
    mergeKey = `paint-${label}-${colorEditSequence}`
  }

  function emit(next: Paint) {
    if (!mergeKey) beginEdit()
    onChange(next, mergeKey)
  }

  function updateActiveColor(color: string, alpha: number) {
    if (paint.kind === 'solid') {
      emit({ kind: 'solid', color: rgbaString({ ...parseColor(color), a: alpha }) })
    } else if (gradient) {
      emit({
        ...gradient,
        stops: gradient.stops.map((stop, index) =>
          index === stopIndex ? { ...stop, color, opacity: alpha } : stop,
        ),
      })
    }
  }

  /** the selected stop's offset, from the Stop field's percentage */
  function setStop(percent: number) {
    if (!gradient) return
    emit({
      ...gradient,
      stops: gradient.stops.map((stop, index) =>
        index === stopIndex ? { ...stop, offset: clamp(percent / 100) } : stop,
      ),
    })
  }

  function chooseKind(kind: Paint['kind']) {
    beginEdit()
    if (kind === 'none') emit({ kind: 'none' })
    if (kind === 'solid') emit({ kind: 'solid', color: colorString })
    if (kind === 'linear-gradient') emit(defaultGradient(colorString))
    if (kind === 'radial-gradient') emit(defaultRadialGradient(colorString, box))
  }
</script>

<div class="color-picker" bind:this={root}>
  <button
    bind:this={trigger}
    class={['paint-trigger', animated && 'is-animated', compact && 'is-compact']}
    type="button"
    data-command={command}
    data-picker=""
    aria-label={t('color.edit', { target: label })}
    aria-expanded={open}
    title={t('color.edit', { target: label })}
    onclick={() => {
      open = !open
    }}
  >
    <span
      class={['paint-chip', paint.kind === 'none' && 'is-none']}
      style:background={paintPreview(paint)}
    ></span>
    {#if !compact}
      <code class="paint-value">{paintLabel}</code>
      {#if paint.kind !== 'none'}<span class="paint-opacity"
          >{Math.round(activeColor.a * 100)}%</span
        >{/if}
    {/if}
  </button>
  {#if open}
    <div
      bind:this={popover}
      class={['color-popover', placement?.above && 'is-above']}
      style:max-height={placement ? `${placement.maxHeight}px` : undefined}
    >
      {#if kinds.length > 1}
        <div
          class="paint-kind-tabs"
          style:--paint-kinds={Math.max(3, kinds.length)}
          role="group"
          aria-label={t('color.paintType', { target: label })}
        >
          {#each kinds as kind (kind)}
            <button
              type="button"
              class={paint.kind === kind ? 'is-active' : ''}
              onclick={() => chooseKind(kind)}>{t(KIND_LABEL[kind])}</button
            >
          {/each}
        </div>
      {/if}

      {#if gradient}
        <div class="gradient-editor">
          <div class="gradient-ramp" style:background={paintPreview(gradient)}>
            {#each gradient.stops as stop, index (index)}
              <button
                type="button"
                class={index === stopIndex ? 'is-active' : ''}
                aria-label={t('color.selectStop', { number: index + 1 })}
                style:left="{stop.offset * 100}%"
                onclick={() => {
                  selectedStop = index
                }}><span class="gradient-stop-marker" style:background={stop.color}></span></button
              >
            {/each}
          </div>
          <div class="gradient-stop-controls">
            <label onfocusin={beginEdit}>
              <span>{t('color.stop')}</span>
              <UnitField
                unit="%"
                min={0}
                max={100}
                decimals={0}
                value={Math.round(gradient.stops[stopIndex].offset * 100)}
                oninput={setStop}
                onCommit={(percent) => percent !== null && setStop(percent)}
              />
            </label>
            <button
              type="button"
              onclick={() => {
                beginEdit()
                const stop: GradientStop = { offset: 0.5, color: colorString, opacity: 1 }
                const stops = [...gradient.stops, stop].sort((a, b) => a.offset - b.offset)
                // the new stop is selected: `gradient` already holds it once emitted
                selectedStop = stops.indexOf(stop)
                emit({ ...gradient, stops })
              }}>{t('color.addStop')}</button
            >
            <button
              class="is-danger"
              type="button"
              disabled={gradient.stops.length <= 2}
              onclick={() => {
                beginEdit()
                emit({
                  ...gradient,
                  stops: gradient.stops.filter((_, index) => index !== stopIndex),
                })
                selectedStop = Math.max(0, stopIndex - 1)
              }}>{t('color.remove')}</button
            >
          </div>
          {#if gradient.kind === 'radial-gradient'}
            <div
              class="gradient-vector-grid gradient-radial"
              style:grid-template-columns="repeat(3, 1fr)"
            >
              {#each ['x', 'y'] as const as axis (axis)}
                {@const set = (value: number) =>
                  emit({ ...gradient, center: { ...gradient.center, [axis]: value } })}
                <label onfocusin={beginEdit}>
                  <span>{t(axis === 'x' ? 'color.centerX' : 'color.centerY')}</span>
                  <UnitField
                    unit="px"
                    value={gradient.center[axis]}
                    oninput={set}
                    onCommit={(value) => value !== null && set(value)}
                  />
                </label>
              {/each}
              <label onfocusin={beginEdit}>
                <span>{t('color.radius')}</span>
                <UnitField
                  unit="px"
                  min={0.1}
                  value={gradient.radius}
                  oninput={(radius) => emit({ ...gradient, radius })}
                  onCommit={(radius) => radius !== null && emit({ ...gradient, radius })}
                />
              </label>
            </div>
          {:else}
            <div class="gradient-vector-grid gradient-angle">
              <label onfocusin={beginEdit}>
                <span>{t('color.angle')}</span>
                <UnitField
                  unit="°"
                  min={0}
                  max={359}
                  value={gradientAngle(gradient)}
                  oninput={(angle) => emit(gradientAtAngle(gradient, angle, box))}
                  onCommit={(angle) =>
                    angle !== null && emit(gradientAtAngle(gradient, angle, box))}
                />
              </label>
              <div class="gradient-angle-presets" role="group" aria-label={t('color.anglePresets')}>
                {#each ANGLE_PRESETS as angle (angle)}
                  <button
                    type="button"
                    aria-pressed={gradientAngle(gradient) === angle}
                    onclick={() => {
                      beginEdit()
                      emit(gradientAtAngle(gradient, angle, box))
                    }}>{angle}°</button
                  >
                {/each}
              </div>
            </div>
          {/if}
        </div>
      {/if}

      {#if paint.kind !== 'none' && ColorControls}
        <ColorControls
          color={colorString}
          alpha={activeColor.a}
          {beginEdit}
          onChange={updateActiveColor}
        />
      {/if}
    </div>
  {/if}
</div>
