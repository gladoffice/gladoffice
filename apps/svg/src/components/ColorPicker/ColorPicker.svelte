<!-- SPDX-License-Identifier: Apache-2.0 -->
<script module lang="ts">
  import { on } from 'svelte/events'

  import type { GradientStop, Paint } from '../../model/types'
  import {
    clamp,
    defaultGradient,
    gradientAngle,
    gradientAtAngle,
    paintPreview,
    parseColor,
    rgbaString,
  } from './color'
  import ColorControls from './ColorControls.svelte'

  let colorEditSequence = 0

  const ALL_KINDS: Paint['kind'][] = ['none', 'solid', 'linear-gradient']
  /** The gradient's angle presets, every 45° (docs/spec/svg-editor.md, Gradient direction). */
  const ANGLE_PRESETS = [0, 45, 90, 135, 180, 225, 270, 315]
  /** Space kept between the popover and the edge of the window or panel, and to its swatch. */
  const EDGE_MARGIN = 8
  const TRIGGER_GAP = 4
  const MIN_HEIGHT = 120

  /** The window, narrowed by every ancestor that clips or scrolls the popover. */
  function visibleBounds(element: HTMLElement): { top: number; bottom: number } {
    let top = 0
    let bottom = window.innerHeight
    for (let parent = element.parentElement; parent; parent = parent.parentElement) {
      if (!/auto|scroll|hidden|clip/.test(getComputedStyle(parent).overflowY)) continue
      const rect = parent.getBoundingClientRect()
      top = Math.max(top, rect.top)
      bottom = Math.min(bottom, rect.bottom)
    }
    return { top, bottom }
  }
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
    onChange,
  }: {
    paint: Paint
    label: string
    animated?: boolean
    /** the paint types offered (the artboard background: None and Solid) */
    kinds?: Paint['kind'][]
    /** the shape's own box, which an angle spans; absent for the artboard background */
    box?: { x: number; y: number; width: number; height: number }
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

  const gradient = $derived(paint.kind === 'linear-gradient' ? paint : null)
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
        : t('color.linearGradient'),
  )

  $effect(() => {
    if (!open) return
    return on(window, 'pointerdown', (event) => {
      if (!root?.contains(event.target as Node)) open = false
    })
  })

  // The popover stays inside the window and the panel (docs/spec/svg-editor.md, Colour
  // picker): measured once it is in the page, before the browser paints it.
  $effect.pre(() => {
    if (!open || !popover || !trigger) {
      placement = null
      return
    }
    const anchor = trigger.getBoundingClientRect()
    const bounds = visibleBounds(popover)
    const below = bounds.bottom - anchor.bottom - TRIGGER_GAP - EDGE_MARGIN
    const above = anchor.top - bounds.top - TRIGGER_GAP - EDGE_MARGIN
    const flip = popover.scrollHeight > below && above > below
    placement = { above: flip, maxHeight: Math.max(MIN_HEIGHT, flip ? above : below) }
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

  function chooseKind(kind: Paint['kind']) {
    beginEdit()
    if (kind === 'none') emit({ kind: 'none' })
    if (kind === 'solid') emit({ kind: 'solid', color: colorString })
    if (kind === 'linear-gradient') emit(defaultGradient(colorString))
  }
</script>

<div class="color-picker" bind:this={root}>
  <button
    bind:this={trigger}
    class={['paint-trigger', animated && 'is-animated']}
    type="button"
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
    <code class="paint-value">{paintLabel}</code>
    {#if paint.kind !== 'none'}<span class="paint-opacity">{Math.round(activeColor.a * 100)}%</span
      >{/if}
  </button>
  {#if open}
    <div
      bind:this={popover}
      class={['color-popover', placement?.above && 'is-above']}
      style:max-height={placement ? `${placement.maxHeight}px` : undefined}
    >
      <div
        class="paint-kind-tabs"
        role="group"
        aria-label={t('color.paintType', { target: label })}
      >
        {#each kinds as kind (kind)}
          <button
            type="button"
            class={paint.kind === kind ? 'is-active' : ''}
            onclick={() => chooseKind(kind)}
            >{t(kind === 'linear-gradient' ? 'color.gradient' : `color.${kind}`)}</button
          >
        {/each}
      </div>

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
            <label>
              <span>{t('color.stop')}</span>
              <input
                type="number"
                min="0"
                max="100"
                value={Math.round(gradient.stops[stopIndex].offset * 100)}
                onfocus={beginEdit}
                oninput={(event) =>
                  emit({
                    ...gradient,
                    stops: gradient.stops.map((stop, index) =>
                      index === stopIndex
                        ? { ...stop, offset: clamp(Number(event.currentTarget.value) / 100) }
                        : stop,
                    ),
                  })}
              />
            </label>
            <button
              type="button"
              onclick={() => {
                beginEdit()
                const stop: GradientStop = { offset: 0.5, color: colorString, opacity: 1 }
                emit({
                  ...gradient,
                  stops: [...gradient.stops, stop].sort((a, b) => a.offset - b.offset),
                })
                selectedStop = gradient.stops.filter((item) => item.offset <= 0.5).length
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
          <div class="gradient-vector-grid gradient-angle">
            <label>
              <span>{t('color.angle')}</span>
              <input
                type="number"
                min="0"
                max="359"
                step="1"
                value={gradientAngle(gradient)}
                onfocus={beginEdit}
                oninput={(event) => {
                  const angle = Number(event.currentTarget.value)
                  if (event.currentTarget.value !== '' && Number.isFinite(angle))
                    emit(gradientAtAngle(gradient, angle, box))
                }}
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
        </div>
      {/if}

      {#if paint.kind !== 'none'}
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
