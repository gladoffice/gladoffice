import { ImagePlus } from 'lucide-react'
import { useEditor, findElement } from '../../store/editorStore'
import { useT } from '../../i18n'
import { pagePlacement } from '../../utils/transform'
import { importImageFile, pickImageFile } from '../../export/images'
import type { CanvasElement, ImageElement } from '../../types'

/** marker type on internal image drags (payload data is unreadable during dragover) */
export const IMAGE_DRAG_MIME = 'application/x-artboard-image'

/** An image element with no picture yet — the frames templates leave for the user's photos. */
export function isImagePlaceholder(el: CanvasElement | undefined | null): el is ImageElement {
  return !!el && el.type === 'image' && !el.src && !el.locked
}

/** The placeholder image the user can fill right now: the single selected one, if any. */
export function selectedPlaceholderId(): string | null {
  const s = useEditor.getState()
  if (s.selection.length !== 1) return null
  const el = findElement(s.doc.pages[s.pageIndex], s.selection[0])
  return isImagePlaceholder(el) ? el.id : null
}

export async function fillImageFromFile(id: string, file: File | Blob): Promise<void> {
  const { src, aspect } = await importImageFile(file)
  useEditor.getState().setImageSource([id], src, aspect)
}

export async function pickAndFillImage(id: string): Promise<void> {
  const file = await pickImageFile()
  if (file) await fillImageFromFile(id, file)
}

// roughly the button's screen size plus clearance for the edge handles
const FITS_INSIDE = { width: 170, height: 90 }
const GAP_ABOVE = 14

/**
 * Screen-space "Upload image" button for the selected placeholder: centered on
 * it when there is room, otherwise floating just above it so it never covers
 * the resize handles.
 */
export function PlaceholderUpload() {
  const t = useT()
  const zoom = useEditor((s) => s.zoom)
  const pan = useEditor((s) => s.pan)
  const page = useEditor((s) => s.doc.pages[s.pageIndex])
  const selection = useEditor((s) => s.selection)
  const croppingId = useEditor((s) => s.croppingId)

  if (selection.length !== 1 || croppingId) return null
  const id = selection[0]
  if (!isImagePlaceholder(findElement(page, id))) return null
  const place = pagePlacement(page, id)
  if (!place) return null

  const cx = pan.x + (place.x + place.width / 2) * zoom
  const cy = pan.y + (place.y + place.height / 2) * zoom
  const w = place.width * zoom
  const h = place.height * zoom
  const inside = w >= FITS_INSIDE.width && h >= FITS_INSIDE.height
  // half-height of the rotated frame's bounding box
  const rad = (place.rotation * Math.PI) / 180
  const halfH = (Math.abs(w * Math.sin(rad)) + Math.abs(h * Math.cos(rad))) / 2

  return (
    <button
      type="button"
      className="oab-placeholder-upload"
      title={t('Upload image')}
      style={
        inside
          ? { left: cx, top: cy }
          : { left: cx, top: cy - halfH - GAP_ABOVE, transform: 'translate(-50%, -100%)' }
      }
      onPointerDown={(e) => e.stopPropagation()}
      onDoubleClick={(e) => e.stopPropagation()}
      onClick={() => void pickAndFillImage(id)}
    >
      <ImagePlus size={15} />
      {t('Upload image')}
    </button>
  )
}
