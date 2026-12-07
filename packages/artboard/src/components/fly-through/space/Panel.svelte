<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import Environment from './Environment.svelte'
  import GlobeStop from './GlobeStop.svelte'
  import Objects from './Objects.svelte'
  import NumberField from '../../ui/NumberField.svelte'
  import { t } from '../../../i18n'
  import type { MessageKey } from '../../../i18n/en'
  import type { Unit } from '@gladoffice/ui/units'
  import {
    setFlyThrough,
    setFlyThroughStop,
    flyThroughOf,
    flyThroughStops,
    type FlyThroughTarget,
  } from '../../../fly-through/edit'
  import { ROAD_THEMES } from '../../../fly-through/road/themes'
  import { pathLengths, spaceCameraAt } from '../../../fly-through/space/path'
  import { resolveSpace, type ResolvedStop } from '../../../fly-through/space/resolve'
  import { placeMatrix } from '../../../fly-through/view'
  import { editor } from '../../../store/editorStore.svelte'
  import { createPage } from '../../../utils/factory'
  import type { Vec3 } from '../../../types-fly-through-space'
  import { flyThroughView } from '../state.svelte'
  import Select from '@gladoffice/ui/svelte/Select.svelte'

  /** The 3D space's side panel in Fly-through mode (docs/spec/fly-through.md, 9.6). */
  let { target, stop }: { target: FlyThroughTarget; stop: string | undefined } = $props()
  const uid = $props.id()

  const W = 200
  const H = 260
  const PAD = 20
  const POS_LIMIT = 1e7
  const AXES = ['x', 'y', 'z'] as const
  const POSITION = ['X|3D space', 'Y|3D space', 'Z|3D space'] as const
  const TURN = ['Turn X|3D space', 'Turn Y|3D space', 'Turn Z|3D space'] as const
  const EYE = ['Eye x|3D space', 'Eye y|3D space', 'Eye z|3D space'] as const
  const LOOK_AT = ['Look at x|3D space', 'Look at y|3D space', 'Look at z|3D space'] as const
  const THEME_NAMES: Record<string, MessageKey> = {
    neon: 'Neon|road scenery',
    sunset: 'Sunset|road scenery',
    night: 'Night|road scenery',
    snow: 'Snow|road scenery',
    circuit: 'Circuit|road scenery',
    'ice-forest': 'Forest ice track|road scenery',
    'ice-alpine': 'Alpine ice track|road scenery',
    'ice-night': 'Floodlit ice track|road scenery',
    'ice-oval': 'Ice oval|road scenery',
  }

  const flyThrough = $derived(flyThroughOf(editor.doc, target))
  const space = $derived(flyThrough?.kind === 'space' ? flyThrough : undefined)
  const refs = $derived(flyThroughStops(editor.doc, target))
  const stops = $derived(refs.map(({ id }) => space?.stops?.[id] ?? {}))
  const resolved = $derived(resolveSpace(stops))
  const current = $derived(resolved[refs.findIndex(({ id }) => id === stop)])
  const own = $derived(stop ? space?.stops?.[stop] : undefined)

  const eyes = $derived.by(() => {
    const lengths = pathLengths(resolved)
    const points: Vec3[] = []
    for (let k = 0; k <= (resolved.length - 1) * 12; k++) {
      points.push(spaceCameraAt(resolved, lengths, k / 12).eye)
    }
    return points
  })

  const bounds = $derived.by(() => {
    const points = [...resolved.map(({ board }) => board.at), ...eyes]
    const [x, , z] = points[0] ?? [0, 0, 0]
    let minX = x
    let maxX = x
    let minZ = z
    let maxZ = z
    for (const [x, , z] of points) {
      minX = Math.min(minX, x)
      maxX = Math.max(maxX, x)
      minZ = Math.min(minZ, z)
      maxZ = Math.max(maxZ, z)
    }
    return {
      x: (minX + maxX) / 2,
      z: (minZ + maxZ) / 2,
      perPx: Math.max(1, (maxX - minX) / (W - 2 * PAD), (maxZ - minZ) / (H - 2 * PAD)),
    }
  })

  type Board = ResolvedStop['board']
  let drag = $state.raw<{
    id: string
    pointerId: number
    fromX: number
    fromY: number
    unitsX: number
    unitsZ: number
    fit: typeof bounds
    start: Board
    board: Board
  } | null>(null)

  const fit = $derived(drag?.fit ?? bounds)
  const toMap = ([x, , z]: Vec3) =>
    [W / 2 + (x - fit.x) / fit.perPx, H / 2 + (z - fit.z) / fit.perPx] as const
  const path = $derived(
    eyes.length > 1 ? `M${eyes.map((eye) => toMap(eye).join(',')).join('L')}` : '',
  )

  const dots = $derived.by(() => {
    const active = drag
    // The following default boards move with the dragged board, just as they do on release.
    const preview = active
      ? resolveSpace(
          stops.map((s, i) => (refs[i]!.id === active.id ? { ...s, board: active.board } : s)),
        )
      : resolved
    return preview.map(({ board, camera }, i) => {
      const [x, y] = toMap(board.at)
      const matrix = placeMatrix({ at: board.at, turn: board.turn })
      // The third column is the board's +z direction; project it onto the map.
      const nx = matrix[8]!
      const nz = matrix[10]!
      const length = Math.hypot(nx, nz)
      const tick = length > 1e-6 ? 16 / length : 0
      return {
        id: refs[i]!.id,
        board,
        camera: !!camera,
        x,
        y,
        tickX: x + tick * nx,
        tickY: y + tick * nz,
      }
    })
  })

  function editStop(id: string, patch: Parameters<typeof setFlyThroughStop>[2]) {
    editor.mapDocument((doc) => setFlyThroughStop(doc, id, patch, target))
  }

  /**
   * Add camera stop here (docs/spec/fly-through.md, 11.2): a slide after the current one, with
   * no content, as a camera stop seeing what the editor's view shows (the orbit view, else the
   * current stop's view); one undo step
   */
  function addCameraStop() {
    const view =
      (flyThroughView.spaceView === 'orbit' ? flyThroughView.readOrbitCamera?.() : undefined) ??
      (current
        ? { eye: current.view.eye, target: current.view.target, fov: current.view.fov }
        : undefined)
    if (!view || target.page !== undefined) return
    const at = editor.pageIndex + 1
    const background = editor.page.background
    const page = createPage(typeof background === 'string' ? background : '#ffffff')
    editor.mapDocument((doc) => {
      doc.pages.splice(at, 0, page)
      setFlyThroughStop(doc, page.id, { camera: true, view }, target)
    })
    editor.setPageIndex(at)
  }

  function startDrag(e: PointerEvent & { currentTarget: SVGGElement }, id: string, board: Board) {
    if (e.button !== 0 || drag) return
    const dot = e.currentTarget
    const { width, height } = dot.ownerSVGElement!.getBoundingClientRect()
    dot.setPointerCapture?.(e.pointerId)
    drag = {
      id,
      pointerId: e.pointerId,
      fromX: e.clientX,
      fromY: e.clientY,
      unitsX: (W / width) * fit.perPx,
      unitsZ: (H / height) * fit.perPx,
      fit,
      start: board,
      board,
    }
  }

  function moveDrag(e: PointerEvent) {
    if (!drag || e.pointerId !== drag.pointerId) return
    const { start, fromX, fromY, unitsX, unitsZ } = drag
    const [x, y, z] = start.at
    drag = {
      ...drag,
      board: {
        ...start,
        at: [x + (e.clientX - fromX) * unitsX, y, z + (e.clientY - fromY) * unitsZ],
      },
    }
  }

  function finishDrag(e: PointerEvent) {
    if (!drag || e.pointerId !== drag.pointerId) return
    const { id, board, start } = drag
    drag = null
    if (e.type === 'pointerup' && (board.at[0] !== start.at[0] || board.at[2] !== start.at[2])) {
      editStop(id, { board })
    }
  }

  function moveByKey(e: KeyboardEvent, id: string, board: Board) {
    const step = e.shiftKey ? 500 : 100
    let [x, y, z] = board.at
    if (e.key === 'ArrowLeft') x -= step
    else if (e.key === 'ArrowRight') x += step
    else if (e.key === 'ArrowUp') z -= step
    else if (e.key === 'ArrowDown') z += step
    else return
    e.preventDefault()
    editStop(id, { board: { ...board, at: [x, y, z] } })
  }

  function setShow(show: boolean) {
    editor.mapDocument((doc) => {
      const s = flyThroughOf(doc, target)
      if (s?.kind !== 'space') return
      const next = { ...s }
      if (show) delete next.show
      else next.show = 'fade'
      setFlyThrough(doc, next, target)
    })
  }

  function setTheme(theme: string) {
    if (theme === (space?.environment?.theme ?? '')) return
    editor.mapDocument((doc) => {
      const s = flyThroughOf(doc, target)
      if (s?.kind !== 'space') return
      const environment = { ...s.environment }
      if (theme) environment.theme = theme
      else delete environment.theme
      setFlyThrough(doc, { ...s, environment }, target)
    })
  }
</script>

{#snippet number(
  label: MessageKey,
  value: number,
  min: number,
  max: number,
  command: string,
  update: (value: number) => void,
  step = 1,
  unit?: Unit,
)}
  <NumberField
    label={t(label)}
    {value}
    {min}
    {max}
    {step}
    {unit}
    {command}
    width={unit ? 64 : 84}
    blurOnEnter
    onCommit={(next) => {
      // NumberField shows two decimals: the shown value typed again keeps the exact one.
      if (next !== Math.round(value * 100) / 100) update(next)
    }}
  />
{/snippet}

{#snippet vector(
  labels: readonly [MessageKey, MessageKey, MessageKey],
  values: Vec3,
  limit: number,
  command: string,
  update: (values: Vec3) => void,
  unit?: Unit,
)}
  {#each AXES as axis, i (axis)}
    {@render number(
      labels[i]!,
      values[i]!,
      -limit,
      limit,
      `${command}.${axis}`,
      (value) => {
        const next: Vec3 = [...values]
        next[i] = value
        update(next)
      },
      1,
      unit,
    )}
  {/each}
{/snippet}

<div
  class="fly-through-panel space-panel"
  data-fly-through-panel="space"
  data-stop={stop}
  data-page={target.page}
>
  {#if space}
    {#if target.page === undefined}
      <button type="button" data-space-add="camera" onclick={addCameraStop}>
        {t('Add camera stop here')}
      </button>
    {/if}
    <h3>{t('Map|3D space')}</h3>
    <svg
      class="map"
      viewBox="0 0 {W} {H}"
      preserveAspectRatio="none"
      role="group"
      aria-label={t('Map|3D space')}
      data-space-map
    >
      {#if path}<path class="flight-path" d={path} />{/if}
      {#each dots as dot, i (dot.id)}
        <!-- a camera stop has no board to place: its camera shows in the orbit view (11.2) -->
        {#if !dot.camera}<g
            class="stop-dot"
            class:current={dot.id === stop}
            class:dragging={drag?.id === dot.id}
            role="button"
            tabindex="0"
            aria-label={t('Stop {n}|3D space', { n: i + 1 })}
            aria-current={dot.id === stop ? 'true' : undefined}
            data-space-stop={dot.id}
            onpointerdown={(e) => startDrag(e, dot.id, dot.board)}
            onpointermove={moveDrag}
            onpointerup={finishDrag}
            onpointercancel={finishDrag}
            onkeydown={(e) => moveByKey(e, dot.id, dot.board)}
          >
            <line x1={dot.x} y1={dot.y} x2={dot.tickX} y2={dot.tickY} />
            <circle cx={dot.x} cy={dot.y} r="9" />
            <text x={dot.x} y={dot.y} dy="0.35em">{i + 1}</text>
          </g>{/if}
      {/each}
    </svg>

    {#if current && stop}
      {@const id = stop}
      {@const { board, view } = current}
      <section class="fields" hidden={current.camera}>
        <h3>{t('Board|3D space')}</h3>
        {@render vector(POSITION, board.at, POS_LIMIT, 'fly-through.space.board', (at) =>
          editStop(id, { board: { ...board, at } }),
        )}
        {@render vector(
          TURN,
          board.turn,
          360,
          'fly-through.space.board.turn',
          (turn) => editStop(id, { board: { ...board, turn } }),
          '°',
        )}
        {@render number(
          'Scale|3D space',
          board.scale,
          0.01,
          100,
          'fly-through.space.board.scale',
          (scale) => editStop(id, { board: { ...board, scale } }),
          0.01,
          '×',
        )}
        <div class="field-row">
          <span id="{uid}-shape">{t('Shape|fly-through board')}</span>
          <Select
            labelledby="{uid}-shape"
            data-board-shape=""
            value={own?.shape ?? 'none'}
            options={[
              { value: 'rounded', label: t('Rounded|board shape') },
              { value: 'rect', label: t('Rectangle|board shape') },
              { value: 'circle', label: t('Circle|board shape') },
              { value: 'none', label: t('None|board shape') },
            ]}
            onchange={(e) => {
              const shape = e.currentTarget.value
              editStop(id, { shape: shape === 'none' ? null : shape })
            }}
          />
        </div>
        <button type="button" disabled={!own?.board} onclick={() => editStop(id, { board: null })}>
          {t('Default place|3D space')}
        </button>
      </section>

      <section class="fields">
        <h3>{t('Camera|3D space')}</h3>
        <button type="button" disabled={!own?.view} onclick={() => editStop(id, { view: null })}>
          {t('Frame the board|3D space')}
        </button>
        <button
          type="button"
          disabled={flyThroughView.spaceView !== 'orbit' ||
            !flyThroughView.readOrbitCamera ||
            !!flyThroughView.previewing}
          onclick={() => {
            const view = flyThroughView.readOrbitCamera?.()
            if (view) editStop(id, { view })
          }}
        >
          {t('Set from view|3D space')}
        </button>
        {@render vector(EYE, view.eye, POS_LIMIT, 'fly-through.space.camera.eye', (eye) =>
          editStop(id, { view: { ...view, eye } }),
        )}
        {@render vector(
          LOOK_AT,
          view.target,
          POS_LIMIT,
          'fly-through.space.camera.target',
          (target) => editStop(id, { view: { ...view, target } }),
        )}
        {@render number(
          'Field of view|3D space',
          view.fov,
          10,
          100,
          'fly-through.space.camera.fov',
          (fov) => editStop(id, { view: { ...view, fov } }),
          1,
          '°',
        )}
      </section>
    {/if}

    <label class="field-row toggle">
      <span>{t('Show other slides|3D space')}</span>
      <input
        type="checkbox"
        checked={space.show !== 'fade'}
        onchange={(e) => setShow(e.currentTarget.checked)}
      />
    </label>
    <div class="field-row">
      <span id="{uid}-scenery">{t('Scenery|3D space')}</span>
      <Select
        labelledby="{uid}-scenery"
        data-command="fly-through.space.Scenery"
        value={space.environment?.theme ?? ''}
        options={[
          { value: '', label: t('None|3D space scenery') },
          ...ROAD_THEMES.map((theme) => ({
            value: theme.id as string,
            label: t(THEME_NAMES[theme.id] ?? theme.id),
          })),
        ]}
        onchange={(e) => setTheme(e.currentTarget.value)}
      />
    </div>
    <Objects {space} {target} {stop} />
    <Environment {space} {target} {stop} />
    <GlobeStop {space} {target} {stop} />
  {/if}
</div>

<style>
  .space-panel,
  .fields {
    display: flex;
    flex-direction: column;
    gap: 0.375rem;
  }
  .space-panel {
    gap: 0.625rem;
    font-size: 0.75rem;
    color: var(--color-ink-700);
  }
  .fields {
    padding-top: 0.5rem;
    border-top: 1px solid var(--color-ink-200);
  }
  .fields :global(.number-field) {
    justify-content: space-between;
  }
  h3 {
    margin: 0;
    font-size: inherit;
    font-weight: 600;
    color: var(--color-ink-600);
  }
  .map {
    display: block;
    width: 100%;
    max-width: 16rem;
    height: auto;
    align-self: center;
    outline: 1px solid var(--color-ink-200);
    outline-offset: -1px;
    border-radius: 0.375rem;
    background: var(--color-ink-50);
    touch-action: none;
    user-select: none;
  }
  .flight-path {
    fill: none;
    stroke: var(--color-brand-400);
    stroke-width: 1.5;
  }
  .stop-dot {
    cursor: pointer;
    outline: none;
  }
  .stop-dot.dragging {
    cursor: grabbing;
  }
  .stop-dot line,
  .stop-dot circle {
    stroke: var(--color-ink-600);
    stroke-width: 1.5;
  }
  .stop-dot circle {
    fill: var(--color-ink-50);
  }
  .stop-dot.current circle,
  .stop-dot:focus-visible circle {
    fill: var(--color-brand-50);
    stroke: var(--color-brand-600);
    stroke-width: 2;
  }
  .stop-dot text {
    fill: var(--color-ink-700);
    font-size: 9px;
    text-anchor: middle;
    pointer-events: none;
  }
  button {
    align-self: flex-start;
    border: 1px solid var(--color-ink-200);
    border-radius: 0.375rem;
    background: var(--color-surface);
    color: var(--color-ink-800);
    padding: 0.3125rem 0.625rem;
    font-size: inherit;
    cursor: pointer;
  }
  button:hover:not(:disabled) {
    background: var(--color-ink-100);
  }
  button:disabled {
    color: var(--color-ink-400);
  }
  .field-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.5rem;
  }
  .toggle,
  input {
    cursor: pointer;
  }
</style>
