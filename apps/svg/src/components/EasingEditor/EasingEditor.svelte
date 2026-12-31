<!-- SPDX-License-Identifier: Apache-2.0 -->
<script module lang="ts">
  import { onPressOutside } from '@gladoffice/ui/popover-dismiss'
  import { EASING_PRESETS, easingHandles } from '../../engine/easing'

  import type { Easing, EasingPresetName, Project, Vec2 } from '../../model/types'
  import { SetKeyframeEasingCommand } from '../../store/track-commands'

  const PRESET_NAMES = Object.keys(EASING_PRESETS) as EasingPresetName[]
  const GRAPH = { left: 16, top: 12, width: 188, height: 120, minY: -0.6, maxY: 1.6 }
  let easingEditSequence = 0

  type Handles = { p1: Vec2; p2: Vec2 }

  // bounce and elastic start from their presets' approximations, hold from the straight line
  function handlesOf(easing: Easing | undefined): Handles {
    if (easing?.kind === 'preset') return EASING_PRESETS[easing.name]
    return (easing && easingHandles(easing)) ?? easingHandles({ kind: 'linear' })!
  }

  function graphPoint(point: Vec2): Vec2 {
    return {
      x: GRAPH.left + point.x * GRAPH.width,
      y: GRAPH.top + ((GRAPH.maxY - point.y) / (GRAPH.maxY - GRAPH.minY)) * GRAPH.height,
    }
  }

  function curvePath(p1: Vec2, p2: Vec2): string {
    const start = graphPoint({ x: 0, y: 0 })
    const end = graphPoint({ x: 1, y: 1 })
    const first = graphPoint(p1)
    const second = graphPoint(p2)
    return `M ${start.x} ${start.y} C ${first.x} ${first.y} ${second.x} ${second.y} ${end.x} ${end.y}`
  }

  function selectedEasing(project: Project, ids: string[]): Easing | undefined {
    const selected = new Set(ids)
    for (const track of project.tracks) {
      const keyframe = track.keyframes.find((candidate) => selected.has(candidate.id))
      if (keyframe) return keyframe.easing
    }
    return undefined
  }

  const start = graphPoint({ x: 0, y: 0 })
  const end = graphPoint({ x: 1, y: 1 })
</script>

<script lang="ts">
  import { getEditor } from '../../store/editor.svelte'
  import '../../i18n/en-late'
  const editor = getEditor()
  const { t } = editor
  let {
    keyframeIds,
    position,
    onClose,
  }: {
    keyframeIds: string[]
    position: { x: number; y: number }
    onClose(): void
  } = $props()

  let panel = $state<HTMLDivElement>()
  let graph = $state<SVGSVGElement>()
  let dragging: 'p1' | 'p2' | null = null
  let mergeKey = ''
  // Writable: follows the stored easing, overridden while a handle moves.
  let handles = $derived(handlesOf(selectedEasing(editor.document.project, keyframeIds)))
  const points = $derived({ p1: graphPoint(handles.p1), p2: graphPoint(handles.p2) })
  const safeLeft = $derived(Math.max(8, Math.min(position.x, window.innerWidth - 304)))
  const safeTop = $derived(Math.max(48, Math.min(position.y, window.innerHeight - 530)))

  $effect(() =>
    onPressOutside(
      () => panel,
      () => onClose(),
      { capture: false },
    ),
  )

  function beginEdit() {
    easingEditSequence += 1
    mergeKey = `easing-custom-${easingEditSequence}`
  }

  function apply(easing: Easing, commandMergeKey?: string) {
    const command = SetKeyframeEasingCommand(keyframeIds, easing)
    command.mergeKey = commandMergeKey
    editor.document.execute(command)
    handles = handlesOf(easing)
  }

  function applyHandles(next: Handles) {
    handles = next
    apply({ kind: 'bezier', p1: next.p1, p2: next.p2 }, mergeKey)
  }

  function updateFromPointer(event: PointerEvent) {
    const bounds = graph?.getBoundingClientRect()
    if (!dragging || !bounds) return
    const graphX = ((event.clientX - bounds.left) / bounds.width) * 220
    const graphY = ((event.clientY - bounds.top) / bounds.height) * 144
    const x = Math.min(1, Math.max(0, (graphX - GRAPH.left) / GRAPH.width))
    const normalizedY = (graphY - GRAPH.top) / GRAPH.height
    const y = Math.min(2, Math.max(-1, GRAPH.maxY - normalizedY * (GRAPH.maxY - GRAPH.minY)))
    applyHandles({ ...handles, [dragging]: { x, y } })
  }

  function updateNumber(handle: 'p1' | 'p2', axis: 'x' | 'y', value: number) {
    if (!Number.isFinite(value)) return
    if (!mergeKey) beginEdit()
    applyHandles({
      ...handles,
      [handle]: {
        ...handles[handle],
        [axis]: axis === 'x' ? Math.min(1, Math.max(0, value)) : Math.min(2, Math.max(-1, value)),
      },
    })
  }
</script>

<div
  class="easing-editor gladoffice-dialog"
  bind:this={panel}
  role="dialog"
  aria-label={t('easing.editor')}
  style:left="{safeLeft}px"
  style:top="{safeTop}px"
  style:max-height="{window.innerHeight - safeTop - 8}px"
>
  <header class="gladoffice-dialog-header">
    <div class="easing-heading">
      <strong class="gladoffice-dialog-title">{t('easing.custom')}</strong>
      <span
        >{t(keyframeIds.length === 1 ? 'easing.keyframeCount.one' : 'easing.keyframeCount.other', {
          count: keyframeIds.length,
        })}</span
      >
    </div>
    <button
      data-close
      type="button"
      class="gladoffice-dialog-close"
      aria-label={t('easing.close')}
      title={t('easing.close')}
      onclick={onClose}
    ></button>
  </header>

  <!-- svelte-ignore a11y_no_static_element_interactions -->
  <svg
    class="easing-curve"
    bind:this={graph}
    viewBox="0 0 220 144"
    aria-label={t('easing.curve')}
    onpointermove={updateFromPointer}
    onpointerup={(event) => {
      dragging = null
      if (event.currentTarget.hasPointerCapture(event.pointerId)) {
        event.currentTarget.releasePointerCapture(event.pointerId)
      }
    }}
    onpointercancel={() => {
      dragging = null
    }}
  >
    <line
      class="easing-axis"
      x1={GRAPH.left}
      y1={start.y}
      x2={GRAPH.left + GRAPH.width}
      y2={start.y}
    />
    <line class="easing-axis" x1={GRAPH.left} y1={end.y} x2={GRAPH.left + GRAPH.width} y2={end.y} />
    <line class="easing-handle-line" x1={start.x} y1={start.y} x2={points.p1.x} y2={points.p1.y} />
    <line class="easing-handle-line" x1={end.x} y1={end.y} x2={points.p2.x} y2={points.p2.y} />
    <path class="easing-curve-path" d={curvePath(handles.p1, handles.p2)} />
    {#each ['p1', 'p2'] as const as handle (handle)}
      <!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_static_element_interactions -->
      <circle
        class="easing-handle"
        cx={points[handle].x}
        cy={points[handle].y}
        r={5}
        tabindex={0}
        aria-label={t('easing.dragHandle', { handle: handle.toUpperCase() })}
        onpointerdown={(event) => {
          beginEdit()
          dragging = handle
          event.currentTarget.ownerSVGElement?.setPointerCapture(event.pointerId)
          event.stopPropagation()
        }}
      />
    {/each}
  </svg>

  <div class="easing-values">
    {#each ['p1', 'p2'] as const as handle (handle)}
      <fieldset>
        <legend>{handle.toUpperCase()}</legend>
        {#each ['x', 'y'] as const as axis (axis)}
          <label>
            <span>{axis.toUpperCase()}</span>
            <input
              type="number"
              min={axis === 'x' ? 0 : -1}
              max={axis === 'x' ? 1 : 2}
              step="0.01"
              value={Number(handles[handle][axis].toFixed(3))}
              onfocus={beginEdit}
              oninput={(event) => updateNumber(handle, axis, Number(event.currentTarget.value))}
            />
          </label>
        {/each}
      </fieldset>
    {/each}
  </div>

  <div class="easing-presets" aria-label={t('timeline.easingPresets')}>
    <button type="button" onclick={() => apply({ kind: 'linear' })}>{t('easing.linear')}</button>
    <button type="button" onclick={() => apply({ kind: 'hold' })}>{t('easing.hold')}</button>
    {#each PRESET_NAMES as name (name)}
      <button type="button" onclick={() => apply({ kind: 'preset', name })}
        >{t(`easing.${name}`)}</button
      >
    {/each}
  </div>
</div>
