import { useState } from 'react'
import { Copy, Plus, Trash2 } from 'lucide-react'
import { useEditor } from '../../store/editorStore'
import { useT } from '../../i18n'
import { PageThumbnail } from '../canvas/renderers'
import { deletePageWithUndo } from '../actions'
import { pageHeight } from '../../utils/pages'

/** Bottom strip of page thumbnails: switch, duplicate, delete, reorder, add. */

export function PagesBar() {
  const t = useT()
  const doc = useEditor((s) => s.doc)
  const pageIndex = useEditor((s) => s.pageIndex)
  const setPageIndex = useEditor((s) => s.setPageIndex)
  const addPage = useEditor((s) => s.addPage)
  const duplicatePage = useEditor((s) => s.duplicatePage)
  const movePage = useEditor((s) => s.movePage)

  const [dragFrom, setDragFrom] = useState<number | null>(null)
  const [dragOver, setDragOver] = useState<number | null>(null)

  const targetWidth = doc.width >= doc.height ? 96 : Math.round((96 * doc.width * 1.2) / doc.height)

  return (
    <div className="oab-scroll flex shrink-0 items-end gap-2 overflow-x-auto border-t border-ink-100 bg-white px-3 py-2">
      {doc.pages.map((page, i) => {
        const active = i === pageIndex
        return (
          <div key={page.id} className="flex shrink-0 flex-col">
            <div
              role="button"
              tabIndex={0}
              title={t('Page') + ' ' + (i + 1)}
              draggable
              onDragStart={(e) => {
                setDragFrom(i)
                e.dataTransfer.setData('text/plain', String(i))
                e.dataTransfer.effectAllowed = 'move'
              }}
              onDragEnd={() => {
                setDragFrom(null)
                setDragOver(null)
              }}
              onDragOver={(e) => {
                if (dragFrom === null) return
                e.preventDefault()
                setDragOver(i)
              }}
              onDragLeave={() => setDragOver((cur) => (cur === i ? null : cur))}
              onDrop={(e) => {
                e.preventDefault()
                if (dragFrom !== null && dragFrom !== i) movePage(dragFrom, i)
                setDragFrom(null)
                setDragOver(null)
              }}
              onClick={() => setPageIndex(i)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') setPageIndex(i)
              }}
              className={`group relative cursor-pointer rounded-md bg-white transition-shadow ${
                active ? 'ring-2 ring-brand-500' : 'ring-1 ring-ink-200 hover:ring-ink-300'
              } ${dragOver === i && dragFrom !== i ? 'ring-2 ring-brand-300' : ''}`}
            >
              <div className="flex h-16 items-center overflow-hidden rounded-md">
                <PageThumbnail
                  page={page}
                  width={doc.width}
                  // a long web page shows its first screen
                  height={Math.min(pageHeight(doc, page), doc.height)}
                  targetWidth={targetWidth}
                />
              </div>
              <div className="absolute right-1 top-1 flex gap-0.5 opacity-0 transition-opacity group-hover:opacity-100">
                <button
                  type="button"
                  title={t('Duplicate page')}
                  aria-label={t('Duplicate page')}
                  onClick={(e) => {
                    e.stopPropagation()
                    duplicatePage(i)
                  }}
                  className="flex h-5 w-5 items-center justify-center rounded bg-white/90 text-ink-600 shadow-sm hover:text-brand-600"
                >
                  <Copy size={11} />
                </button>
                {doc.pages.length > 1 && (
                  <button
                    type="button"
                    title={t('Delete page')}
                    aria-label={t('Delete page')}
                    onClick={(e) => {
                      e.stopPropagation()
                      deletePageWithUndo(i)
                    }}
                    className="flex h-5 w-5 items-center justify-center rounded bg-white/90 text-ink-600 shadow-sm hover:text-red-600"
                  >
                    <Trash2 size={11} />
                  </button>
                )}
              </div>
            </div>
            <div
              className={`mt-1 text-center text-[10px] ${active ? 'font-semibold text-brand-600' : 'text-ink-400'}`}
            >
              {i + 1}
            </div>
          </div>
        )
      })}

      <div className="flex shrink-0 flex-col">
        <button
          type="button"
          title={t('Add page')}
          aria-label={t('Add page')}
          onClick={() => addPage()}
          className="flex h-16 w-16 items-center justify-center rounded-lg border-2 border-dashed border-ink-200 text-ink-400 transition-colors hover:border-brand-400 hover:text-brand-600"
        >
          <Plus size={16} />
        </button>
        <div className="mt-1 text-center text-[10px] text-transparent select-none">+</div>
      </div>
    </div>
  )
}
