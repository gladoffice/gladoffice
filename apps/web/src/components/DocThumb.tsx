import { useEffect, useRef, useState } from 'react'
import { PageThumbnail, type ArtboardDocument } from '@artboard/editor'

/**
 * Live render of a stored document's first page, fitted (never cropped) inside
 * its container — tall designs in a height-capped card stay fully visible.
 */
export function DocThumb({ doc }: { doc: ArtboardDocument }) {
  const ref = useRef<HTMLDivElement>(null)
  const [box, setBox] = useState({ w: 0, h: 0 })
  useEffect(() => {
    const node = ref.current
    if (!node) return
    const measure = () => setBox({ w: node.clientWidth, h: node.clientHeight })
    const ro = new ResizeObserver(measure)
    ro.observe(node)
    measure()
    return () => ro.disconnect()
  }, [])
  const fit = box.w && box.h ? Math.min(box.w, (box.h * doc.width) / doc.height) : 0
  return (
    <div ref={ref} className="flex h-full w-full items-center justify-center">
      {fit > 0 && doc.pages[0] && (
        <PageThumbnail
          page={doc.pages[0]}
          width={doc.width}
          height={doc.height}
          targetWidth={fit}
        />
      )}
    </div>
  )
}
