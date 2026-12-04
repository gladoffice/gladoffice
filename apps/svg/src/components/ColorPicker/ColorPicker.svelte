<!-- SPDX-License-Identifier: Apache-2.0 -->
<script module lang="ts">
  import { tick } from 'svelte'
  import { on } from 'svelte/events'

  import { isGradient, type GradientPaint, type GradientStop, type Paint } from '../../model/types'
  import { clamp } from '../../model/geometry'
  import {
    defaultGradient,
    defaultRadialGradient,
    gradientAngle,
    gradientAtAngle,
    paintPreview,
    parseColor,
    rgbaString,
    type PaintEdit,
  } from './color'
  import type ColorControlsComponent from './ColorControls.svelte'
  import { popoverPlacement } from '../../utils/popover-placement'

  type Box = NonNullable<Parameters<PaintEdit>[1]>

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
    /** `edit` makes the same change to another selected layer's own paint */
    onChange(paint: Paint, mergeKey: string, edit: PaintEdit): void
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

  function emit(next: Paint, edit: PaintEdit = () => next) {
    if (!mergeKey) beginEdit()
    onChange(next, mergeKey, edit)
  }

  /**
   * A change inside the gradient, made to each layer's own gradient of the same kind and
   * box; a layer painted otherwise is left alone.
   */
  function emitGradient(change: (gradient: GradientPaint, box?: Box) => GradientPaint) {
    if (!gradient) return
    const kind = gradient.kind
    emit(change(gradient, box), (other, otherBox) =>
      isGradient(other) && other.kind === kind ? change(other, otherBox) : other,
    )
  }

  function updateActiveColor(color: string, alpha: number) {
    if (paint.kind === 'solid') {
      emit({ kind: 'solid', color: rgbaString({ ...parseColor(color), a: alpha }) })
    } else if (gradient) {
      const at = stopIndex
      emitGradient((own) => ({
        ...own,
        stops: own.stops.map((stop, index) =>
          index === at ? { ...stop, color, opacity: alpha } : stop,
        ),
      }))
    }
  }

  function chooseKind(kind: Paint['kind']) {
    beginEdit()
    if (kind === 'none') emit({ kind: 'none' })
    if (kind === 'solid') emit({ kind: 'solid', color: colorString })
    if (kind === 'linear-gradient') emit(defaultGradient(colorString))
    if (kind === 'radial-gradient') {
      const color = colorString
      // each layer's circle fits its own box
      emit(defaultRadialGradient(color, box), (_, otherBox) =>
        defaultRadialGradient(color, otherBox),
      )
    }
  }

  /** A radial field's number, or null while it is empty or not a number. */
  function fieldNumber(input: HTMLInputElement): number | null {
    const value = Number(input.value)
    return input.value !== '' && Number.isFinite(value) ? value : null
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
            <label>
              <span>{t('color.stop')}</span>
              <input
                type="number"
                min="0"
                max="100"
                value={Math.round(gradient.stops[stopIndex].offset * 100)}
                onfocus={beginEdit}
                oninput={(event) => {
                  const [at, offset] = [stopIndex, clamp(Number(event.currentTarget.value) / 100)]
                  emitGradient((own) => ({
                    ...own,
                    stops: own.stops.map((stop, index) =>
                      index === at ? { ...stop, offset } : stop,
                    ),
                  }))
                }}
              />
            </label>
            <button
              type="button"
              onclick={() => {
                beginEdit()
                const stop: GradientStop = { offset: 0.5, color: colorString, opacity: 1 }
                const withStop = (stops: GradientStop[]) =>
                  [...stops, stop].sort((a, b) => a.offset - b.offset)
                // the new stop is selected: `gradient` already holds it once emitted
                selectedStop = withStop(gradient.stops).indexOf(stop)
                emitGradient((own) => ({ ...own, stops: withStop(own.stops) }))
              }}>{t('color.addStop')}</button
            >
            <button
              class="is-danger"
              type="button"
              disabled={gradient.stops.length <= 2}
              onclick={() => {
                beginEdit()
                const at = stopIndex
                emitGradient((own) =>
                  own.stops.length <= 2
                    ? own
                    : { ...own, stops: own.stops.filter((_, index) => index !== at) },
                )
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
                <input
                  type="number"
                  step="1"
                  value={gradient.center.x}
                  onfocus={beginEdit}
                  oninput={(event) => {
                    const x = fieldNumber(event.currentTarget)
                    if (x !== null)
                      emitGradient((own) =>
                        own.kind === 'radial-gradient'
                          ? { ...own, center: { ...own.center, x } }
                          : own,
                      )
                  }}
                />
              </label>
              <label>
                <span>{t('color.centerY')}</span>
                <input
                  type="number"
                  step="1"
                  value={gradient.center.y}
                  onfocus={beginEdit}
                  oninput={(event) => {
                    const y = fieldNumber(event.currentTarget)
                    if (y !== null)
                      emitGradient((own) =>
                        own.kind === 'radial-gradient'
                          ? { ...own, center: { ...own.center, y } }
                          : own,
                      )
                  }}
                />
              </label>
              <label>
                <span>{t('color.radius')}</span>
                <input
                  type="number"
                  min="0.1"
                  step="1"
                  value={gradient.radius}
                  onfocus={beginEdit}
                  oninput={(event) => {
                    const radius = fieldNumber(event.currentTarget)
                    if (radius !== null && radius > 0)
                      emitGradient((own) =>
                        own.kind === 'radial-gradient' ? { ...own, radius } : own,
                      )
                  }}
                />
              </label>
            </div>
          {:else}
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
                      emitGradient((own, ownBox) =>
                        own.kind === 'linear-gradient' ? gradientAtAngle(own, angle, ownBox) : own,
                      )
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
                      emitGradient((own, ownBox) =>
                        own.kind === 'linear-gradient' ? gradientAtAngle(own, angle, ownBox) : own,
                      )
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
