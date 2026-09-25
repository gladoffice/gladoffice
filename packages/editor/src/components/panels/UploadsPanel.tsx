import { useEffect, useRef, useState } from 'react'
import { get, set } from 'idb-keyval'
import { ImageUp, Trash2 } from 'lucide-react'
import { useEditor } from '../../store/editorStore'
import { useT } from '../../i18n'
import { createImage } from '../../utils/factory'
import { importImageFile } from '../../export/images'
import { toast } from '../ui'
import { uid } from '../../utils/id'
import { IMAGE_DRAG_MIME, selectedPlaceholderId } from '../canvas/PlaceholderUpload'
import { designScale, insertElements } from '../actions'

/** User image uploads, persisted locally in IndexedDB. */

const DRAG_MIME = 'application/x-artboard'
const UPLOADS_KEY = 'oab:uploads'
const MAX_UPLOADS = 60

interface UploadItem {
  id: string
  src: string
  aspect: number
  addedAt: number
}

async function loadUploads(): Promise<UploadItem[]> {
  try {
    return (await get<UploadItem[]>(UPLOADS_KEY)) ?? []
  } catch {
    return []
  }
}

async function persistUploads(items: UploadItem[]): Promise<void> {
  try {
    await set(UPLOADS_KEY, items)
  } catch {
    // storage full or unavailable — uploads still work for this session
  }
}

export function UploadsPanel() {
  const t = useT()
  const [items, setItems] = useState<UploadItem[]>([])
  const [dragOver, setDragOver] = useState(false)
  const inputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    let alive = true
    void loadUploads().then((list) => {
      if (alive) setItems(list)
    })
    return () => {
      alive = false
    }
  }, [])

  const importFiles = async (files: Iterable<File>) => {
    const imported: UploadItem[] = []
    for (const file of files) {
      if (!file.type.startsWith('image/')) continue
      try {
        const { src, aspect } = await importImageFile(file)
        imported.push({ id: uid(), src, aspect, addedAt: Date.now() })
      } catch {
        toast(t('Could not import') + ' ' + file.name)
      }
    }
    if (!imported.length) return
    setItems((prev) => {
      const next = [...imported.reverse(), ...prev].slice(0, MAX_UPLOADS)
      void persistUploads(next)
      return next
    })
  }

  const removeItem = (id: string) => {
    setItems((prev) => {
      const next = prev.filter((it) => it.id !== id)
      void persistUploads(next)
      return next
    })
  }

  const placeImage = (item: UploadItem) => {
    const { doc, setImageSource } = useEditor.getState()
    const placeholderId = selectedPlaceholderId()
    if (placeholderId) {
      setImageSource([placeholderId], item.src, item.aspect)
      return
    }
    const width = Math.round(Math.min(480 * designScale(), doc.width * 0.6))
    const height = Math.round(width / (item.aspect || 1))
    insertElements([createImage({ src: item.src, naturalAspect: item.aspect, width, height })])
  }

  return (
    <div
      className="flex min-h-full flex-col"
      onDragOver={(e) => {
        if (e.dataTransfer.types.includes('Files')) {
          e.preventDefault()
          setDragOver(true)
        }
      }}
      onDragLeave={() => setDragOver(false)}
      onDrop={(e) => {
        if (!e.dataTransfer.files.length) return
        e.preventDefault()
        setDragOver(false)
        void importFiles(e.dataTransfer.files)
      }}
    >
      <div className="px-3 pt-1">
        <button
          type="button"
          title={t('Upload images')}
          onClick={() => inputRef.current?.click()}
          className={`flex w-full flex-col items-center gap-1.5 rounded-xl border-2 border-dashed p-4 text-center transition-colors ${
            dragOver
              ? 'border-brand-400 bg-brand-50/60 text-brand-600'
              : 'border-ink-200 text-ink-500 hover:border-brand-400 hover:bg-brand-50/40 hover:text-brand-600'
          }`}
        >
          <ImageUp size={16} />
          <span className="text-xs font-semibold">{t('Upload images')}</span>
          <span className="text-[10px] text-ink-400">{t('or drop files here')}</span>
        </button>
        <input
          ref={inputRef}
          type="file"
          accept="image/*"
          multiple
          className="hidden"
          onChange={(e) => {
            if (e.target.files?.length) void importFiles(e.target.files)
            e.target.value = ''
          }}
        />
      </div>

      {items.length === 0 ? (
        <div className="px-6 py-10 text-center text-xs text-ink-400">
          {t('Your uploaded images will appear here.')}
        </div>
      ) : (
        <div className="grid grid-cols-2 gap-2 p-3">
          {items.map((item) => (
            <div
              key={item.id}
              className="group relative cursor-pointer"
              draggable
              onDragStart={(e) => {
                e.dataTransfer.setData(
                  DRAG_MIME,
                  JSON.stringify({ kind: 'image', src: item.src, aspect: item.aspect }),
                )
                // readable during dragover, unlike the payload: lets placeholders light up
                e.dataTransfer.setData(IMAGE_DRAG_MIME, '')
                e.dataTransfer.effectAllowed = 'copy'
              }}
              onClick={() => placeImage(item)}
            >
              <img
                src={item.src}
                alt=""
                draggable={false}
                className="aspect-square w-full rounded-lg border border-ink-100 object-cover"
              />
              <button
                type="button"
                title={t('Remove upload')}
                aria-label={t('Remove upload')}
                onClick={(e) => {
                  e.stopPropagation()
                  removeItem(item.id)
                }}
                className="absolute right-1 top-1 flex h-6 w-6 items-center justify-center rounded-md bg-white/90 text-ink-500 opacity-0 shadow-sm transition-opacity hover:text-red-600 group-hover:opacity-100"
              >
                <Trash2 size={13} />
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
