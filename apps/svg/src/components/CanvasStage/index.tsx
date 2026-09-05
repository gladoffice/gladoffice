import { useEffect, useMemo, useRef, useState } from 'react'
import { nodeWithOverrides } from '../../engine/apply'
import { sampleProject } from '../../engine/sample'
import { penPath, useCanvasInteraction } from '../../hooks/useCanvasInteraction'
import { useDocumentStore } from '../../store/document'
import { useModeStore } from '../../store/mode'
import { useNodeEditStore } from '../../store/node-edit'
import { useToolStore } from '../../store/tool'
import { usePlaybackStore } from '../../store/playback'
import { useTimelineStore } from '../../store/timeline'
import {
  setViewportFitHandler,
  useViewportStore,
} from '../../store/viewport'
import { isSupportedDocumentFile, openDocumentFile } from '../../utils/file-operations'
import { NodeEditOverlay } from './NodeEditOverlay'
import { SceneDefs, renderNode } from './renderNode'
import { SelectionOverlay } from './SelectionOverlay'
import { Icon } from '../Icons'
import { t } from '../../i18n'
import { INTRO_SAMPLE_PROJECT_ID } from '../../samples/intro'

export function CanvasStage() {
  const project = useDocumentStore((state) => state.project)
  const currentTime = usePlaybackStore((state) => state.currentTime)
  const zoom = useViewportStore((state) => state.zoom)
  const panX = useViewportStore((state) => state.panX)
  const panY = useViewportStore((state) => state.panY)
  const zoomToFit = useViewportStore((state) => state.zoomToFit)
  const activeTool = useToolStore((state) => state.active)
  const designMode = useModeStore((state) => state.mode) === 'design'
  const selectedAnchors = useNodeEditStore((state) => state.selected)
  const autoKey = useTimelineStore((state) => state.autoKey)
  const workspaceRef = useRef<HTMLDivElement>(null)
  const svgRef = useRef<SVGSVGElement>(null)
  const dragDepth = useRef(0)
  const [fileDragActive, setFileDragActive] = useState(false)
  const [dismissedHintProject, setDismissedHintProject] = useState<string | null>(null)
  const sampledOverrides = useMemo(() => sampleProject(project, currentTime), [currentTime, project])
  const sampledProject = useMemo(() => ({
    ...project,
    nodes: Object.fromEntries(Object.entries(project.nodes).map(([id, node]) => (
      [id, nodeWithOverrides(node, sampledOverrides.get(id))]
    ))),
  }), [project, sampledOverrides])
  const interaction = useCanvasInteraction(workspaceRef, svgRef, sampledProject)

  useEffect(() => {
    const fit = () => {
      const workspace = workspaceRef.current
      if (!workspace || workspace.clientWidth <= 112 || workspace.clientHeight <= 194) return null
      const availableWidth = Math.max(100, workspace.clientWidth - 112)
      const availableHeight = Math.max(100, workspace.clientHeight - 194)
      return {
        zoom: Math.min(1, availableWidth / project.width, availableHeight / project.height),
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

    const workspace = workspaceRef.current
    const observer = typeof ResizeObserver === 'undefined' || !workspace
      ? null
      : new ResizeObserver(() => {
        applyInitialFit()
      })
    if (workspace) observer?.observe(workspace)

    return () => {
      cancelAnimationFrame(frame)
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
      : ` is-tool-${interaction.cursorTool}`

  const draftBox = interaction.shapeDraft && {
    x: Math.min(interaction.shapeDraft.start.x, interaction.shapeDraft.end.x),
    y: Math.min(interaction.shapeDraft.start.y, interaction.shapeDraft.end.y),
    width: Math.abs(interaction.shapeDraft.end.x - interaction.shapeDraft.start.x),
    height: Math.abs(interaction.shapeDraft.end.y - interaction.shapeDraft.start.y),
  }
  const penPreviewAnchors = interaction.penPointer && interaction.penAnchors.length > 0
    ? [...interaction.penAnchors, {
        point: interaction.penPointer,
        in: interaction.penPointer,
        out: interaction.penPointer,
      }]
    : interaction.penAnchors

  return (
    <main className="canvas-stage">
      <div
        ref={workspaceRef}
        className={`canvas-viewport${cursorClass}`}
        aria-label={t('canvas.viewport')}
        tabIndex={0}
        onPointerDownCapture={(event) => event.currentTarget.focus({ preventScroll: true })}
        onPointerDown={interaction.onPointerDown}
        onPointerMove={interaction.onPointerMove}
        onPointerUp={interaction.onPointerUp}
        onPointerCancel={interaction.onPointerCancel}
        onDoubleClick={interaction.onDoubleClick}
        onWheel={interaction.onWheel}
        onDragEnter={(event) => {
          if (!event.dataTransfer.types.includes('Files')) return
          event.preventDefault()
          dragDepth.current += 1
          setFileDragActive(true)
        }}
        onDragOver={(event) => {
          if (!event.dataTransfer.types.includes('Files')) return
          event.preventDefault()
          event.dataTransfer.dropEffect = 'copy'
        }}
        onDragLeave={(event) => {
          if (!event.dataTransfer.types.includes('Files')) return
          dragDepth.current = Math.max(0, dragDepth.current - 1)
          if (dragDepth.current === 0) setFileDragActive(false)
        }}
        onDrop={(event) => {
          event.preventDefault()
          dragDepth.current = 0
          setFileDragActive(false)
          const file = Array.from(event.dataTransfer.files).find(isSupportedDocumentFile)
          if (file) void openDocumentFile(file)
        }}
      >
        <div
          className="artboard-label"
          style={{
            left: `calc(50% + ${panX - project.width * zoom / 2}px)`,
            top: `calc(50% + ${panY - project.height * zoom / 2 - 20}px)`,
          }}
        >
          {t('canvas.artboardLabel', { width: project.width, height: project.height })}
        </div>
        <svg
          ref={svgRef}
          className="artboard"
          aria-label={t('canvas.artboardAria', { width: project.width, height: project.height })}
          role="img"
          viewBox={`0 0 ${project.width} ${project.height}`}
          style={{
            left: `calc(50% + ${panX}px)`,
            top: `calc(50% + ${panY}px)`,
            width: project.width * zoom,
            height: project.height * zoom,
          }}
        >
          <SceneDefs project={sampledProject} />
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
            {project.rootIds.map((id) => renderNode(project, id, sampledOverrides))}
          </g>
          {interaction.shapeDraft && draftBox && (
            <g className="drawing-preview" pointerEvents="none">
              {interaction.shapeDraft.tool === 'rect' && (
                <rect x={draftBox.x} y={draftBox.y} width={draftBox.width} height={draftBox.height} />
              )}
              {interaction.shapeDraft.tool === 'ellipse' && (
                <ellipse
                  cx={draftBox.x + draftBox.width / 2}
                  cy={draftBox.y + draftBox.height / 2}
                  rx={draftBox.width / 2}
                  ry={draftBox.height / 2}
                />
              )}
              {interaction.shapeDraft.tool === 'line' && (
                <line
                  x1={interaction.shapeDraft.start.x}
                  y1={interaction.shapeDraft.start.y}
                  x2={interaction.shapeDraft.end.x}
                  y2={interaction.shapeDraft.end.y}
                />
              )}
            </g>
          )}
          {interaction.polygonPoints.length > 0 && (
            <g className="path-draft" pointerEvents="none">
              <polyline points={interaction.polygonPoints.map((point) => `${point.x},${point.y}`).join(' ')} />
              {interaction.polygonPoints.map((point, index) => (
                <circle
                  className={index === 0 ? 'is-first' : ''}
                  key={`${point.x}-${point.y}-${index}`}
                  cx={point.x}
                  cy={point.y}
                  r={index === 0 ? 5 / zoom : 3.5 / zoom}
                />
              ))}
            </g>
          )}
          {penPreviewAnchors.length > 0 && (
            <g className="path-draft" pointerEvents="none">
              <path
                d={penPath(penPreviewAnchors)}
                transform={`translate(${penPreviewAnchors[0].point.x} ${penPreviewAnchors[0].point.y})`}
              />
              {interaction.penAnchors.map((anchor, index) => (
                <g key={`${anchor.point.x}-${anchor.point.y}-${index}`}>
                  {(anchor.in.x !== anchor.point.x || anchor.in.y !== anchor.point.y) && (
                    <>
                      <line className="bezier-handle-line" x1={anchor.in.x} y1={anchor.in.y} x2={anchor.out.x} y2={anchor.out.y} />
                      <circle className="bezier-control" cx={anchor.in.x} cy={anchor.in.y} r={3 / zoom} />
                      <circle className="bezier-control" cx={anchor.out.x} cy={anchor.out.y} r={3 / zoom} />
                    </>
                  )}
                  <circle
                    className={index === 0 ? 'is-first' : ''}
                    cx={anchor.point.x}
                    cy={anchor.point.y}
                    r={index === 0 ? 5 / zoom : 3.5 / zoom}
                  />
                </g>
              ))}
            </g>
          )}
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
          {activeTool === 'node' && (
            <NodeEditOverlay
              paths={interaction.nodeEditing.editedPaths}
              selected={selectedAnchors}
              zoom={zoom}
            />
          )}
          <rect
            className="artboard-border"
            width={project.width}
            height={project.height}
            fill="none"
            pointerEvents="none"
            vectorEffect="non-scaling-stroke"
          />
        </svg>

        {interaction.textDraft && (
          <input
            className="canvas-text-editor"
            aria-label={t('canvas.textContent')}
            autoFocus
            value={interaction.textDraft.value}
            style={{
              left: `calc(50% + ${panX + (interaction.textDraft.point.x - project.width / 2) * zoom}px)`,
              top: `calc(50% + ${panY + (interaction.textDraft.point.y - project.height / 2) * zoom}px)`,
              fontSize: Math.max(12, 32 * zoom),
            }}
            onFocus={(event) => event.currentTarget.select()}
            onPointerDown={(event) => event.stopPropagation()}
            onChange={(event) => interaction.setTextValue(event.target.value)}
            onKeyDown={(event) => {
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
            onBlur={(event) => {
              if (event.currentTarget.dataset.cancelled !== 'true') {
                interaction.commitText(event.currentTarget.value)
              }
            }}
          />
        )}

        {fileDragActive && (
          <div className="canvas-file-drop" role="status">
            <strong>{t('canvas.dropTitle')}</strong>
            <span>{t('canvas.dropHint')}</span>
          </div>
        )}

        {Object.keys(project.nodes).length === 0 && (
          <div className="canvas-empty-state">
            <strong>{t('canvas.emptyTitle')}</strong>
            <span>{t('canvas.emptyHint')}</span>
          </div>
        )}

        {!designMode && project.id === INTRO_SAMPLE_PROJECT_ID && dismissedHintProject !== project.id && (
          <div className="canvas-sample-hint" role="status">
            <span>{t('canvas.sampleHint')}</span>
            <button
              type="button"
              aria-label={t('canvas.dismissHint')}
              title={t('canvas.dismissHint')}
              onClick={() => setDismissedHintProject(project.id)}
            >
              <Icon name="close" />
            </button>
          </div>
        )}

        {autoKey && <div className="auto-key-canvas-status">{t('canvas.autoKeyOn')}</div>}

        {!designMode && (
          <div className="canvas-hints" aria-label={t('canvas.shortcuts')}>
            <span><kbd>{t('shortcuts.keys.playPause')}</kbd> {t('canvas.play')}</span>
            <span><kbd>{t('shortcuts.keys.previousFrame')}</kbd> <kbd>{t('shortcuts.keys.nextFrame')}</kbd> {t('canvas.stepFrame')}</span>
          </div>
        )}

        <div
          className="zoom-controls"
          aria-label={t('canvas.zoomControls')}
          onPointerDown={(event) => event.stopPropagation()}
        >
          <button type="button" aria-label={t('canvas.zoomOut')} title={t('canvas.zoomOut')} onClick={() => zoomFromCenter(0.8)}>
            <Icon name="zoomOut" />
          </button>
          <output aria-label={t('canvas.zoomLevel')}>{Math.round(zoom * 100)}%</output>
          <button type="button" aria-label={t('canvas.zoomIn')} title={t('canvas.zoomIn')} onClick={() => zoomFromCenter(1.25)}>
            <Icon name="zoomIn" />
          </button>
          <span className="zoom-divider" aria-hidden="true" />
          <button className="zoom-fit" type="button" title={t('canvas.fitArtboard')} onClick={zoomToFit}>{t('canvas.fit')}</button>
        </div>
      </div>
    </main>
  )
}
