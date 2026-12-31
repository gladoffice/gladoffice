<!-- SPDX-License-Identifier: Apache-2.0 -->
<script module lang="ts">
  import { tick, untrack } from 'svelte'
  import { on } from 'svelte/events'
  import { onPressOutside } from '@gladoffice/ui/popover-dismiss'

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
    stopColor,
  } from './color'
  import type ColorControlsComponent from './ColorControls.svelte'
  import { popoverPlacement } from '../../utils/popover-placement'
  import NumberInput from '../NumberInput.svelte'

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
    mixed = false,
    several = false,
    command,
    onChange,
    onOpen,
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
    /**
     * several layers are selected: only None or Solid is offered, and a solid colour once
     * Solid is the shared paint; a shared gradient is shown, not edited (its geometry is
     * one layer's box)
     */
    several?: boolean
    /** the selected layers' paints differ: shown as Mixed, with no colour to edit */
    mixed?: boolean
    onChange(paint: Paint, mergeKey: string): void
    /** told as the popover opens, and as it closes or goes with its panel */
    onOpen?(open: boolean): void
  } = $props()

  let open = $state(false)
  let selectedStop = $state(0)
  let root = $state<HTMLDivElement>()
  let trigger = $state<HTMLButtonElement>()
  let popover = $state<HTMLDivElement>()
  /** Below the swatch, or above it when there is more room there; scrolls past `maxHeight`. */
  let placement = $state<{ above: boolean; maxHeight: number } | null>(null)
  let mergeKey = ''

  // a gradient is edited on one layer only, and only with a stop (a file may hold none)
  const gradient = $derived(
    !several && !mixed && isGradient(paint) && paint.stops.length > 0 ? paint : null,
  )
  const offered = $derived(
    several || mixed ? kinds.filter((kind) => kind === 'none' || kind === 'solid') : kinds,
  )
  const stopIndex = $derived(gradient ? Math.min(selectedStop, gradient.stops.length - 1) : 0)
  /** The stop a gradient's colour is read from: the selected one, or the first where shown. */
  const shownStop = $derived(isGradient(paint) ? paint.stops[gradient ? stopIndex : 0] : undefined)
  // a gradient's colour is its selected stop's (the first where it is only shown), with the
  // alpha of an rgba() or #rrggbbaa stop colour times its opacity
  const activeColor = $derived(
    paint.kind === 'solid'
      ? parseColor(paint.color)
      : shownStop
        ? stopColor(shownStop)
        : parseColor('#4f8cff'),
  )
  const colorString = $derived(rgbaString({ ...activeColor, a: 1 }))
  const paintLabel = $derived(
    mixed
      ? t('props.mixed')
      : paint.kind === 'none'
        ? t('color.none')
        : paint.kind === 'solid'
          ? paint.color.replace(/^#/, '').toUpperCase()
          : t(paint.kind === 'radial-gradient' ? 'color.radialGradient' : 'color.linearGradient'),
  )

  $effect(() => {
    if (!open) return
    return onPressOutside(() => root, close, { capture: false })
  })
  $effect(() => {
    if (!open || !onOpen) return
    const tell = onOpen
    untrack(() => tell(true))
    return () => tell(false)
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
    const closeOnEscape = (event: Event) => {
      if ((event as KeyboardEvent).key !== 'Escape') return
      event.preventDefault()
      event.stopPropagation()
      close()
      trigger?.focus()
    }
    const offRoot = on(root, 'keydown', closeOnEscape)
    // a drag of the gradient's handles leaves the focus on the canvas and the picker open
    const offEditor = on(
      editor.keyTarget,
      'keydown',
      (event) => {
        if (!root!.contains(event.target as Node)) closeOnEscape(event)
      },
      { capture: true },
    )
    return () => {
      offRoot()
      offEditor()
    }
  })

  /** Closes the popover; a number typed in it is sent first (a removed field gets no blur in Firefox). */
  function close() {
    // a number field focused in the popover sends what was typed on blur
    const focused = document.activeElement
    // (only one in the popover: the swatch keeps its focus, so the keyboard can open it again)
    if (focused instanceof HTMLElement && popover?.contains(focused)) focused.blur()
    open = false
  }

  function beginEdit() {
    colorEditSequence += 1
    mergeKey = `paint-${label}-${colorEditSequence}`
  }

  function emit(next: Paint) {
    if (!mergeKey) beginEdit()
    onChange(next, mergeKey)
  }

  function updateActiveColor(color: string, alpha: number) {
    if (mixed) return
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

  function chooseKind(kind: Paint['kind']) {
    beginEdit()
    if (kind === 'none') emit({ kind: 'none' })
    // from the paint's own colour and alpha (a gradient's first stop), not a stock blue
    if (kind === 'solid')
      emit({
        kind: 'solid',
        color: rgbaString(
          isGradient(paint) && paint.stops[0] ? stopColor(paint.stops[0]) : activeColor,
        ),
      })
    if (kind === 'linear-gradient') emit(defaultGradient(colorString, box))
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
      if (open) close()
      else open = true
    }}
  >
    <span
      class={['paint-chip', !mixed && paint.kind === 'none' && 'is-none']}
      style:background={mixed ? undefined : paintPreview(paint)}
    ></span>
    {#if !compact}
      <code class="paint-value">{paintLabel}</code>
      {#if paint.kind !== 'none' && !mixed}<span class="paint-opacity"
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
      {#if offered.length > 1}
        <div
          class="paint-kind-tabs"
          style:--paint-kinds={Math.max(3, kinds.length)}
          role="group"
          aria-label={t('color.paintType', { target: label })}
        >
          {#each offered as kind (kind)}
            <button
              type="button"
              class={!mixed && paint.kind === kind ? 'is-active' : ''}
              aria-pressed={!mixed && paint.kind === kind}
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
                aria-pressed={index === stopIndex}
                aria-label={t('color.selectStop', { number: index + 1 })}
                style:left="{stop.offset * 100}%"
                onclick={() => {
                  selectedStop = index
                }}><span class="gradient-stop-marker" style:background={stop.color}></span></button
              >
            {/each}
          </div>
          <div class="gradient-stop-controls">
            <label>
              <span>{t('color.stop')}</span>
              <NumberInput
                fieldKey="gradient-stop"
                unit="%"
                min={0}
                max={100}
                value={Math.round(gradient.stops[stopIndex].offset * 100)}
                onChange={(value, key) =>
                  onChange(
                    {
                      ...gradient,
                      stops: gradient.stops.map((stop, index) =>
                        index === stopIndex ? { ...stop, offset: clamp(value / 100) } : stop,
                      ),
                    },
                    key,
                  )}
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
              <label>
                <span>{t('color.centerX')}</span>
                <NumberInput
                  fieldKey="gradient-center-x"
                  unit="px"
                  step={1}
                  value={gradient.center.x}
                  onChange={(x, key) =>
                    onChange({ ...gradient, center: { ...gradient.center, x } }, key)}
                />
              </label>
              <label>
                <span>{t('color.centerY')}</span>
                <NumberInput
                  fieldKey="gradient-center-y"
                  unit="px"
                  step={1}
                  value={gradient.center.y}
                  onChange={(y, key) =>
                    onChange({ ...gradient, center: { ...gradient.center, y } }, key)}
                />
              </label>
              <label>
                <span>{t('color.radius')}</span>
                <NumberInput
                  fieldKey="gradient-radius"
                  unit="px"
                  min={0.1}
                  step={1}
                  value={gradient.radius}
                  onChange={(radius, key) => {
                    if (radius > 0) onChange({ ...gradient, radius }, key)
                  }}
                />
              </label>
            </div>
          {:else}
            <div class="gradient-vector-grid gradient-angle">
              <label>
                <span>{t('color.angle')}</span>
                <NumberInput
                  fieldKey="gradient-angle"
                  unit="°"
                  min={0}
                  max={359}
                  step={1}
                  value={gradientAngle(gradient)}
                  onChange={(angle, key) => onChange(gradientAtAngle(gradient, angle, box), key)}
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

      {#if !mixed && (paint.kind === 'solid' || gradient) && ColorControls}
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
