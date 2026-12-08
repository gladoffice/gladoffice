<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- The status bar's zoom group, like PowerPoint's: zoom out, the slider with 100 % at its
     centre tick, zoom in, the editable percentage, fit width, fit viewport (a website or an
     app) and fit width & height (docs/spec/editors.md, Status bar zoom group; PDF status bar
     zoom group).
     Shared by the artboard editors and the PDF editor: the zoom, its limits, the labels, the
     tooltip attributes, the classes and the actions come in as props, so the component knows
     neither app's stores, strings nor styling. Docs and Sheets use it too; a group without
     fit actions (Sheets) shows no fit buttons. -->
<script module lang="ts">
  // the shared zoom keys come with the group (docs/spec/editors.md, Zoom keys): an editor
  // that loads the group after its first open (Music, the image editor, SVG) gets its
  // keys from this chunk, so no first open grows
  export { editorZoomKey, zoomKey } from '../zoom-keys'
</script>

<script lang="ts">
  import { tick, type Snippet } from 'svelte'
  import { positionToZoom, zoomToPosition } from '../zoom-slider'

  /** the shortcuts of the fits, in ⌘ notation (`platformShortcuts` shows them) */
  const ZOOM_KEYS = { fitWidth: '⌥⌘0', fitViewport: '⌥⌘2', fitPage: '⌘0' } as const

  interface ZoomGroupLabels {
    /** the slider */
    zoom: string
    zoomOut: string
    zoomIn: string
    /** the percentage */
    zoomLevel: string
    /** needed with onFitWidth */
    fitWidth?: string
    /** needed with onFitViewport */
    fitViewport?: string
    /** needed with onFitPage */
    fitPage?: string
  }

  let {
    zoom,
    min,
    max,
    labels,
    tip,
    onZoomTo,
    onZoomOut,
    onZoomIn,
    onFitWidth,
    onFitViewport,
    onFitPage,
    fit,
    iconSize = 14,
    class: className = '',
    buttonClass = '',
    pressedClass = '',
    sliderClass = 'flex',
    percentClass = '',
    fieldClass = '',
    optionalClass = '',
    before,
  }: {
    /** the zoom, 1 = 100 % */
    zoom: number
    min: number
    max: number
    labels: ZoomGroupLabels
    /** a control's tooltip attributes from its name and, for the fits and 100 %, its
     *  shortcut (`ZOOM_KEYS`): `{ title }`, or ScreenTip `data-tip` attributes */
    tip: (label: string, keys?: string) => Record<string, string>
    /** zoom to this (the app clamps) */
    onZoomTo: (zoom: number) => void
    onZoomOut: () => void
    onZoomIn: () => void
    /** leave out for no Fit width button */
    onFitWidth?: () => void
    /** leave out for no Fit viewport button (only a website or an app has a viewport) */
    onFitViewport?: () => void
    /** leave out for no Fit width & height button */
    onFitPage?: () => void
    /** the fit in force, shown pressed; leave out when fits are one-off actions */
    fit?: 'width' | 'viewport' | 'page' | null
    iconSize?: number
    /** the group's own classes */
    class?: string
    /** every icon button's classes */
    buttonClass?: string
    /** added to a pressed fit button */
    pressedClass?: string
    /** the slider's display (`flex`, `hidden sm:flex`) and any extra classes */
    sliderClass?: string
    percentClass?: string
    fieldClass?: string
    /** added to Fit width, the control a very narrow bar may hide */
    optionalClass?: string
    /** controls before Zoom out (the artboard editors' Present) */
    before?: Snippet
  } = $props()

  /** icons in lucide's 24 × 24, stroke 2 style */
  type IconNode = [string, Record<string, string>][]
  const MINUS: IconNode = [['path', { d: 'M5 12h14' }]]
  const PLUS: IconNode = [
    ['path', { d: 'M5 12h14' }],
    ['path', { d: 'M12 5v14' }],
  ]
  /** Fit width, "|<>|": lucide's move-horizontal arrow between two bars */
  const FIT_WIDTH: IconNode = [
    ['path', { d: 'M3 5v14' }],
    ['path', { d: 'M21 5v14' }],
    ['path', { d: 'M7 12h10' }],
    ['path', { d: 'm10 9-3 3 3 3' }],
    ['path', { d: 'm14 9 3 3-3 3' }],
  ]
  /** Fit viewport: lucide's fullscreen, a screen inside four corner marks */
  const FIT_VIEWPORT: IconNode = [
    ['path', { d: 'M3 7V5a2 2 0 0 1 2-2h2' }],
    ['path', { d: 'M17 3h2a2 2 0 0 1 2 2v2' }],
    ['path', { d: 'M21 17v2a2 2 0 0 1-2 2h-2' }],
    ['path', { d: 'M7 21H5a2 2 0 0 1-2-2v-2' }],
    ['rect', { x: '7', y: '8', width: '10', height: '8', rx: '1' }],
  ]
  /** Fit page: a square with lucide move's arrows pointing out on all four sides */
  const FIT_PAGE: IconNode = [
    ['rect', { x: '8', y: '8', width: '8', height: '8', rx: '1' }],
    ['path', { d: 'M12 5V2' }],
    ['path', { d: 'm9.5 4.5 2.5-2.5 2.5 2.5' }],
    ['path', { d: 'M12 19v3' }],
    ['path', { d: 'm9.5 19.5 2.5 2.5 2.5-2.5' }],
    ['path', { d: 'M5 12H2' }],
    ['path', { d: 'm4.5 9.5-2.5 2.5 2.5 2.5' }],
    ['path', { d: 'M19 12h3' }],
    ['path', { d: 'm19.5 9.5 2.5 2.5-2.5 2.5' }],
  ]

  const percent = $derived(Math.round(zoom * 100))

  // the slider
  let track = $state<HTMLElement>()
  const zoomAt = (clientX: number) => {
    const r = track!.getBoundingClientRect()
    if (r.width) onZoomTo(positionToZoom((clientX - r.left) / r.width, min, max))
  }
  const keys: Record<string, () => void> = {
    ArrowLeft: () => onZoomOut(),
    ArrowDown: () => onZoomOut(),
    ArrowRight: () => onZoomIn(),
    ArrowUp: () => onZoomIn(),
    Home: () => onZoomTo(min),
    End: () => onZoomTo(max),
  }

  // the percentage: null shows the label, a string is being typed
  let typed = $state<string | null>(null)
  let field = $state<HTMLInputElement>()
  async function editPercent() {
    typed = String(percent)
    await tick()
    field?.focus()
    field?.select()
  }
  /** apply the typed percent (the app clamps); no number, another unit (`50px`) or no change
   *  restores. Not the shared unit parser: this group is in most first opens. */
  function applyPercent() {
    if (typed === null) return
    const m = /^\s*([+-]?(?:\d+(?:[.,]\d*)?|[.,]\d+))\s*[%％]?\s*$/.exec(typed)
    const n = m ? Number(m[1]!.replace(',', '.')) : NaN
    typed = null
    if (Number.isFinite(n) && n !== percent) onZoomTo(n / 100)
  }
  const uid = $props.id()

  const pressed = (on: boolean) => (fit === undefined ? undefined : on)
</script>

{#snippet icon(nodes: IconNode)}
  <svg
    xmlns="http://www.w3.org/2000/svg"
    width={iconSize}
    height={iconSize}
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    stroke-width="2"
    stroke-linecap="round"
    stroke-linejoin="round"
    aria-hidden="true"
  >
    {#each nodes as [tag, attrs], i (i)}
      <svelte:element this={tag} {...attrs} />
    {/each}
  </svg>
{/snippet}

<div data-zoom-group class={className}>
  {@render before?.()}
  <button
    type="button"
    aria-label={labels.zoomOut}
    data-command="zoom.out"
    {...tip(labels.zoomOut)}
    class={buttonClass}
    onclick={onZoomOut}>{@render icon(MINUS)}</button
  >
  <div
    role="slider"
    tabindex="0"
    aria-label={labels.zoom}
    data-command="zoom.slider"
    {...tip(labels.zoom)}
    aria-valuemin={Math.round(min * 100)}
    aria-valuemax={Math.round(max * 100)}
    aria-valuenow={percent}
    aria-valuetext={`${percent}%`}
    aria-orientation="horizontal"
    class="zoom-slider {sliderClass}"
    onpointerdown={(e) => {
      if (e.button !== 0) return
      e.currentTarget.setPointerCapture?.(e.pointerId)
      zoomAt(e.clientX)
    }}
    onpointermove={(e) => {
      if (e.buttons & 1 && e.currentTarget.hasPointerCapture?.(e.pointerId) !== false)
        zoomAt(e.clientX)
    }}
    onkeydown={(e) => {
      const run = keys[e.key]
      if (!run || e.altKey || e.ctrlKey || e.metaKey) return
      e.preventDefault()
      // the slider's keys never reach the editor's shortcuts (an arrow would nudge)
      e.stopPropagation()
      run()
    }}
  >
    <div bind:this={track} data-zoom-track class="zoom-track">
      <span class="zoom-line"></span>
      <span class="zoom-tick"></span>
      <span class="zoom-thumb" style:left="{zoomToPosition(zoom, min, max) * 100}%"></span>
    </div>
  </div>
  <button
    type="button"
    aria-label={labels.zoomIn}
    data-command="zoom.in"
    {...tip(labels.zoomIn)}
    class={buttonClass}
    onclick={onZoomIn}>{@render icon(PLUS)}</button
  >
  {#if typed === null}
    <button
      type="button"
      data-zoom-percent
      data-command="zoom.level"
      data-picker
      aria-label="{labels.zoomLevel} {percent}%"
      {...tip(labels.zoomLevel)}
      class={percentClass}
      onclick={editPercent}
    >
      {percent}%
    </button>
  {:else}
    <span class="zoom-field-box"
      ><input
        bind:this={field}
        bind:value={typed}
        data-zoom-percent-field
        type="text"
        inputmode="decimal"
        aria-label={labels.zoomLevel}
        aria-describedby="{uid}-unit"
        {...tip(labels.zoomLevel)}
        class={fieldClass}
        onkeydown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault()
            applyPercent()
          } else if (e.key === 'Escape') {
            e.preventDefault()
            e.stopPropagation()
            typed = null
          }
        }}
        onblur={applyPercent}
      /><span id="{uid}-unit" class="zoom-field-unit" aria-hidden="true">%</span></span
    >
  {/if}
  {#if onFitWidth}
    <button
      type="button"
      aria-label={labels.fitWidth}
      data-command="zoom.fit-width"
      {...tip(labels.fitWidth ?? '', ZOOM_KEYS.fitWidth)}
      aria-pressed={pressed(fit === 'width')}
      class="{buttonClass} {optionalClass} {fit === 'width' ? pressedClass : ''}"
      onclick={onFitWidth}>{@render icon(FIT_WIDTH)}</button
    >
  {/if}
  {#if onFitViewport}
    <button
      type="button"
      aria-label={labels.fitViewport}
      data-command="zoom.fit-viewport"
      {...tip(labels.fitViewport ?? '', ZOOM_KEYS.fitViewport)}
      aria-pressed={pressed(fit === 'viewport')}
      class="{buttonClass} {fit === 'viewport' ? pressedClass : ''}"
      onclick={onFitViewport}>{@render icon(FIT_VIEWPORT)}</button
    >
  {/if}
  {#if onFitPage}
    <button
      type="button"
      aria-label={labels.fitPage}
      data-command="zoom.fit-page"
      {...tip(labels.fitPage ?? '', ZOOM_KEYS.fitPage)}
      aria-pressed={pressed(fit === 'page')}
      class="{buttonClass} {fit === 'page' ? pressedClass : ''}"
      onclick={onFitPage}>{@render icon(FIT_PAGE)}</button
    >
  {/if}
</div>

<style>
  /* the % stays inside the field while it is edited, against the number (shell.md, Units
     inside number fields); it takes no pointer and typing never changes it */
  .zoom-field-box {
    position: relative;
    display: inline-flex;
    align-items: center;
  }
  .zoom-field-box input {
    padding-inline-end: calc(4px + 0.85em);
    text-align: end;
  }
  .zoom-field-unit {
    position: absolute;
    inset-inline-end: 4px;
    color: var(--text-secondary);
    pointer-events: none;
    user-select: none;
  }
  .zoom-slider {
    /* no display here: unlayered component CSS would beat the app's utility classes, so
       the app gives it (`flex`, or `hidden sm:flex`) in sliderClass */
    position: relative;
    flex-shrink: 0;
    align-items: center;
    width: 96px;
    height: 28px;
    padding: 0 6px;
    border-radius: var(--radius-md);
    cursor: pointer;
    touch-action: none;
    outline: none;
  }
  .zoom-slider:focus-visible {
    box-shadow: 0 0 0 2px var(--accent);
  }
  .zoom-track {
    position: relative;
    width: 100%;
    height: 100%;
  }
  .zoom-track > span {
    position: absolute;
    top: 50%;
  }
  .zoom-line {
    inset-inline: 0;
    height: 1px;
    transform: translateY(-50%);
    background: var(--text-tertiary);
  }
  .zoom-tick {
    left: 50%;
    width: 1px;
    height: 10px;
    transform: translate(-50%, -50%);
    background: var(--text-secondary);
  }
  .zoom-thumb {
    width: 6px;
    height: 12px;
    border-radius: 2px;
    transform: translate(-50%, -50%);
    background: var(--text-primary);
  }
</style>
