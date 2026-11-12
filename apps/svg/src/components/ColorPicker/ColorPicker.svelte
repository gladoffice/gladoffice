<!-- SPDX-License-Identifier: Apache-2.0 -->
<script module lang="ts">
  import { on } from 'svelte/events'

  import type { GradientStop, Paint } from '../../model/types'
  import { clamp, defaultGradient, paintPreview, parseColor, rgbaString } from './color'
  import ColorControls from './ColorControls.svelte'

  let colorEditSequence = 0
</script>

<script lang="ts">
  import { getEditor } from '../../store/editor.svelte'
  const editor = getEditor()
  const { t } = editor
  let {
    paint,
    label,
    animated = false,
    onChange,
  }: {
    paint: Paint
    label: string
    animated?: boolean
    onChange(paint: Paint, mergeKey: string): void
  } = $props()

  let open = $state(false)
  let selectedStop = $state(0)
  let root = $state<HTMLDivElement>()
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
    <div class="color-popover">
      <div
        class="paint-kind-tabs"
        role="group"
        aria-label={t('color.paintType', { target: label })}
      >
        {#each ['none', 'solid', 'linear-gradient'] as const as kind (kind)}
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
          <div class="gradient-vector-grid">
            {#each ['from', 'to'] as const as point (point)}
              {#each ['x', 'y'] as const as axis (axis)}
                <label>
                  <span
                    >{t('color.pointAxis', {
                      point: t(point === 'from' ? 'color.from' : 'color.to'),
                      axis: axis.toUpperCase(),
                    })}</span
                  >
                  <input
                    type="number"
                    value={gradient[point][axis]}
                    onfocus={beginEdit}
                    oninput={(event) =>
                      emit({
                        ...gradient,
                        [point]: {
                          ...gradient[point],
                          [axis]: Number(event.currentTarget.value) || 0,
                        },
                      })}
                  />
                </label>
              {/each}
            {/each}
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
