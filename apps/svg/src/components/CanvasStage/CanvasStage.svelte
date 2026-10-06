<script lang="ts">
  import { CanvasInteraction, penPath } from '../../hooks/CanvasInteraction.svelte'
  import { t } from '../../i18n'
  import { INTRO_SAMPLE_PROJECT_ID } from '../../samples/intro'
  import {
    documentState,
    getDisplayProject,
    modeState,
    nodeEditState,
    timelineState,
    toolState,
    viewportState,
  } from '../../store/reactive.svelte'
  import { setViewportFitHandler, useViewportStore } from '../../store/viewport'
  import { isSupportedDocumentFile, openDocumentFile } from '../../utils/file-operations'
  import Icon from '../Icon.svelte'
  import CanvasNode from './CanvasNode.svelte'
  import NodeEditOverlay from './NodeEditOverlay.svelte'
  import SceneDefs from './SceneDefs.svelte'
  import SelectionOverlay from './SelectionOverlay.svelte'

  const project = $derived(documentState.current.project)
  const artboardWidth = $derived(project.width)
  const artboardHeight = $derived(project.height)
  const displayProject = $derived(getDisplayProject())
  const zoom = $derived(viewportState.current.zoom)
  const panX = $derived(viewportState.current.panX)
  const panY = $derived(viewportState.current.panY)
  const activeTool = $derived(toolState.current.active)
  const designMode = $derived(modeState.current.mode === 'design')
  let workspace = $state<HTMLDivElement>()
  let svg = $state<SVGSVGElement>()
  let dragDepth = 0
  let fileDragActive = $state(false)
  let dismissedHintProject = $state<string | null>(null)
  const interaction = new CanvasInteraction(() => workspace, () => svg, () => displayProject)

  const cursorClass = $derived(interaction.isPanning
    ? 'is-panning'
    : interaction.spacePressed || activeTool === 'hand'
      ? 'is-pan-ready'
      : `is-tool-${interaction.cursorTool}`)
  const draftBox = $derived(interaction.shapeDraft && {
    x: Math.min(interaction.shapeDraft.start.x, interaction.shapeDraft.end.x),
    y: Math.min(interaction.shapeDraft.start.y, interaction.shapeDraft.end.y),
    width: Math.abs(interaction.shapeDraft.end.x - interaction.shapeDraft.start.x),
    height: Math.abs(interaction.shapeDraft.end.y - interaction.shapeDraft.start.y),
  })
  const penPreviewAnchors = $derived(interaction.penPointer && interaction.penAnchors.length > 0
    ? [...interaction.penAnchors, {
        point: interaction.penPointer,
        in: interaction.penPointer,
        out: interaction.penPointer,
      }]
    : interaction.penAnchors)

  // A new artboard size fits the view once, as soon as the workspace has a size.
  $effect(() => {
    const width = artboardWidth
    const height = artboardHeight
    const fit = () => {
      if (!workspace || workspace.clientWidth <= 112 || workspace.clientHeight <= 194) return null
      const availableWidth = Math.max(100, workspace.clientWidth - 112)
      const availableHeight = Math.max(100, workspace.clientHeight - 194)
      return {
        zoom: Math.min(1, availableWidth / width, availableHeight / height),
        panX: 0,
        panY: 0,
      }
    }

    setViewportFitHandler(fit)
    let fittedOnce = false
    const applyInitialFit = () => {
      if (fittedOnce) return
      const fitted = fit()
      if (!fitted) return
      fittedOnce = true
      useViewportStore.getState().setViewport(fitted.zoom, fitted.panX, fitted.panY)
    }
    const frame = requestAnimationFrame(applyInitialFit)
    const observer = typeof ResizeObserver === 'undefined' || !workspace ? null : new ResizeObserver(applyInitialFit)
    if (workspace) observer?.observe(workspace)

    return () => {
      cancelAnimationFrame(frame)
      observer?.disconnect()
      setViewportFitHandler(null)
    }
  })

  function zoomFromCenter(factor: number) {
    if (!workspace) return
    interaction.zoomAtViewportPoint(zoom * factor, workspace.clientWidth / 2, workspace.clientHeight / 2)
  }

  function hasFiles(event: DragEvent): boolean {
    return event.dataTransfer?.types.includes('Files') ?? false
  }
</script>

<main class="canvas-stage">
  <!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_static_element_interactions -->
  <div
    bind:this={workspace}
    class="canvas-viewport {cursorClass}"
    aria-label={t('canvas.viewport')}
    tabindex="0"
    onpointerdowncapture={(event) => event.currentTarget.focus({ preventScroll: true })}
    onpointerdown={interaction.onPointerDown}
    onpointermove={interaction.onPointerMove}
    onpointerup={interaction.onPointerUp}
    onpointercancel={interaction.onPointerUp}
    ondblclick={interaction.onDoubleClick}
    onwheel={interaction.onWheel}
    ondragenter={(event) => {
      if (!hasFiles(event)) return
      event.preventDefault()
      dragDepth += 1
      fileDragActive = true
    }}
    ondragover={(event) => {
      if (!hasFiles(event)) return
      event.preventDefault()
      event.dataTransfer!.dropEffect = 'copy'
    }}
    ondragleave={(event) => {
      if (!hasFiles(event)) return
      dragDepth = Math.max(0, dragDepth - 1)
      if (dragDepth === 0) fileDragActive = false
    }}
    ondrop={(event) => {
      event.preventDefault()
      dragDepth = 0
      fileDragActive = false
      const file = Array.from(event.dataTransfer?.files ?? []).find(isSupportedDocumentFile)
      if (file) void openDocumentFile(file)
    }}
  >
    <div
      class="artboard-label"
      style:left="calc(50% + {panX - project.width * zoom / 2}px)"
      style:top="calc(50% + {panY - project.height * zoom / 2 - 20}px)"
    >{t('canvas.artboardLabel', { width: project.width, height: project.height })}</div>
    <svg
      bind:this={svg}
      class="artboard"
      aria-label={t('canvas.artboardAria', { width: project.width, height: project.height })}
      role="img"
      viewBox="0 0 {project.width} {project.height}"
      style:left="calc(50% + {panX}px)"
      style:top="calc(50% + {panY}px)"
      style:width="{project.width * zoom}px"
      style:height="{project.height * zoom}px"
    >
      <SceneDefs project={displayProject} />
      <defs>
        <clipPath id="canvas-artboard-clip">
          <rect width={project.width} height={project.height} />
        </clipPath>
      </defs>
      <rect class="artboard-background" width={project.width} height={project.height} fill={project.background} />
      <g clip-path="url(#canvas-artboard-clip)">
        {#each project.rootIds as id (id)}
          <CanvasNode nodes={displayProject.nodes} {id} />
        {/each}
      </g>
      {#if interaction.shapeDraft && draftBox}
        <g class="drawing-preview" pointer-events="none">
          {#if interaction.shapeDraft.tool === 'rect'}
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
          <polyline points={interaction.polygonPoints.map((point) => `${point.x},${point.y}`).join(' ')} />
          {#each interaction.polygonPoints as point, index (`${point.x}-${point.y}-${index}`)}
            <circle class={index === 0 ? 'is-first' : ''} cx={point.x} cy={point.y} r={index === 0 ? 5 / zoom : 3.5 / zoom} />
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
                <line class="bezier-handle-line" x1={anchor.in.x} y1={anchor.in.y} x2={anchor.out.x} y2={anchor.out.y} />
                <circle class="bezier-control" cx={anchor.in.x} cy={anchor.in.y} r={3 / zoom} />
                <circle class="bezier-control" cx={anchor.out.x} cy={anchor.out.y} r={3 / zoom} />
              {/if}
              <circle class={index === 0 ? 'is-first' : ''} cx={anchor.point.x} cy={anchor.point.y} r={index === 0 ? 5 / zoom : 3.5 / zoom} />
            </g>
          {/each}
        </g>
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
      {#if interaction.selectionBBox}
        <SelectionOverlay bbox={interaction.selectionBBox} {zoom} />
      {/if}
      {#if activeTool === 'node'}
        <NodeEditOverlay paths={interaction.nodeEditing.editedPaths} selected={nodeEditState.current.selected} {zoom} />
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
        style:left="calc(50% + {panX + (interaction.textDraft.point.x - project.width / 2) * zoom}px)"
        style:top="calc(50% + {panY + (interaction.textDraft.point.y - project.height / 2) * zoom}px)"
        style:font-size="{Math.max(12, 32 * zoom)}px"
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
          if (event.currentTarget.dataset.cancelled !== 'true') interaction.commitText(event.currentTarget.value)
        }}
        {@attach (input) => input.focus()}
      />
    {/if}

    {#if fileDragActive}
      <div class="canvas-file-drop" role="status">
        <strong>{t('canvas.dropTitle')}</strong>
        <span>{t('canvas.dropHint')}</span>
      </div>
    {/if}

    {#if Object.keys(project.nodes).length === 0}
      <div class="canvas-empty-state">
        <strong>{t('canvas.emptyTitle')}</strong>
        <span>{t('canvas.emptyHint')}</span>
      </div>
    {/if}

    {#if !designMode && project.id === INTRO_SAMPLE_PROJECT_ID && dismissedHintProject !== project.id}
      <div class="canvas-sample-hint" role="status">
        <span>{t('canvas.sampleHint')}</span>
        <button
          type="button"
          aria-label={t('canvas.dismissHint')}
          title={t('canvas.dismissHint')}
          onclick={() => { dismissedHintProject = project.id }}
        ><Icon name="close" /></button>
      </div>
    {/if}

    {#if timelineState.current.autoKey}<div class="auto-key-canvas-status">{t('canvas.autoKeyOn')}</div>{/if}

    {#if !designMode}
      <div class="canvas-hints" aria-label={t('canvas.shortcuts')}>
        <span><kbd>{t('shortcuts.keys.playPause')}</kbd> {t('canvas.play')}</span>
        <span><kbd>{t('shortcuts.keys.previousFrame')}</kbd> <kbd>{t('shortcuts.keys.nextFrame')}</kbd> {t('canvas.stepFrame')}</span>
      </div>
    {/if}

    <!-- svelte-ignore a11y_no_static_element_interactions -->
    <div class="zoom-controls" aria-label={t('canvas.zoomControls')} onpointerdown={(event) => event.stopPropagation()}>
      <button type="button" aria-label={t('canvas.zoomOut')} title={t('canvas.zoomOut')} onclick={() => zoomFromCenter(0.8)}><Icon name="zoomOut" /></button>
      <output aria-label={t('canvas.zoomLevel')}>{Math.round(zoom * 100)}%</output>
      <button type="button" aria-label={t('canvas.zoomIn')} title={t('canvas.zoomIn')} onclick={() => zoomFromCenter(1.25)}><Icon name="zoomIn" /></button>
      <span class="zoom-divider" aria-hidden="true"></span>
      <button class="zoom-fit" type="button" title={t('canvas.fitArtboard')} onclick={() => useViewportStore.getState().zoomToFit()}>{t('canvas.fit')}</button>
    </div>
  </div>
</main>
