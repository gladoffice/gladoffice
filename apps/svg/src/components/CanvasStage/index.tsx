import { useEffect, useRef } from 'react'
import { useCanvasInteraction } from '../../hooks/useCanvasInteraction'
import { useDocumentStore } from '../../store/document'
import { useToolStore } from '../../store/tool'
import {
  setViewportFitHandler,
  useViewportStore,
} from '../../store/viewport'
import { SceneDefs, renderNode } from './renderNode'
import { SelectionOverlay } from './SelectionOverlay'

export function CanvasStage() {
  const project = useDocumentStore((state) => state.project)
  const zoom = useViewportStore((state) => state.zoom)
  const panX = useViewportStore((state) => state.panX)
  const panY = useViewportStore((state) => state.panY)
  const zoomToFit = useViewportStore((state) => state.zoomToFit)
  const activeTool = useToolStore((state) => state.active)
  const workspaceRef = useRef<HTMLDivElement>(null)
  const svgRef = useRef<SVGSVGElement>(null)
  const interaction = useCanvasInteraction(workspaceRef, svgRef)

  useEffect(() => {
    const fit = () => {
      const workspace = workspaceRef.current
      if (!workspace || workspace.clientWidth === 0 || workspace.clientHeight === 0) return null
      const availableWidth = Math.max(100, workspace.clientWidth - 112)
      const availableHeight = Math.max(100, workspace.clientHeight - 112)
      return {
        zoom: Math.min(1, availableWidth / project.width, availableHeight / project.height),
        panX: 0,
        panY: 0,
      }
    }

    setViewportFitHandler(fit)
    const fitted = fit()
    if (fitted) useViewportStore.getState().setViewport(fitted.zoom, 0, 0)

    const workspace = workspaceRef.current
    const observer = typeof ResizeObserver === 'undefined' || !workspace
      ? null
      : new ResizeObserver(() => {
        if (useViewportStore.getState().zoom <= 0) zoomToFit()
      })
    if (workspace) observer?.observe(workspace)

    return () => {
      observer?.disconnect()
      setViewportFitHandler(null)
    }
  }, [project.height, project.width, zoomToFit])

  const zoomFromCenter = (factor: number) => {
    const workspace = workspaceRef.current
    if (!workspace) return
    interaction.zoomAtViewportPoint(
      zoom * factor,
      workspace.clientWidth / 2,
      workspace.clientHeight / 2,
    )
  }

  const cursorClass = interaction.isPanning
    ? ' is-panning'
    : interaction.spacePressed || activeTool === 'hand'
      ? ' is-pan-ready'
      : ''

  return (
    <main className="canvas-stage">
      <header className="panel-header">
        <span>Canvas</span>
        <span className="panel-meta">{project.width} × {project.height}</span>
      </header>
      <div
        ref={workspaceRef}
        className={`canvas-viewport${cursorClass}`}
        aria-label="Canvas viewport"
        onPointerDown={interaction.onPointerDown}
        onPointerMove={interaction.onPointerMove}
        onPointerUp={interaction.onPointerUp}
        onPointerCancel={interaction.onPointerCancel}
        onWheel={interaction.onWheel}
      >
        <svg
          ref={svgRef}
          className="artboard"
          aria-label={`${project.width} by ${project.height} artboard`}
          role="img"
          viewBox={`0 0 ${project.width} ${project.height}`}
          style={{
            left: `calc(50% + ${panX}px)`,
            top: `calc(50% + ${panY}px)`,
            width: project.width * zoom,
            height: project.height * zoom,
          }}
        >
          <SceneDefs project={project} />
          <defs>
            <clipPath id="canvas-artboard-clip">
              <rect width={project.width} height={project.height} />
            </clipPath>
          </defs>
          <rect
            className="artboard-background"
            width={project.width}
            height={project.height}
            fill={project.background}
          />
          <g clipPath="url(#canvas-artboard-clip)">
            {project.rootIds.map((id) => renderNode(project, id))}
          </g>
          {interaction.marquee && (
            <rect
              className="selection-marquee"
              x={interaction.marquee.x}
              y={interaction.marquee.y}
              width={interaction.marquee.width}
              height={interaction.marquee.height}
              pointerEvents="none"
              vectorEffect="non-scaling-stroke"
            />
          )}
          <SelectionOverlay bbox={interaction.selectionBBox} zoom={zoom} />
          <rect
            className="artboard-border"
            width={project.width}
            height={project.height}
            fill="none"
            pointerEvents="none"
            vectorEffect="non-scaling-stroke"
          />
        </svg>

        <div
          className="zoom-controls"
          aria-label="Canvas zoom controls"
          onPointerDown={(event) => event.stopPropagation()}
        >
          <button type="button" aria-label="Zoom out" onClick={() => zoomFromCenter(0.8)}>
            −
          </button>
          <output aria-label="Zoom level">{Math.round(zoom * 100)}%</output>
          <button type="button" aria-label="Zoom in" onClick={() => zoomFromCenter(1.25)}>
            +
          </button>
          <span className="zoom-divider" aria-hidden="true" />
          <button className="zoom-fit" type="button" onClick={zoomToFit}>Fit</button>
        </div>
      </div>
    </main>
  )
}
