import { Minus, Plus } from 'lucide-react'
import { useEditor } from '../../store/editorStore'
import { IconBtn } from '../ui'

/** Slim footer: page indicator + zoom controls. */

export function StatusBar() {
  const pageIndex = useEditor((s) => s.pageIndex)
  const pageCount = useEditor((s) => s.doc.pages.length)
  const width = useEditor((s) => s.doc.width)
  const height = useEditor((s) => s.doc.height)
  const zoom = useEditor((s) => s.zoom)
  const requestZoom = useEditor((s) => s.requestZoom)
  const requestFit = useEditor((s) => s.requestFit)

  return (
    <div className="flex h-9 shrink-0 items-center gap-2 border-t border-ink-100 bg-white px-3 text-xs text-ink-500">
      <span className="font-medium">
        Page {pageIndex + 1} / {pageCount}
      </span>
      <span className="text-ink-300">·</span>
      <span>
        {width} × {height} px
      </span>

      <div className="ml-auto flex items-center gap-1">
        <IconBtn label="Zoom out" onClick={() => requestZoom(1 / 1.2)} className="h-7 w-7">
          <Minus size={14} />
        </IconBtn>
        <button
          type="button"
          title="Reset zoom to 100%"
          onClick={() => requestZoom(1 / zoom)}
          className="w-14 rounded-md py-1 text-center font-semibold text-ink-700 transition-colors hover:bg-ink-100"
        >
          {Math.round(zoom * 100)}%
        </button>
        <IconBtn label="Zoom in" onClick={() => requestZoom(1.2)} className="h-7 w-7">
          <Plus size={14} />
        </IconBtn>
        <button
          type="button"
          title="Fit page to screen"
          onClick={() => requestFit()}
          className="rounded-md px-2 py-1 font-medium text-ink-700 transition-colors hover:bg-ink-100"
        >
          Fit
        </button>
      </div>
    </div>
  )
}
