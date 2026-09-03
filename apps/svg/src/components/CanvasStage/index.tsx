export function CanvasStage() {
  return (
    <main className="canvas-stage">
      <header className="panel-header">
        <span>Canvas</span>
        <span className="panel-meta">800 × 600</span>
      </header>
      <div className="canvas-viewport" aria-label="Canvas viewport">
        <div
          className="artboard"
          aria-label="800 by 600 artboard"
          role="img"
        />
      </div>
    </main>
  )
}

