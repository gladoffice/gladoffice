<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import Bar from '@gladoffice/annotate/AnnotateBar.svelte'
  import type { AnnotateHost } from '@gladoffice/annotate/host'
  import { annotate } from '@gladoffice/annotate/state'
  import { t } from '../i18n'
  import { locale } from '../i18n/locale.svelte'
  import { editor } from '../store/editorStore.svelte'
  import { getEditorConfig } from '../components/config'
  import { errorToast, toast } from '../components/overlays.svelte'
  import { preview } from '../components/responsive/preview.svelte'
  import { pageHeight } from '../utils/pages'
  import { aabbOf } from '../utils/geometry'
  import { pagePlacement } from '../utils/transform'
  import { annotatedPage, pageWords, type AnnotationView } from './payload'

  /** Annotate for AI over the canvas (docs/spec/editors.md): the shared bar with the artboard as its host. */
  let { side = true }: { side?: boolean } = $props()
  const config = getEditorConfig()

  /** a website's or app's preview: the page as the canvas draws it at that width */
  const view = $derived.by((): AnnotationView | undefined =>
    preview.active && preview.layout
      ? {
          page: preview.layout.page,
          width: preview.width,
          height: preview.layout.height,
          breakpoint: preview.bp,
        }
      : undefined,
  )

  // Slide Master view edits the masters, not the slides an AI is sent: annotating ends
  $effect(() => {
    if (editor.masterView) annotate.close()
  })

  const host: AnnotateHost = {
    t,
    get lang() {
      return locale.current
    },
    get page() {
      return { id: editor.page.id, width: view?.width }
    },
    keyboardPoint() {
      const page = view?.page ?? editor.page
      const boxes = editor.selection
        .map((id) => pagePlacement(page, id))
        .filter((place) => !!place)
        .map((place) => aabbOf(place))
      const box = boxes.length
        ? boxes.reduce(
            (r, b) => ({
              x0: Math.min(r.x0, b.x),
              y0: Math.min(r.y0, b.y),
              x1: Math.max(r.x1, b.x + b.width),
              y1: Math.max(r.y1, b.y + b.height),
            }),
            { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity },
          )
        : {
            x0: 0,
            y0: 0,
            x1: view?.width ?? editor.doc.width,
            y1: view?.height ?? pageHeight(editor.doc, editor.page),
          }
      return { x: (box.x0 + box.x1) / 2, y: (box.y0 + box.y1) / 2 }
    },
    content(set) {
      const doc = editor.documentNow
      const pageIndex = doc.pages.findIndex((p) => p.id === set.pageId)
      // drawn at another preview width than the canvas shows now: not this view's marks
      if (pageIndex < 0 || set.width !== view?.width) return null
      const shown = view
      const page = annotatedPage(doc, pageIndex, shown)
      return {
        page,
        words: pageWords(page.id, page, page.preview),
        pageIndex,
        number: pageIndex + 1,
        pictures: async () => (await import('./draw')).annotationImages(doc, pageIndex, set, shown),
      }
    },
    get send() {
      return config.sendAnnotation
    },
    toast,
    failed: errorToast,
  }
</script>

<Bar {host} {side} />
