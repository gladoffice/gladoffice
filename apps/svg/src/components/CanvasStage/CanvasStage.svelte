<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import ShortcutsButton from '@gladoffice/ui/svelte/ShortcutsButton.svelte'
  import { setContext, untrack } from 'svelte'
  import { createRenderIdScope } from '../../io/render-ids'
  import { hasBackground } from '../../model/background'
  import { CanvasInteraction, penPath } from '../../hooks/CanvasInteraction.svelte'
  import { coarsePointer } from '../../hooks/coarse-pointer'
  import { getNodeWorldBBox } from '../../model/geometry'
  import {
    ZOOM_MAX,
    ZOOM_MIN,
    getEditor,
    type FitMode,
    type ToolName,
  } from '../../store/editor.svelte'
  import { ZOOM_STEP } from '../../hooks/useKeyboardShortcuts.svelte'
  import { normalizeLang, platformShortcuts } from '@gladoffice/i18n'
  import { loadTextFonts, textFaces } from '../../utils/text-fonts'
  import { ikTargetOf } from '../../store/bone-actions'
  import { boneParts } from '../BonesPanel/tree'
  import LayerContextMenu from '../LayersPanel/LayerContextMenu.svelte'
  import BoneOverlay from './BoneOverlay.svelte'
  import CanvasNode from './CanvasNode.svelte'
  import NodeEditOverlay from './NodeEditOverlay.svelte'
  import SceneDefs from './SceneDefs.svelte'
  import { RENDER_ID_PREFIX } from './scene'
  import SelectionOverlay from './SelectionOverlay.svelte'
  import ShapeAdjustHandles from './ShapeAdjustHandles.svelte'
  import SnapGuides from './SnapGuides.svelte'
  // the canvas scrollbars load right after the canvas first shows, in no first open
  // (docs/spec/editors.md, Canvas scrollbars)
  const scrollbars = import('@gladoffice/ui/svelte/CanvasScrollbars.svelte')

  const editor = getEditor()
  const { t } = editor
  // Several tabs share one page: the artboard clip id must be this tab's own.
  const uid = $props.id()
  const clipId = `${uid}-artboard-clip`
  // Every other id the canvas renders gets this tab's prefix too.
  const idScope = createRenderIdScope(`${uid}-`)
  setContext(RENDER_ID_PREFIX, idScope.prefix)

  const project = $derived(editor.document.project)
  const artboardWidth = $derived(project.width)
  const artboardHeight = $derived(project.height)
  const displayProject = $derived(editor.displayProject)
  const renderProject = $derived(idScope.project(displayProject))
  const zoom = $derived(editor.viewport.zoom)
  const panX = $derived(editor.viewport.panX)
  const panY = $derived(editor.viewport.panY)
  const activeTool = $derived(editor.tool.active)
  // touch: the handles' hit targets grow to 44 px (docs/spec/svg-editor.md, Look)
  const pointer = coarsePointer()
  const coarse = $derived(pointer.current)
  const shownBones = $derived(editor.view.showBones ? editor.displayedBones : [])
  // Animate mode's view aids, loaded on the first toggle (svg-bones.md, Onion skin and motion paths)
  const animate = $derived(editor.mode.mode === 'animate')
  const showOnion = $derived(animate && editor.view.onionSkin)
  const showPaths = $derived(animate && editor.view.motionPaths)
  const animOverlay = () => import('../../anim-overlay')
  const accentBoneIds = $derived.by(() => {
    const id = editor.selection.selectedBoneId
    if (!id) return []
    const target = ikTargetOf(project, id)
    return target ? [id, target] : [id]
  })
  const selectedBoneParts = $derived.by(() => {
    const id = editor.selection.selectedBoneId
    const ids = id ? (boneParts(project).get(id) ?? []) : []
    return ids.map((part) => ({ id: part, box: getNodeWorldBBox(displayProject, part) }))
  })
  let workspace = $state<HTMLDivElement>()
  // A press focuses the canvas for its keys without a focus ring; a key shows it again
  // (docs/spec/svg-editor.md, Canvas focus), as on the timeline.
  let pointerFocused = $state(false)
  let svg = $state<SVGSVGElement>()
  const interaction = new CanvasInteraction(
    editor,
    () => workspace,
    () => svg,
    () => displayProject,
  )

  const cursorClass = $derived(
    interaction.isPanning
      ? 'is-panning'
      : interaction.spacePressed || activeTool === 'hand'
        ? 'is-pan-ready'
        : // the Shape tool draws like the Rectangle tool, with its crosshair
          [
            `is-tool-${interaction.cursorTool === 'shape' ? 'rect' : interaction.cursorTool}`,
            editor.tool.zoomOut && 'is-zoom-out',
          ],
  )
  const draftBox = $derived(
    interaction.shapeDraft && {
      x: Math.min(interaction.shapeDraft.start.x, interaction.shapeDraft.end.x),
      y: Math.min(interaction.shapeDraft.start.y, interaction.shapeDraft.end.y),
      width: Math.abs(interaction.shapeDraft.end.x - interaction.shapeDraft.start.x),
      height: Math.abs(interaction.shapeDraft.end.y - interaction.shapeDraft.start.y),
    },
  )
  const penPreviewAnchors = $derived(
    interaction.penPointer && interaction.penAnchors.length > 0
      ? [
          ...interaction.penAnchors,
          {
            point: interaction.penPointer,
            in: interaction.penPointer,
            out: interaction.penPointer,
          },
        ]
      : interaction.penAnchors,
  )

  // One hint line for the active drawing tool (docs/spec/svg-editor.md, Drawing tools).
  const TOOL_HINTS: Partial<Record<ToolName, string>> = {
    rect: 'canvas.hint.shape',
    ellipse: 'canvas.hint.shape',
    shape: 'canvas.hint.shape',
    line: 'canvas.hint.line',
    polygon: 'canvas.hint.polygon',
    pen: 'canvas.hint.pen',
    text: 'canvas.hint.text',
  }
  const toolHint = $derived(TOOL_HINTS[activeTool])
  // The empty-canvas card steps aside as soon as a tool or a draft is in use, so it never
  // covers what is being drawn (docs/spec/svg-editor.md, Empty canvas).
  const showEmptyCard = $derived(
    Object.keys(project.nodes).length === 0 &&
      activeTool === 'select' &&
      !interaction.shapeDraft &&
      !interaction.textDraft &&
      !interaction.boneDraft &&
      interaction.polygonPoints.length === 0 &&
      interaction.penAnchors.length === 0,
  )
  const polygonPreview = $derived(
    interaction.polygonPointer
      ? [...interaction.polygonPoints, interaction.polygonPointer]
      : interaction.polygonPoints,
  )

  // The GladOffice fonts the text names load for the canvas, once per change of faces
  // (docs/spec/svg-editor.md, Text).
  const textFontKey = $derived(JSON.stringify(textFaces(project)))
  $effect(() => {
    if (textFontKey !== '[]') untrack(() => void loadTextFonts(project))
  })

  // The canvas's size and the artboard on it, for the scrollbars (docs/spec/svg-editor.md,
  // Zoom): the artboard is centred on the canvas, moved by the pan.
  let viewSize = $state({ width: 0, height: 0 })
  $effect(() => {
    const el = workspace
    if (!el || typeof ResizeObserver === 'undefined') return
    const measure = () => (viewSize = { width: el.clientWidth, height: el.clientHeight })
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(el)
    return () => observer.disconnect()
  })
  const artboardBox = $derived({
    x: viewSize.width / 2 + panX - (artboardWidth * zoom) / 2,
    y: viewSize.height / 2 + panY - (artboardHeight * zoom) / 2,
    width: artboardWidth * zoom,
    height: artboardHeight * zoom,
  })

  // A new artboard size fits the view once, as soon as the workspace has a size.
  $effect(() => {
    const width = artboardWidth
    const height = artboardHeight
    /**
     * no mode: the fit an artboard comes up with, never above 100 %; Fit width & height
     * and Fit width as in the design editor, up to 200 % (docs/spec/svg-editor.md, Zoom)
     */
    const fit = (mode?: FitMode) => {
      if (!workspace || workspace.clientWidth <= 112 || workspace.clientHeight <= 194) return null
      const availableWidth = Math.max(100, workspace.clientWidth - 112)
      const availableHeight = Math.max(100, workspace.clientHeight - 194)
      const zoom = Math.min(
        mode ? 2 : 1,
        availableWidth / width,
        mode === 'width' ? Infinity : availableHeight / height,
      )
      // a fitted width taller than the view starts at its top, where a fitted page would
      const over = height * zoom - availableHeight
      return { zoom, panX: 0, panY: over > 0 ? over / 2 : 0 }
    }

    editor.viewport.fitHandler = fit
    let fittedOnce = false
    const applyInitialFit = () => {
      if (fittedOnce) return
      const fitted = fit()
      if (!fitted) return
      fittedOnce = true
      editor.viewport.setViewport(fitted.zoom, fitted.panX, fitted.panY)
    }
    const frame = requestAnimationFrame(applyInitialFit)
    const observer =
      typeof ResizeObserver === 'undefined' || !workspace
        ? null
        : new ResizeObserver(applyInitialFit)
    if (workspace) observer?.observe(workspace)

    return () => {
      cancelAnimationFrame(frame)
      observer?.disconnect()
      editor.viewport.fitHandler = null
    }
  })

  // A mode change shows or hides the timeline: fit the artboard into the new view, once
  // the layout has settled.
  let fittedMode = editor.mode.mode
  $effect(() => {
    const mode = editor.mode.mode
    if (mode === fittedMode) return
    fittedMode = mode
    const frame = requestAnimationFrame(() => {
      const fitted = editor.viewport.fitHandler?.()
      if (fitted) editor.viewport.setViewport(fitted.zoom, fitted.panX, fitted.panY)
    })
    return () => cancelAnimationFrame(frame)
  })

  /** the shared zoom group (`@gladoffice/ui`), out of the editor's first open (Budgets) */
  const zoomGroup = import('@gladoffice/ui/svelte/ZoomGroup.svelte')
  /** Hand and Zoom before Zoom out (editors.md, View tools): only the editors that show them load them */
  const viewTools = import('@gladoffice/ui/svelte/ViewTools.svelte')
</script>

<main class="canvas-stage">
  <!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_static_element_interactions -->
  <div
    bind:this={workspace}
    class={['canvas-viewport', cursorClass, pointerFocused && 'is-pointer-focused']}
    aria-label={t('canvas.viewport')}
    tabindex="0"
    data-file-drop
    onpointerdowncapture={(event) => {
      pointerFocused = true
      event.currentTarget.focus({ preventScroll: true })
    }}
    onkeydown={() => {
      pointerFocused = false
    }}
    onfocusout={(event) => {
      if (!event.currentTarget.contains(event.relatedTarget as Node | null)) pointerFocused = false
    }}
    onpointerdown={interaction.onPointerDown}
    onpointermove={interaction.onPointerMove}
    onpointerup={interaction.onPointerUp}
    onpointercancel={interaction.onPointerUp}
    ondblclick={interaction.onDoubleClick}
    onwheel={interaction.onWheel}
    oncontextmenu={interaction.onContextMenu}
    ondragover={interaction.onDragOver}
    ondrop={interaction.onDrop}
  >
    <div
      class="artboard-label"
      style:left="calc(50% + {panX - (project.width * zoom) / 2}px)"
      style:top="calc(50% + {panY - (project.height * zoom) / 2 - 20}px)"
    >
      {t('canvas.artboardLabel', { width: project.width, height: project.height })}
    </div>
    <svg
      bind:this={svg}
      class={['artboard', !hasBackground(project.background) && 'is-transparent']}
      aria-label={t('canvas.artboardAria', { width: project.width, height: project.height })}
      role="img"
      viewBox="0 0 {project.width} {project.height}"
      style:left="calc(50% + {panX}px)"
      style:top="calc(50% + {panY}px)"
      style:width="{project.width * zoom}px"
      style:height="{project.height * zoom}px"
    >
      <SceneDefs project={renderProject} />
      <defs>
        <clipPath id={clipId}>
          <rect width={project.width} height={project.height} />
        </clipPath>
      </defs>
      <rect
        class="artboard-background"
        width={project.width}
        height={project.height}
        fill={project.background}
      />
      <g clip-path="url(#{clipId})">
        {#if showOnion}
          {#await animOverlay() then { OnionSkin }}
            <OnionSkin width={project.width} height={project.height} />
          {:catch}
            <!-- offline without the overlay: nothing to draw -->
          {/await}
        {/if}
        {#each project.rootIds as id (id)}
          <CanvasNode nodes={renderProject.nodes} {id} />
        {/each}
      </g>
      {#if interaction.shapeDraft && draftBox}
        <g class="drawing-preview" pointer-events="none">
          {#if interaction.shapeDraft.tool === 'rect' || interaction.shapeDraft.tool === 'shape'}
            <rect x={draftBox.x} y={draftBox.y} width={draftBox.width} height={draftBox.height} />
          {:else if interaction.shapeDraft.tool === 'ellipse'}
            <ellipse
              cx={draftBox.x + draftBox.width / 2}
              cy={draftBox.y + draftBox.height / 2}
              rx={draftBox.width / 2}
              ry={draftBox.height / 2}
            />
          {:else}
            <line
              x1={interaction.shapeDraft.start.x}
              y1={interaction.shapeDraft.start.y}
              x2={interaction.shapeDraft.end.x}
              y2={interaction.shapeDraft.end.y}
            />
          {/if}
        </g>
      {/if}
      {#if interaction.polygonPoints.length > 0}
        <g class="path-draft" pointer-events="none">
          <polyline points={polygonPreview.map((point) => `${point.x},${point.y}`).join(' ')} />
          {#each interaction.polygonPoints as point, index (`${point.x}-${point.y}-${index}`)}
            <circle
              class={index === 0 ? 'is-first' : ''}
              cx={point.x}
              cy={point.y}
              r={index === 0 ? 5 / zoom : 3.5 / zoom}
            />
          {/each}
        </g>
      {/if}
      {#if penPreviewAnchors.length > 0}
        <g class="path-draft" pointer-events="none">
          <path
            d={penPath(penPreviewAnchors)}
            transform="translate({penPreviewAnchors[0].point.x} {penPreviewAnchors[0].point.y})"
          />
          {#each interaction.penAnchors as anchor, index (`${anchor.point.x}-${anchor.point.y}-${index}`)}
            <g>
              {#if anchor.in.x !== anchor.point.x || anchor.in.y !== anchor.point.y}
                <line
                  class="bezier-handle-line"
                  x1={anchor.in.x}
                  y1={anchor.in.y}
                  x2={anchor.out.x}
                  y2={anchor.out.y}
                />
                <circle class="bezier-control" cx={anchor.in.x} cy={anchor.in.y} r={3 / zoom} />
                <circle class="bezier-control" cx={anchor.out.x} cy={anchor.out.y} r={3 / zoom} />
              {/if}
              <circle
                class={index === 0 ? 'is-first' : ''}
                cx={anchor.point.x}
                cy={anchor.point.y}
                r={index === 0 ? 5 / zoom : 3.5 / zoom}
              />
            </g>
          {/each}
        </g>
      {/if}
      {#if showPaths}
        {#await animOverlay() then { MotionPaths }}
          <MotionPaths {zoom} />
        {:catch}
          <!-- offline without the overlay: nothing to draw -->
        {/await}
      {/if}
      {#if interaction.marquee}
        <rect
          class="selection-marquee"
          x={interaction.marquee.x}
          y={interaction.marquee.y}
          width={interaction.marquee.width}
          height={interaction.marquee.height}
          pointer-events="none"
          vector-effect="non-scaling-stroke"
        />
      {/if}
      {#if interaction.boneDraft}
        <g class="drawing-preview" pointer-events="none">
          <line
            x1={interaction.boneDraft.start.x}
            y1={interaction.boneDraft.start.y}
            x2={interaction.boneDraft.end.x}
            y2={interaction.boneDraft.end.y}
          />
        </g>
      {/if}
      {#if interaction.selectionBBox}
        <SelectionOverlay bbox={interaction.selectionBBox} {zoom} {coarse} />
      {/if}
      <ShapeAdjustHandles
        project={displayProject}
        {zoom}
        toProjectPoint={interaction.toProjectPoint}
      />
      {#if interaction.snapGuides.length > 0}
        <SnapGuides guides={interaction.snapGuides} />
      {/if}
      <!-- above the selection handles: a bone's tip wins over a part's handle (svg-bones.md) -->
      {#if shownBones.length > 0}
        <BoneOverlay
          bones={shownBones}
          accentIds={accentBoneIds}
          parts={selectedBoneParts}
          {zoom}
          {coarse}
        />
      {/if}
      {#if activeTool === 'node'}
        <NodeEditOverlay
          paths={interaction.nodeEditing.editedPaths}
          selected={editor.nodeEdit.selected}
          {zoom}
          {coarse}
        />
      {/if}
      <rect
        class="artboard-border"
        width={project.width}
        height={project.height}
        fill="none"
        pointer-events="none"
        vector-effect="non-scaling-stroke"
      />
    </svg>

    {#if interaction.textDraft}
      <input
        class="canvas-text-editor"
        aria-label={t('canvas.textContent')}
        value={interaction.textDraft.value}
        style:left="calc(50% + {panX +
          (interaction.textDraft.point.x - project.width / 2) * zoom}px)"
        style:top="calc(50% + {panY +
          (interaction.textDraft.point.y - project.height / 2) * zoom}px)"
        style:font-size="{Math.max(12, (interaction.textDraft.fontSize ?? 32) * zoom)}px"
        onfocus={(event) => event.currentTarget.select()}
        onpointerdown={(event) => event.stopPropagation()}
        oninput={(event) => interaction.setTextValue(event.currentTarget.value)}
        onkeydown={(event) => {
          if (event.key === 'Enter') {
            event.preventDefault()
            event.currentTarget.blur()
          }
          if (event.key === 'Escape') {
            event.preventDefault()
            event.currentTarget.dataset.cancelled = 'true'
            interaction.cancelText()
          }
        }}
        onblur={(event) => {
          if (event.currentTarget.dataset.cancelled !== 'true')
            interaction.commitText(event.currentTarget.value)
        }}
        {@attach (input) => input.focus()}
      />
    {/if}

    {#if showEmptyCard}
      <div class="canvas-empty-state">
        <strong>{t('canvas.emptyTitle')}</strong>
        <span>{t('canvas.emptyHint')}</span>
      </div>
    {/if}

    {#if editor.timeline.autoKey}<div class="auto-key-canvas-status">
        {t('canvas.autoKeyOn')}
      </div>{/if}

    {#if toolHint}
      <div class="canvas-hints" role="status">{t(toolHint)}</div>
    {/if}

    {#if interaction.contextMenu}
      <LayerContextMenu
        {...interaction.contextMenu}
        onClose={() => {
          interaction.contextMenu = null
        }}
      />
    {/if}

    {#await scrollbars then { default: CanvasScrollbars }}
      <CanvasScrollbars
        view={viewSize}
        content={artboardBox}
        margin={56}
        onPan={(dx, dy) => editor.viewport.setViewport(zoom, panX + dx, panY + dy)}
      />
    {/await}

    <!-- the shared zoom group, loaded after the editor's first open (svg-editor.md, Zoom) -->
    <div
      class="zoom-controls"
      role="group"
      aria-label={t('canvas.zoomControls')}
      onpointerdown={(event) => event.stopPropagation()}
    >
      <!-- the last control before Zoom out (docs/spec/editors.md, Keyboard shortcuts button) -->
      <ShortcutsButton
        label={t('shortcuts.title')}
        keys={t('shortcuts.keys.open')}
        onclick={() => (editor.view.shortcutsOpen = true)}
      />
      {#await Promise.all( [zoomGroup, viewTools] ) then [{ default: ZoomGroup }, { default: ViewTools }]}
        <ZoomGroup
          {zoom}
          min={ZOOM_MIN}
          max={ZOOM_MAX}
          labels={{
            zoom: t('canvas.zoomSlider'),
            zoomOut: t('canvas.zoomOut'),
            zoomIn: t('canvas.zoomIn'),
            zoomLevel: t('canvas.zoomLevel'),
            fitWidth: t('canvas.fitWidth'),
            fitPage: t('canvas.fitPage'),
          }}
          tip={(label, keys) => ({
            title: keys
              ? `${label} (${platformShortcuts(keys, normalizeLang(editor.locale))})`
              : label,
          })}
          onZoomTo={(next) => editor.viewport.zoomTo(next)}
          onZoomOut={() => editor.viewport.zoomTo(zoom / ZOOM_STEP)}
          onZoomIn={() => editor.viewport.zoomTo(zoom * ZOOM_STEP)}
          onFitWidth={() => editor.viewport.zoomToFit('width')}
          onFitPage={() => editor.viewport.zoomToFit('page')}
          class="zoom-group"
          buttonClass="zoom-button"
          sliderClass="zoom-slider"
          percentClass="zoom-percent"
          fieldClass="zoom-percent"
        >
          {#snippet before()}
            <!-- Hand and Zoom, before Zoom out (svg-editor.md, Zoom; editors.md, View tools) -->
            <ViewTools
              tool={activeTool === 'hand' || activeTool === 'zoom' ? activeTool : null}
              zoomOut={editor.tool.zoomOut}
              labels={{
                hand: t('tool.pan'),
                zoom: t('shortcuts.zoomTool'),
                zoomIn: t('canvas.zoomIn'),
                zoomOut: t('canvas.zoomOut'),
              }}
              titles={{
                hand: t('tool.tooltip', {
                  tool: t('tool.pan'),
                  shortcut: t('shortcuts.keys.hand'),
                }),
                zoom: t('tool.tooltip', {
                  tool: t('shortcuts.zoomTool'),
                  shortcut: t('shortcuts.keys.zoomTool'),
                }),
              }}
              onHand={() => editor.tool.setTool('hand')}
              onZoom={() => editor.tool.setTool('zoom')}
              onZoomMode={(out) => (editor.tool.zoomOut = out)}
              commands={{
                hand: 'svg.tool.hand',
                zoomIn: 'svg.zoomTool.in',
                zoomOut: 'svg.zoomTool.out',
              }}
              buttonClass="zoom-button view-tool"
            />
          {/snippet}
        </ZoomGroup>
      {/await}
    </div>
  </div>
</main>
