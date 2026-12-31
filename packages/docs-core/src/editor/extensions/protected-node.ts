// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import { cleanModel3d, type DocModel3d } from '../../model3d/picture'
import { Node } from '@tiptap/core'
import type { Diagram } from '@gladoffice/diagram-core'
import type { Node as PmNode } from '@tiptap/pm/model'
import { htmlInert } from '../html-inert'
import type { SectionCut } from '../sections-in-text'
import type {
  ChartDisplay,
  DiagramDisplay,
  DrawingAlt,
  FieldDisplay,
  FormulaDisplay,
  ImageEffects,
  NewChart,
  Run,
  StrayIndent,
  TableModel,
  TextboxDisplay,
} from '@gladoffice/docx-engine'
import { loadUntilThere } from '../load-until-there'
import type { ListItemRef } from '../numbering'
import { wireChartEditing } from '../protected-render/chart-editing'
import {
  svgPictureOfMeta,
  persistableImage,
  imageResizePlugin,
  floatingObjectDragPlugin,
} from './pictures'
import { pasteReader } from '../paste-source'
import { runPicturePlugin } from './run-picture-plugin'
import {
  buildProtectedDom,
  pasteIntoField,
  EDITABLE_PROTECTED_SELECTOR,
  wireProtectedInteractionMode,
  wireTableEditing,
  wireFieldEditing,
  wireFormulaLatexEdit,
  wireFormulaEditing,
  attrsEqualExcept,
  mountTextboxEditors,
  typingBesideBlock,
} from './protected-editing'
import { protectedDomSpec } from './protected-spec'
import {
  protectedHasFormatRevision,
  REVISION_ORIGINAL_SPEC,
  revisionDisplayState,
} from '../revision-view'
import type { Decoration } from '@tiptap/pm/view'

export const DocProtected = Node.create({
  name: 'docProtected',
  group: 'block',
  atom: true,
  // Editable descendants switch this off on pointer-down; the explicit handle
  // switches it back on for whole-object movement.
  draggable: true,
  selectable: true,
  addAttributes() {
    // Pasted HTML never fills these: parseHTML below rebuilds a copied picture from its
    // image and size, and every other payload (XML, revisions, indexes) stays default.
    return htmlInert({
      /** as a paragraph's, only when a control around the block is locked (control-locks.ts) */
      sdtShell: { default: null as string | null },
      docxIndex: { default: null as number | null },
      /** the opened block a pasted block comes from: the save writes that block's XML */
      copyOf: { default: null as number | null },
      blockRevision: { default: null as Record<string, string> | null },
      blockType: { default: 'passthrough' },
      /** w:pStyle of field/TOC paragraphs: doc style CSS (spacing/line-height) targets data-style */
      styleId: { default: null as string | null },
      label: { default: '' },
      previewText: { default: '' },
      /** its drawing's alternative text; null when it has no drawing, or a new one untouched */
      alt: { default: null as DrawingAlt | null },
      /** the hidden and moved-away pieces of its text, which an export leaves out */
      leftOut: { default: null },
      imageHref: { default: null },
      imageDataUrl: { default: null as string | null },
      /** an SVG picture's SVG (base64 data URL); imageDataUrl is its PNG fallback (docs-insert-ui.md, SVG pictures) */
      imageSvg: { default: null as string | null },
      oleProgId: { default: null as string | null },
      /** display size in CSS px (blockType === 'image'), editable via drag handles */
      imageWidthPx: { default: null as number | null },
      imageHeightPx: { default: null as number | null },
      /** source crop (a:srcRect) fractions, display-only */
      imageCrop: { default: null as { l: number; t: number; r: number; b: number } | null },
      /** a:lum / a:grayscl / a:biLevel recolor, display-only */
      imageEffects: { default: null as ImageEffects | null },
      /** fill placement (a:fillRect) fractions (negative = bleed), display-only */
      imageFillRect: { default: null as { l: number; t: number; r: number; b: number } | null },
      imageLeadingText: { default: null as string | null },
      imageLeadingFont: { default: null as string | null },
      imageLeadingExplicitSpaceWidthPx: { default: null as number | null },
      imageLeadingImplicitSpaceCount: { default: null as number | null },
      imageParagraphIndentLeft: { default: null as number | null },
      imageParagraphIndentRight: { default: null as number | null },
      imageParagraphIndentFirstLine: { default: null as number | null },
      imageParagraphSpaceBefore: { default: null as number | null },
      imageParagraphSpaceAfter: { default: null as number | null },
      imageEffectExtentTopPx: { default: null as number | null },
      imageEffectExtentBottomPx: { default: null as number | null },
      /** paragraph alignment of the image (w:jc) */
      imageAlign: { default: null as string | null },
      imageWrap: { default: null as string | null },
      /** side wrap with no room for text beside (floating table): band at the offset */
      imageBand: { default: false },
      imageWrapDistTopEmu: { default: null as number | null },
      imageWrapDistBottomEmu: { default: null as number | null },
      imageWrapDistLeftEmu: { default: null as number | null },
      imageWrapDistRightEmu: { default: null as number | null },
      /**
       * Stacking rank of a floating image among overlapping anchors
       * (bring-to-front / send-to-back). Written to the anchor's
       * relativeHeight; higher paints in front. Null = base level.
       */
      imageZOrder: { default: null as number | null },
      /**
       * Free-position offset (EMU) of a floating image with wp:posOffset.
       * Used for drag-to-reposition. Null when the image uses named alignment
       * or is inline.
       */
      imageOffsetXEmu: { default: null as number | null },
      /** wp:anchor locked="1": keep the anchor paragraph fixed while dragging */
      imageAnchorLocked: { default: false },
      /** margin-relative wp:align preset (Word position gallery) */
      imagePosH: { default: null as string | null },
      imagePosV: { default: null as string | null },
      imageOffsetYEmu: { default: null as number | null },
      imageRelV: { default: null as string | null },
      imageRelH: { default: null as string | null },
      /** display-only table structure (blockType === 'table') */
      table: { default: null as TableModel | null },
      /** display-only rendering for field passthrough paragraphs */
      fieldDisplay: { default: null as FieldDisplay | null },
      /** decorative rule drawing: render as a horizontal line, not a chip */
      decorative: { default: false },
      /** stroke display of a decorative rule; null = default 1px full-width line */
      ruleColorHex: { default: null as string | null },
      ruleThicknessPx: { default: null as number | null },
      ruleWidthPx: { default: null as number | null },
      /** broken picture (missing rel/media): empty frame + alt text at the declared extent */
      brokenImage: { default: false },
      /** invisible body-level marker (stray bookmarkEnd…): render nothing, keep position */
      invisibleMarker: { default: false },
      /** paragraph attrs of the anchor paragraph's own empty line (display only) */
      anchorLine: { default: null as Record<string, unknown> | null },
      /** display-only anchored textboxes (code boxes, callout cards) */
      textboxes: { default: null as TextboxDisplay[] | null },
      anchorSnapToGrid: { default: null as false | null },
      /** the anchor paragraph's own runs next to content textboxes (display-only) */
      strayRuns: { default: null as Run[] | null },
      strayStyleId: { default: null as string | null },
      strayIndent: { default: null as StrayIndent | null },
      strayAlign: { default: null as string | null },
      /** numbering reference of the anchor paragraph (ListNumberingExtension counts it and sets --li-marker) */
      strayList: { default: null as ListItemRef | null },
      /** editable OMML leaf tokens; formula structure remains protected */
      formulaDisplay: { default: null as FormulaDisplay | null },
      /** embedded chart data model; cached texts/numbers editable, structure protected */
      chartDisplay: { default: null as ChartDisplay | null },
      /** display-only SmartArt degrade (precomputed diagram drawing shapes) */
      diagramDisplay: { default: null as DiagramDisplay | null },
      /** self-contained OOXML fragment for editor-created content (new tables) */
      genXml: { default: null as string | null },
      /** what Update Field put in the number fields of the opened paragraph (caption-numbers.ts) */
      fieldNumbers: { default: null as Array<string | null> | null },
      /** of a new section break */
      cut: { default: null as SectionCut | null },
      /** new image awaiting embedding at save time */
      genImage: {
        default: null as {
          base64: string
          mime: string
          widthPx: number
          heightPx: number
          /** an SVG picture's SVG, base64: saved as an svgBlip over the PNG */
          svg?: string
        } | null,
      },
      /** picture rotation (deg clockwise, 0-359) and mirror flips (a:xfrm rot/flipH/flipV) */
      imageRotDeg: { default: null as number | null },
      imageFlipH: { default: false },
      imageFlipV: { default: false },
      /** picture outline (pic:spPr a:ln solid fill, display-only) */
      imageBorder: { default: null as { color: string; widthPt: number } | null },
      /** replacement bytes for an original image (crop/background removal/replace):
       *  the drawing XML — and with it docxIndex, wrap and position — survives */
      imageReplace: {
        default: null as { base64: string; mime: string; svgBase64?: string } | null,
      },
      /** a 3D picture's model, camera and poster key (docs/spec/docs-model3d.md) */
      model3d: { default: null as DocModel3d | null },
      /** new chart awaiting embedding at save time (data snapshot; edits live in chartDisplay) */
      genChart: { default: null as NewChart | null },
      /** a new or edited SmartArt outline, written as SmartArt at save time (docs/spec/smartart.md) */
      genDiagram: { default: null as Diagram | null },
    })
  },
  parseHTML() {
    /** a copied picture rebuilds from its inner img + meta payload; other
     *  protected kinds keep the default attrs (their payloads cannot travel
     *  through HTML) — r136 */
    const imageAttrsFrom = (el: HTMLElement): Record<string, unknown> | null => {
      const img = el.querySelector?.('img.doc-protected-img') as HTMLImageElement | null
      let meta: Record<string, unknown> = {}
      try {
        meta = JSON.parse(el.getAttribute('data-image-meta') ?? '{}') as Record<string, unknown>
      } catch {
        /* stripped payload: size falls back below */
      }
      const svg = svgPictureOfMeta(meta)
      const src = svg?.imageDataUrl ?? img?.getAttribute('src') ?? ''
      // persistable formats only: a bmp/webp/svg picture would display and
      // then silently vanish on save — the placeholder shell is honest
      if (!persistableImage(src)) return null
      const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : null)
      const str = (v: unknown) => (typeof v === 'string' && v ? v : null)
      return {
        blockType: 'image',
        label: 'Image',
        imageDataUrl: src,
        imageWidthPx: num(meta.imageWidthPx) ?? num(img?.width) ?? null,
        imageHeightPx: num(meta.imageHeightPx) ?? num(img?.height) ?? null,
        imageAlign: str(meta.imageAlign),
        imageWrap: str(meta.imageWrap),
        model3d: cleanModel3d(meta.model3d),
        imageSvg: svg?.imageSvg ?? null,
        ...pasteReader.placeAndLook(el, meta),
      }
    }
    return [
      {
        tag: 'div[data-doc-protected]',
        getAttrs: (el) => imageAttrsFrom(el as HTMLElement),
      },
      // bare data-URL <img> (our own image-copy clipboard html, or rich
      // sources that inline the bitmap); http images keep going through the
      // dedicated insert paths, so this rule stays data:-only
      {
        tag: 'img[src]',
        getAttrs: (el) => {
          const img = el as HTMLImageElement
          const src = img.getAttribute('src') ?? ''
          if (!persistableImage(src)) return false
          let meta: Record<string, unknown> = {}
          try {
            meta = JSON.parse(img.getAttribute('data-image-meta') ?? '{}') as Record<
              string,
              unknown
            >
          } catch {
            /* foreign img without our payload: presentation size below */
          }
          const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : null)
          const str = (v: unknown) => (typeof v === 'string' && v ? v : null)
          return {
            blockType: 'image',
            label: 'Image',
            imageDataUrl: src,
            imageWidthPx: num(meta.imageWidthPx) ?? (img.width || null),
            imageHeightPx: num(meta.imageHeightPx) ?? (img.height || null),
            imageAlign: str(meta.imageAlign),
            imageWrap: str(meta.imageWrap),
            model3d: cleanModel3d(meta.model3d),
          }
        },
      },
    ]
  },
  renderHTML({ node }) {
    return protectedDomSpec(node) as never
  },
  addNodeView() {
    return ({ node, editor, getPos }) => {
      let currentNode = node
      // static runs draw the view they were built in (textSpanSpec)
      const builtOriginal =
        revisionDisplayState.mode === 'original' && protectedHasFormatRevision(node.attrs)
      const dom = buildProtectedDom(currentNode)
      dom.addEventListener('paste', pasteIntoField)
      const getNode = () => currentNode
      const pos = getPos as () => number | undefined
      const textboxes = mountTextboxEditors(dom, getNode, pos, editor.view)
      const table = wireTableEditing(dom, getNode, pos, editor.view)
      const field = wireFieldEditing(dom, getNode, pos, editor.view)
      const formula = wireFormulaEditing(dom, getNode, pos, editor.view)
      const chart = wireChartEditing(dom, getNode, pos, editor.view)
      // the plot's SVG drawing loads on first use (the Docs print parts' chunk), so a
      // document without charts opens without it
      const chartModel = currentNode.attrs.chartDisplay as ChartDisplay | null
      const closed = new AbortController()
      // while the drawing is missing, as after a lost connection, the values show instead
      const values = (display: string) =>
        dom.querySelector<HTMLElement>('.doc-chart-data')?.style.setProperty('display', display)
      const drawing = () =>
        import('../protected-render/chart-svg').catch((error: unknown) => {
          values('table')
          throw error
        })
      if (chartModel?.series.length)
        void loadUntilThere(drawing, closed.signal).then(
          (m) => {
            if (!m) return
            values('')
            m.drawChartSvg(dom, chartModel)
          },
          () => undefined,
        )
      const cleanups = [
        wireProtectedInteractionMode(
          dom,
          pos,
          editor.view,
          textboxes ?? table ?? field ?? formula ?? chart,
        ),
        wireFormulaLatexEdit(dom, getNode, pos),
        table?.cleanup,
        field?.cleanup,
        formula?.cleanup,
        chart?.cleanup,
        textboxes?.cleanup,
        () => closed.abort(),
      ]
      return {
        dom,
        update: (n: PmNode, decorations: readonly Decoration[]) => {
          if (n.type.name !== 'docProtected') return false
          const original = decorations.some((d) => d.spec[REVISION_ORIGINAL_SPEC])
          if (original !== builtOriginal) return false
          if (n.eq(currentNode)) {
            currentNode = n
            return true
          }
          // Pagination still needs the measured element after refreshing its page number.
          const next = n.attrs.fieldDisplay
          if (
            next?.kind === 'tocLine' &&
            field &&
            attrsEqualExcept(n.attrs, currentNode.attrs, 'fieldDisplay') &&
            attrsEqualExcept(next, currentNode.attrs.fieldDisplay, 'right')
          ) {
            currentNode = n
            dom.querySelector('.doc-toc-page')!.textContent = next.right
            return true
          }
          // textbox commits only swap the textboxes attr; the sub-editors are
          // the source of truth, so keep the DOM (and editing session) alive
          if (textboxes && attrsEqualExcept(n.attrs, currentNode.attrs, 'textboxes')) {
            currentNode = n
            textboxes.sync(n.attrs.textboxes as TextboxDisplay[] | null)
            return true
          }
          // other attribute change (resize, table commit, ...): recreate DOM
          return false
        },
        // cell edits live in the DOM until committed on focusout; never re-parse
        ignoreMutation: () => true,
        stopEvent: (event: Event) => {
          const target = event.target as HTMLElement | null
          if (target?.closest?.('.doc-formula-edit')) return true
          // Let ProseMirror plugins receive handle presses; floating-object
          // dragging is implemented at the editor-view level.
          if (target?.closest?.('.doc-move-handle')) return false
          // Shape bodies (prst textboxes) drag-to-move on a plain press (Word
          // parity); a double-click still reaches the inner editor for the caret
          if (
            event.type === 'mousedown' &&
            (event as MouseEvent).detail < 2 &&
            target?.closest?.('.doc-textbox') &&
            !dom.classList.contains('doc-content-editing') &&
            (currentNode.attrs.textboxes as TextboxDisplay[] | null)?.[0]?.prst
          ) {
            return false
          }
          const contentTarget = target?.closest?.(EDITABLE_PROTECTED_SELECTOR)
          return (
            !!contentTarget &&
            (event.type === 'mousedown' || dom.classList.contains('doc-content-editing'))
          )
        },
        destroy: () => cleanups.forEach((c) => c?.()),
      }
    }
  },
  addProseMirrorPlugins() {
    return [
      imageResizePlugin(),
      floatingObjectDragPlugin(),
      runPicturePlugin(),
      typingBesideBlock(),
    ]
  },
})
