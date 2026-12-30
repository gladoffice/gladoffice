// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import { MARKUP_AREA_W } from '@gladoffice/docs-core/editor/margin-annotations'
import { twipsToPx } from './units'
import { type ZoomFitMode, clampDocsZoom } from './wheel-zoom'
import { untrack } from 'svelte'
import type { DocumentPanels } from './document-panels.svelte'
import type { DocumentState } from './document-state.svelte'
import type { DocumentControllerOptions } from './document-controller.svelte'

export function createDocumentZoom(
  options: DocumentControllerOptions,
  panels: DocumentPanels,
  st: DocumentState,
) {
  const { setZoom } = st
  const markupExtra = $derived.by(() => {
    void [panels.comments, panels.revisionDisplay]
    return (() =>
      panels.revisionDisplay !== 'simple' && panels.comments.some((c) => !c.parentId && !c.done)
        ? MARKUP_AREA_W
        : 0)()
  })

  /** null behind another tab or Home too, where it is 0 wide: a zoom fitted to that is nobody's */
  const shownScroller = () => {
    const scroller = options.root()?.querySelector('.editor-scroll')
    return scroller?.clientWidth ? scroller : null
  }

  const rawFitWidth = $derived.by(() => {
    void [st.section, markupExtra]
    return () => {
      if (!st.section) return null
      const scroller = shownScroller()
      if (!scroller) return null
      return ((scroller.clientWidth - 48) / (twipsToPx(st.section.pageWidth) + markupExtra)) * 100
    }
  })

  const lastFitRef: { current: { mode: ZoomFitMode; value: number } | null } = { current: null }

  const zoomLiveRef = { current: untrack(() => st.zoom) }

  $effect(() => {
    void [st.zoom]
    return untrack(() => {
      zoomLiveRef.current = st.zoom
    })
  })

  const fitZoomFor = $derived.by(() => {
    void [st.section, markupExtra]
    return (mode: ZoomFitMode): number | null => {
      if (!st.section) return null
      const scroller = shownScroller()
      if (!scroller) return null
      const pad = 48
      const wFit =
        ((scroller.clientWidth - pad) / (twipsToPx(st.section.pageWidth) + markupExtra)) * 100
      const hFit = ((scroller.clientHeight - pad) / twipsToPx(st.section.pageHeight)) * 100
      const textW = twipsToPx(st.section.pageWidth - st.section.marginLeft - st.section.marginRight)
      const tFit = ((scroller.clientWidth - pad) / (textW + markupExtra)) * 100
      // whole page = the entire page visible, so it must fit both dimensions;
      // floor, not round: rounding up would push the page past the pane edge
      const next = mode === 'width' ? wFit : mode === 'text' ? tFit : Math.min(wFit, hFit)
      return clampDocsZoom(Math.floor(next))
    }
  })

  const zoomFit = $derived.by(() => {
    void [fitZoomFor]
    return (mode: ZoomFitMode) => {
      const applied = fitZoomFor(mode)
      if (applied == null) return
      lastFitRef.current = { mode, value: applied }
      setZoom(applied)
    }
  })

  $effect(() => {
    void [st.doc, zoomFit, rawFitWidth]
    return untrack(() => {
      const el = options.root()?.querySelector('.editor-scroll')
      if (!st.doc || !el) return
      let lastWidth = -1
      const ro = new ResizeObserver(() => {
        const raw = rawFitWidth()
        if (raw == null) return
        const widthChanged = el.clientWidth !== lastWidth
        lastWidth = el.clientWidth
        const lf = lastFitRef.current
        if (lf != null && Math.abs(zoomLiveRef.current - lf.value) <= 0.5) {
          zoomFit(lf.mode) // fit mode: follow the container in the user's chosen fit
          return
        }
        // The overflow test uses the uncapped ratio: a manual zoom that still
        // fits (or is smaller than fit) is the user's choice and must be kept.
        // A height-only change (a classic horizontal scrollbar appearing for the
        // zoomed-in page) must not clamp a zoom the user just chose.
        if (!widthChanged || zoomLiveRef.current <= raw + 0.5) return
        zoomFit('width')
      })
      ro.observe(el)
      return () => ro.disconnect()
    })
  })

  $effect(() => {
    void [st.doc, markupExtra, rawFitWidth, zoomFit]
    return untrack(() => {
      if (!st.doc) return
      const raw = rawFitWidth()
      if (raw == null) return
      const lf = lastFitRef.current
      if (lf != null && Math.abs(zoomLiveRef.current - lf.value) <= 0.5) zoomFit(lf.mode)
      else if (zoomLiveRef.current > raw + 0.5) zoomFit('width')
    })
  })

  const preReadZoomRef: {
    current: {
      zoom: number
      fit: { mode: ZoomFitMode; value: number } | null
    } | null
  } = { current: null }

  $effect(() => {
    void [st.readMode]
    return untrack(() => {
      if (st.readMode) {
        preReadZoomRef.current = { zoom: zoomLiveRef.current, fit: lastFitRef.current }
        lastFitRef.current = null
        zoomLiveRef.current = 100
        setZoom(100)
      } else if (preReadZoomRef.current) {
        const prev = preReadZoomRef.current
        preReadZoomRef.current = null
        lastFitRef.current = prev.fit
        zoomLiveRef.current = prev.zoom
        setZoom(prev.zoom)
      }
    })
  })

  return {
    get fitZoomFor() {
      return fitZoomFor
    },
    get zoomFit() {
      return zoomFit
    },
  }
}
