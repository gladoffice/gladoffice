// SPDX-License-Identifier: Apache-2.0
// A selected run picture's eight resize handles (docs-picture-tab-ui.md). Its DOM is the
// node's own rendering, so the handles ride in a frame beside the editor, laid over it.
import { Plugin } from '@tiptap/pm/state'
import type { EditorView } from '@tiptap/pm/view'
import { selectedPicture, setPictureAttrs } from '../run-picture'
import { resizeGeometry } from './pictures'

const DIRECTIONS = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w']

const pictureImg = (view: EditorView, pos: number): HTMLImageElement | null => {
  const dom = view.nodeDOM(pos)
  if (!(dom instanceof HTMLElement)) return null
  return dom.matches('img') ? (dom as HTMLImageElement) : dom.querySelector('img')
}

const zoomOf = (el: Element) => {
  const zoomEl = el.closest('.doc-zoom')
  return zoomEl ? parseFloat(getComputedStyle(zoomEl).zoom || '1') || 1 : 1
}

export function runPictureHandlesPlugin(): Plugin {
  return new Plugin({
    view(view) {
      const frame = document.createElement('div')
      frame.className = 'doc-run-pic-frame'
      frame.hidden = true
      for (const direction of DIRECTIONS) {
        const handle = document.createElement('span')
        handle.className = `img-resize-handle img-resize-handle-${direction}`
        handle.dataset.resizeHandle = direction
        frame.append(handle)
      }
      view.dom.parentElement?.append(frame)
      const place = () => {
        // the frame after the editor is gone (a closed tab) has nothing to measure
        if (view.isDestroyed) return
        const picture = selectedPicture(view.state)
        const img =
          picture?.node.type.name === 'docInlineImage' && view.editable
            ? pictureImg(view, picture.pos)
            : null
        frame.hidden = !img
        const parent = frame.offsetParent as HTMLElement | null
        if (!img || !parent) return
        const zoom = zoomOf(frame)
        const box = img.getBoundingClientRect()
        const origin = parent.getBoundingClientRect()
        Object.assign(frame.style, {
          left: `${(box.left - origin.left) / zoom + parent.scrollLeft}px`,
          top: `${(box.top - origin.top) / zoom + parent.scrollTop}px`,
          width: `${box.width / zoom}px`,
          height: `${box.height / zoom}px`,
        })
      }
      frame.addEventListener('mousedown', (event) => {
        const direction = (event.target as HTMLElement).dataset.resizeHandle
        const picture = selectedPicture(view.state)
        const img = picture && pictureImg(view, picture.pos)
        if (!direction || !picture || !img) return
        event.preventDefault()
        const startW = Number(picture.attrs.imageWidthPx) || img.offsetWidth
        const startH = Number(picture.attrs.imageHeightPx) || img.offsetHeight
        const [startX, startY, zoom, prior] = [
          event.clientX,
          event.clientY,
          zoomOf(img),
          img.style.cssText,
        ]
        const geometryAt = (e: MouseEvent) =>
          resizeGeometry(
            direction,
            startW,
            startH,
            (e.clientX - startX) / zoom,
            (e.clientY - startY) / zoom,
          )
        const onMove = (e: MouseEvent) => {
          const { w, h } = geometryAt(e)
          img.style.width = `${w}px`
          img.style.height = `${h}px`
          place()
        }
        const onUp = (e: MouseEvent) => {
          window.removeEventListener('mousemove', onMove)
          window.removeEventListener('mouseup', onUp)
          img.style.cssText = prior
          // a plain click on a handle keeps the stored size
          if (Math.abs(e.clientX - startX) < 2 && Math.abs(e.clientY - startY) < 2) return place()
          const now = selectedPicture(view.state)
          if (now?.node !== picture.node) return place()
          const { w, h } = geometryAt(e)
          view.dispatch(
            setPictureAttrs(view.state.tr, now.pos, now.node, {
              imageWidthPx: Math.round(w),
              imageHeightPx: Math.round(h),
            }),
          )
          view.focus()
        }
        window.addEventListener('mousemove', onMove)
        window.addEventListener('mouseup', onUp)
      })
      // the layout settles after the transaction (pagination, fonts)
      const settle = () => requestAnimationFrame(place)
      window.addEventListener('resize', settle)
      settle()
      return {
        update: settle,
        destroy() {
          window.removeEventListener('resize', settle)
          frame.remove()
        },
      }
    },
  })
}
