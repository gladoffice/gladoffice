import { useState } from 'react'
import {
  Eye,
  EyeOff,
  Group,
  Image as ImageIcon,
  Lock,
  LockOpen,
  Minus,
  Shapes,
  Type,
} from 'lucide-react'
import type { CanvasElement } from '../../types'
import { useCurrentPage, useEditor } from '../../store/editorStore'
import { useT } from '../../i18n'
import { shapeById } from '../../data/shapes'

/** Layer list for the current page, topmost first. Drag to reorder. */

function layerIcon(el: CanvasElement) {
  switch (el.type) {
    case 'text':
      return <Type size={14} />
    case 'image':
      return <ImageIcon size={14} />
    case 'shape':
      return <Shapes size={14} />
    case 'line':
      return <Minus size={14} />
    case 'group':
      return <Group size={14} />
  }
}

function layerLabel(el: CanvasElement, t: (source: string) => string): string {
  if (el.name) return el.name
  if (el.type === 'text') {
    const text = el.text.trim().replace(/\s+/g, ' ')
    if (!text) return t('Text')
    return text.length > 24 ? `${text.slice(0, 24)}…` : text
  }
  if (el.type === 'shape') return t(shapeById(el.shapeId).name)
  if (el.type === 'image') return t('Image')
  if (el.type === 'line') return t('Line')
  return t('Group')
}

export function LayersPanel() {
  const t = useT()
  const page = useCurrentPage()
  const selection = useEditor((s) => s.selection)
  const select = useEditor((s) => s.select)
  const updateElements = useEditor((s) => s.updateElements)
  const setElementOrder = useEditor((s) => s.setElementOrder)

  const [renamingId, setRenamingId] = useState<string | null>(null)
  const [draft, setDraft] = useState('')
  const [dragId, setDragId] = useState<string | null>(null)
  const [dropIndex, setDropIndex] = useState<number | null>(null)

  // displayed topmost-first; the store keeps bottom-first order
  const display = [...page.elements].reverse()

  const commitRename = (id: string) => {
    const name = draft.trim()
    updateElements([id], (el) => {
      el.name = name || undefined
    })
    setRenamingId(null)
  }

  const finishDrag = () => {
    setDragId(null)
    setDropIndex(null)
  }

  const onDrop = () => {
    if (dragId === null || dropIndex === null) return finishDrag()
    const from = display.findIndex((e) => e.id === dragId)
    if (from < 0) return finishDrag()
    const next = [...display]
    const [moved] = next.splice(from, 1)
    let insertAt = dropIndex
    if (from < insertAt) insertAt -= 1
    next.splice(insertAt, 0, moved)
    // store expects bottom-first (topmost last)
    setElementOrder([...next].reverse().map((e) => e.id))
    finishDrag()
  }

  if (!display.length) {
    return <div className="px-6 py-10 text-center text-xs text-ink-400">{t('No elements yet')}</div>
  }

  const indicator = <div className="mx-2 -my-px h-0.5 rounded-full bg-brand-500" />

  return (
    <div
      className="flex flex-col gap-0.5 py-2"
      onDragOver={(e) => {
        if (dragId) e.preventDefault()
      }}
      onDrop={(e) => {
        e.preventDefault()
        onDrop()
      }}
    >
      {display.map((el, i) => {
        const selected = selection.includes(el.id)
        const renaming = renamingId === el.id
        return (
          <div key={el.id}>
            {dropIndex === i && indicator}
            <div
              draggable={!renaming}
              onDragStart={(e) => {
                setDragId(el.id)
                e.dataTransfer.setData('text/plain', el.id)
                e.dataTransfer.effectAllowed = 'move'
              }}
              onDragEnd={finishDrag}
              onDragOver={(e) => {
                if (!dragId) return
                e.preventDefault()
                const rect = e.currentTarget.getBoundingClientRect()
                const after = e.clientY > rect.top + rect.height / 2
                setDropIndex(i + (after ? 1 : 0))
              }}
              onClick={(e) => select([el.id], { additive: e.shiftKey })}
              className={`group mx-2 flex cursor-pointer items-center gap-2 rounded-lg px-2 py-1.5 transition-colors ${
                selected ? 'bg-brand-50 ring-1 ring-brand-200' : 'hover:bg-ink-50'
              } ${el.hidden ? 'opacity-50' : ''}`}
            >
              <span className={selected ? 'text-brand-600' : 'text-ink-400'}>{layerIcon(el)}</span>
              {renaming ? (
                <input
                  type="text"
                  value={draft}
                  autoFocus
                  onFocus={(e) => e.target.select()}
                  onChange={(e) => setDraft(e.target.value)}
                  onBlur={() => commitRename(el.id)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') commitRename(el.id)
                    if (e.key === 'Escape') setRenamingId(null)
                  }}
                  onClick={(e) => e.stopPropagation()}
                  className="min-w-0 flex-1 rounded border border-brand-300 bg-white px-1 py-0.5 text-xs text-ink-900 outline-none"
                />
              ) : (
                <span
                  className="min-w-0 flex-1 truncate text-xs text-ink-700"
                  onDoubleClick={(e) => {
                    e.stopPropagation()
                    setRenamingId(el.id)
                    setDraft(el.name ?? layerLabel(el, t))
                  }}
                >
                  {layerLabel(el, t)}
                </span>
              )}
              <button
                type="button"
                title={el.hidden ? t('Show') : t('Hide')}
                aria-label={el.hidden ? t('Show') : t('Hide')}
                onClick={(e) => {
                  e.stopPropagation()
                  updateElements([el.id], (target) => {
                    target.hidden = !target.hidden || undefined
                  })
                }}
                className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-ink-400 transition-all hover:bg-ink-100 hover:text-ink-700 ${
                  el.hidden ? '' : 'opacity-0 group-hover:opacity-100'
                }`}
              >
                {el.hidden ? <EyeOff size={13} /> : <Eye size={13} />}
              </button>
              <button
                type="button"
                title={el.locked ? t('Unlock') : t('Lock')}
                aria-label={el.locked ? t('Unlock') : t('Lock')}
                onClick={(e) => {
                  e.stopPropagation()
                  updateElements([el.id], (target) => {
                    target.locked = !target.locked || undefined
                  })
                }}
                className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-ink-400 transition-all hover:bg-ink-100 hover:text-ink-700 ${
                  el.locked ? '' : 'opacity-0 group-hover:opacity-100'
                }`}
              >
                {el.locked ? <Lock size={13} /> : <LockOpen size={13} />}
              </button>
            </div>
          </div>
        )
      })}
      {dropIndex === display.length && indicator}
    </div>
  )
}
