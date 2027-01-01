<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Modified by GladOffice. -->
<script lang="ts">
  import { trustedHtml } from '@gladoffice/platform/trusted-types'
  import type { HeaderFooter, SectionSettings } from '@gladoffice/docx-engine'

  import {
    effectiveBottomPx,
    effectiveHfRefs,
    effectiveTopPx,
    formatPageNumber,
    noteAreaPlacement,
    verticalNotePlacement,
    hfVariantOf,
    type PageHf,
    pageHfStrips,
    pageNumbers,
    sectionBidi,
    sectionColGeom,
    columnSeparatorStyles,
    sectionFirstPages,
    sectionVertical,
    sectionPageBox,
    seamWindow,
    verticalNoteAreas,
    verticalNotesBox,
    type PageNoteItem,
    type PageSlice,
    type PageTablePiece,
  } from '@gladoffice/docs-core/pagination'
  import { pageMargins } from '@gladoffice/docs-core/page-margins'
  import { hfHeaderGeom, FOOTNOTE_SEPARATOR_H } from '@gladoffice/docs-core/line-metrics'
  import { syncPreviewLineNumbers } from '@gladoffice/docs-core/editor/line-numbers'

  import {
    pageBorderArtStripStyle,
    pageBorderStyleOf,
  } from '@gladoffice/docs-core/editor/pagination-gaps'
  import { endnoteColumns } from '../renderer/last-page-footnotes'
  import { appendPageNote, noteFlowStyle } from '../renderer/note-dom'
  import {
    hfFloatPagePos,
    hfImageHangsOnPara,
    hfReservedHeightPx,
    hfStripGeom,
  } from '@gladoffice/docs-core/editor/hf-dom'
  import { onMount, untrack } from 'svelte'
  import { translate, type StringKey } from '@gladoffice/docs-core/i18n/locale'
  import type { PreviewProps } from '../renderer/pagination-preview-props'
  import { emptyPreview, snapshotPreview } from '../renderer/pagination-preview-snapshot'
  import { facesLoaded } from '../web/pdf-export/sheets'
  import { twipsToPx } from '../renderer/units'
  import {
    MARKUP_EXTRA_W,
    MARKUP_BAND_GUTTER,
    BUBBLE_ENTRY,
    BUBBLE_RIGHT_PAD,
    BUBBLE_STACK_GAP,
    BUBBLE_LINE_H,
    REV_LINE_H,
    REV_PAD_H,
    REV_STACK_GAP,
    REV_TEXT_MAX,
    REV_METRICS,
    estimateBubbleHeight,
    type BalloonItem,
    mergeBalloonLists,
    stackBalloons,
    prunedCloneHtml,
    bodyWindowHeight,
    pinnedCloneCss,
    tableWindows,
  } from '../renderer/pagination-preview-model'
  import { pagePictureVars } from '../renderer/page-picture-vars'
  import { previewStyle, scopePreviewCss } from '../renderer/preview-style'
  import PreviewFloatImage from './PreviewFloatImage.svelte'
  import PreviewHeaderFooter from './PreviewHeaderFooter.svelte'
  import { isComposing } from '@gladoffice/ui/composing'
  let {
    section,
    canvasTop,
    sections,
    mirrorMargins = false,
    sectionEnds,
    hfParts,
    parsed,
    colMode,
    hf,
    watermark,
    pageColor,
    pagePicture,
    watermarkDirty,
    watermarkPicture,
    blockMetaOf,
    pageFootnotesOf,
    endnoteItems,
    resolveHf,
    clearPageGaps,
    comments,
    anchorBlocks,
    revisionView,
    onExportPdf,
    exportBusy = false,
    exportStatus = '',
    hidden = false,
    onClose,
    onOpenLink,
    suppressEscape,
    lang,
    source,
  }: PreviewProps = $props()
  const t = (key: StringKey, params?: Record<string, string | number>) =>
    translate(lang, key, params)
  const instanceId = $props.id()
  const previewId = 'pv-' + instanceId.replace(/[^a-zA-Z0-9_-]/g, '')
  let root: HTMLDivElement
  let scroll: HTMLDivElement | undefined = $state()
  let snapshot = $state.raw(emptyPreview(untrack(() => sections)))
  const {
    slices,
    splitCss,
    vertCss,
    leakCss,
    pageNotes,
    textEnds,
    endnotesTop,
    html,
    cloneKids,
    secs,
    flowW,
    commentSpots,
    revSpots,
    fields,
  } = $derived(snapshot)
  const canvasContentW = $derived(
    twipsToPx(section.pageWidth - section.marginLeft - section.marginRight),
  )
  /** Settings of the page's section (single-section documents fall back to the canvas geometry) */
  const settingsOf = (slice: PageSlice): SectionSettings =>
    secs[Math.min(slice.section, secs.length - 1)]?.settings ?? section
  /** Clone width: the width the pages were measured at (per-block column and
   *  section width decorations ride the clone) */
  const wrapWOf = (sectionIdx: number): number =>
    flowW ??
    sectionPageBox(secs[Math.min(sectionIdx, Math.max(secs.length - 1, 0))]?.settings ?? section)
      .contentWidth

  // where focus goes back when the preview closes, or hides while its export finishes
  let opener: HTMLElement | null = null
  const layoutPending = () => !!source?.closest('.editor-scroll[data-layout-pending]')
  /** The sheets are cut once: from the layout with the document's fonts, not their stand-ins. */
  async function laidOut() {
    await facesLoaded(document)
    // Safari tells late that a font has come (font-loads.ts)
    document.fonts?.dispatchEvent(new Event('loadingdone'))
    while (root && layoutPending()) await new Promise((done) => setTimeout(done, 50))
  }
  const cutSheets = () => {
    snapshot = snapshotPreview({
      section,
      canvasTop,
      sections,
      mirrorMargins,
      sectionEnds,
      hfParts,
      parsed,
      colMode,
      hf,
      watermark,
      watermarkDirty,
      watermarkPicture,
      blockMetaOf,
      pageFootnotesOf,
      endnoteItems,
      resolveHf,
      clearPageGaps,
      comments,
      anchorBlocks,
      revisionView,
      onExportPdf,
      onClose,
      suppressEscape,
      lang,
      source,
    })
  }
  onMount(() => {
    opener = document.activeElement as HTMLElement | null
    if (document.fonts?.status === 'loading' || layoutPending())
      void laidOut().then(() => root && cutSheets())
    else cutSheets()
    const closeButton = root.querySelector<HTMLButtonElement>('.pv-dismiss')
    if (!suppressEscape) closeButton?.focus({ preventScroll: true })
    return () => {
      if (
        opener?.isConnected &&
        (root.contains(document.activeElement) || document.activeElement === document.body)
      )
        opener.focus({ preventScroll: true })
    }
  })
  $effect(() => {
    if (!hidden || !root?.contains(document.activeElement)) return
    if (opener?.isConnected) opener.focus({ preventScroll: true })
    else (document.activeElement as HTMLElement).blur()
  })
  $effect(() => {
    // hidden while its export finishes: Esc belongs to the editor again
    if (suppressEscape || hidden) return
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !isComposing(event) && !event.defaultPrevented) {
        event.preventDefault()
        event.stopPropagation()
        onClose()
      }
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  })
  $effect(() => {
    void [slices, commentSpots, revSpots]
    if (scroll) syncPreviewLineNumbers(scroll, secs, blockMetaOf)
  })
  const multiSection = $derived(secs.length > 1)
  const commentById = $derived(new Map((comments ?? []).map((c) => [c.id, c])))
  const effRefs = $derived(effectiveHfRefs(secs))
  // single-section also uses pageNumbers: pgNumType w:start renumbering applies to single-section documents too
  const nums = $derived(secs.length > 0 ? pageNumbers(slices, secs) : slices.map((_, i) => i + 1))
  const firsts = $derived(sectionFirstPages(slices))

  const toHf = (rId: string | undefined): HeaderFooter | null => {
    const part = rId ? hfParts[rId] : undefined
    if (!part) return null
    return {
      text: part.text,
      pageNumber: part.hasPageNumber,
      paras: part.paras.length > 0 ? part.paras : undefined,
    }
  }

  /** Single section: the resolver's pending state (strip edits land there, not in `hf`); multi-section: pick by each section's references */
  const hfFor = (i: number): PageHf => {
    if (slices[i].parityBlank) return { header: null, footer: null }
    const pageNo = nums[i]
    if (!multiSection) {
      const variant = hfVariantOf(hf.titlePg, i === 0, hf.evenOddHf, pageNo)
      return pageHfStrips(variant, resolveHf && ((kind) => resolveHf(secs, 0, kind, variant)), hf)
    }
    const slice = slices[i]
    const sec = secs[Math.min(slice.section, secs.length - 1)]
    const refs = effRefs[Math.min(slice.section, effRefs.length - 1)]
    const variant = hfVariantOf(sec.titlePg, firsts[i], hf.evenOddHf, pageNo)
    if (resolveHf) {
      const h = resolveHf(secs, slice.section, 'header', variant)
      const f = resolveHf(secs, slice.section, 'footer', variant)
      return { header: h.value, footer: f.value, headerImages: h.images, footerImages: f.images }
    }
    const headerRId = refs.header[variant]
    const footerRId = refs.footer[variant]
    return {
      header: toHf(headerRId),
      footer: toHf(footerRId),
      headerImages: headerRId ? hfParts[headerRId]?.images : undefined,
      footerImages: footerRId ? hfParts[footerRId]?.images : undefined,
    }
  }
  function followLink(e: MouseEvent) {
    const a = (e.target as Element | null)?.closest?.('a[href]')
    if (!a) return
    e.preventDefault()
    if (e.ctrlKey || e.metaKey) onOpenLink?.(a.getAttribute('href') ?? '')
  }
</script>

{#snippet tablePieces(
  tables: PageTablePiece[] | undefined,
  place: { top: number; left: number; right: number; paddingLeft?: number; paddingRight?: number },
  wrapW: number | undefined,
)}{#each tables ?? [] as table}{#each tableWindows(table) as win}<div
        class={win.isHeader ? 'pv-clip pv-repeated-rows' : 'pv-clip'}
        style={previewStyle({
          position: 'absolute',
          ...place,
          top: place.top + win.top,
          height: win.to - win.from,
        })}
      >
        <div class="pv-offset" style={previewStyle({ marginTop: -win.from, width: wrapW })}>
          <div class={`doc-page pv-content pv-table pv-table-${table.block}`}>
            {@html trustedHtml(cloneKids ? prunedCloneHtml(cloneKids, win.from, win.to) : html)}
          </div>
        </div>
      </div>{/each}{/each}{/snippet}

{#snippet noteEntry(
  n: PageNoteItem,
  kind: 'footnote' | 'endnote',
  minHeight: number,
  separator: boolean,
)}
  <div
    class="pv-footnote"
    data-note={`${kind} ${n.id}`}
    style={previewStyle({
      ...(n.flow ? { minBlockSize: `${minHeight}px` } : { minHeight }),
      ...(n.lineHeightPx ? { lineHeight: `${n.lineHeightPx}px` } : {}),
      ...(n.fontSizePt ? { fontSize: `${n.fontSizePt}pt` } : {}),
      ...(n.fontFamily ? { fontFamily: n.fontFamily } : {}),
    })}
  >
    {#if separator}<div class="pv-endnote-separator"></div>{/if}
    <div
      {@attach (el) => {
        appendPageNote(el, n, kind)
        return () => el.replaceChildren()
      }}
    ></div>
  </div>
{/snippet}

<div class="pagination-preview" class:pv-hidden={hidden} id={previewId} bind:this={root}>
  <div class="pv-toolbar">
    <span class="pv-title">{t('appPaginationPreview')}</span><span class="pv-count"
      >{t('appTotalPagesN', { n: slices.length })}</span
    >{#if exportBusy}<span class="pv-hint pv-status" role="status">{exportStatus}</span>{:else}<span
        class="pv-hint">{t('appPvHint')}</span
      >{/if}<button
      class="pv-close"
      data-tip={t('appPvExportTip')}
      aria-busy={exportBusy ? 'true' : undefined}
      onclick={onExportPdf}>{t('appExportPdf')}</button
    ><button class="pv-close pv-dismiss" onclick={onClose}>{t('appClose')}</button>
  </div>
  <svelte:element this={"style"}
    >{scopePreviewCss(pinnedCloneCss(slices.length), previewId)}</svelte:element
  >{#if splitCss}<svelte:element this={"style"}
      >{scopePreviewCss(splitCss, previewId)}</svelte:element
    >{/if}{#if vertCss}<svelte:element this={"style"}
      >{scopePreviewCss(vertCss, previewId)}</svelte:element
    >{/if}{#if pagePicture}<svelte:element this={"style"}
      >{scopePreviewCss(
        `.pv-page{${previewStyle(pagePictureVars(pagePicture))}}`,
        previewId,
      )}</svelte:element
    >{/if}{#if leakCss}<svelte:element this={"style"}
      >{scopePreviewCss(leakCss, previewId)}</svelte:element
    >{/if}
  <!-- a link in a page never navigates this frame; Ctrl/Cmd+click opens it like the editor -->
  <div class="pv-scroll" aria-hidden="true" bind:this={scroll} onclick={followLink}>
    {#each slices as slice, i}
      {@const parts = hfFor(i)}
      {@const s = settingsOf(slice)}
      {@const sideMargins = pageMargins(s, nums[i], mirrorMargins)}
      {@const mL = twipsToPx(sideMargins.left)}
      {@const mR = twipsToPx(sideMargins.right)}
      {@const pageBox = sectionPageBox(s)}
      {@const pageW = pageBox.width}
      {@const pageH = pageBox.height}
      {@const secContentW = pageBox.contentWidth}
      {@const mTop = effectiveTopPx(
        s,
        hfReservedHeightPx(
          'header',
          parts.header,
          secContentW,
          parts.headerImages,
          hfHeaderGeom(s),
        ),
      )}
      {@const footerReservedPx = hfReservedHeightPx(
        'footer',
        parts.footer,
        secContentW,
        parts.footerImages,
      )}
      {@const mBottom = effectiveBottomPx(s, footerReservedPx)}
      {@const contentH = pageH - mTop - mBottom}
      {@const notes = pageNotes[i] ?? []}
      {@const notesH =
        notes.length > 0 ? notes.reduce((sum, n) => sum + n.height, 0) + FOOTNOTE_SEPARATOR_H : 0}
      {@const usedH = Math.min(slice.end - slice.start, contentH)}
      {@const vSpare = Math.max(0, contentH - usedH)}
      {@const vOffset = sectionVertical(s)
        ? 0
        : s.vAlign === 'center'
          ? vSpare / 2
          : s.vAlign === 'bottom'
            ? vSpare
            : 0}
      {@const fill = pageW - mL - mR}
      {@const headerH = slice.repeatHeader?.height ?? 0}
      {@const flow = notes[0]?.flow}
      {@const noteArea = flow
        ? verticalNotePlacement(notesH, textEnds[i], slice, fill)
        : noteAreaPlacement(notesH, textEnds[i], slice, { pageH, mTop, mBottom, headerH, vOffset })}
      {@const noteAreas = flow
        ? verticalNoteAreas(notes, { left: mL, top: mTop, fill }, textEnds[i], slice)
        : notes.length > 0
          ? [
              {
                items: notes,
                left: mL,
                width: fill,
                height: notesH,
                ...(noteArea.top === null
                  ? { bottom: twipsToPx(s.marginBottom) }
                  : { top: noteArea.top }),
              },
            ]
          : []}
      <!-- a stop may hang at the end of a vertical line: the window opens to the paper's edge there -->
      {@const lineEnd = sectionVertical(s)}
      {@const openTop = i === 0 || lineEnd === 'btLr' ? mTop : Math.min(slice.liftTop ?? 0, mTop)}
      {@const openBottom = lineEnd && lineEnd !== 'btLr' ? mBottom : 0}
      {@const seam = seamWindow(slice, slices[i + 1])}
      {@const seamLift = lineEnd ? 0 : Math.max(seam.lift, 0)}
      {@const bodyLift = slice.repeatHeader ? 0 : seam.lift}
      {@const pageNoText = formatPageNumber(
        nums[i],
        secs[Math.min(slice.section, secs.length - 1)]?.pageNumberFmt,
      )}
      {@const pageBorder = pageBorderStyleOf({
        ...s,
        marginTop:
          parts.header || parts.headerImages?.length
            ? Math.min(s.marginTop, s.headerDist ?? 720)
            : s.marginTop,
        marginBottom:
          parts.footer || parts.footerImages?.length
            ? Math.min(s.marginBottom, s.footerDist ?? 720)
            : s.marginBottom,
      })}
      {@const firstOfSection = i === 0 || slices[i - 1].section !== slice.section}
      {@const drawPageBorder =
        pageBorder &&
        !(pageBorder.display === 'firstPage' && !firstOfSection) &&
        !(pageBorder.display === 'notFirstPage' && firstOfSection)}
      {@const markupOn = commentSpots.length > 0 || revSpots.length > 0}
      {@const markupK = pageW / (pageW + MARKUP_EXTRA_W)}
      {@const markupOffY = (pageH - pageH * markupK) / 2}
      {@const markupTransform = {
        transform: `translateY(${markupOffY}px) scale(${markupK})`,
        transformOrigin: '0 0',
      } as const}
      <div
        class="pv-page"
        data-preview-id={previewId}
        data-pv-page={i}
        data-pv-section={slice.section}
        inert
        style={previewStyle({
          width: pageW,
          height: pageH,
          backgroundColor: pageColor ? `#${pageColor}` : undefined,
          '--pv-page-h': `${pageH}px`,
          '--page-w': `${pageW}px`,
          '--page-h': `${pageH}px`,
          '--section-content-w': `${secContentW}px`,
          '--header-dist': `${pageBox.headerDist}px`,
          '--footer-dist': `${pageBox.footerDist}px`,
          '--pv-mr': `${mR}px`,
          '--pv-ml': `${mL}px`,
          '--pv-mt': `${mTop}px`,
          '--pv-mt-page': `${twipsToPx(s.marginTop)}px`,
        })}
      >
        <div
          class="pv-sheet"
          style={previewStyle({
            padding: `${mTop}px ${mR}px ${mBottom}px ${mL}px`,
            ...(markupOn ? markupTransform : {}),
          })}
        >
          {#each columnSeparatorStyles(slice, secs, mTop, contentH) as rule}
            <div class="doc-column-separator" aria-hidden="true" style={rule}></div>
          {/each}
          {#if !slice.parityBlank && watermark && watermarkDirty}<div
              class="page-watermark"
              aria-hidden="true"
            >
              {watermark}
            </div>{/if}{#if drawPageBorder && pageBorder}<div
              class={`pv-page-border${pageBorder.zOrder === 'back' ? ' pv-page-border-back' : ''}`}
              aria-hidden="true"
              style={previewStyle({
                top: pageBorder.sides.top?.insetPx ?? 0,
                right: pageBorder.sides.right?.insetPx ?? 0,
                bottom: pageBorder.sides.bottom?.insetPx ?? 0,
                left: pageBorder.sides.left?.insetPx ?? 0,
                borderTop: pageBorder.sides.top?.css,
                borderRight: pageBorder.sides.right?.css,
                borderBottom: pageBorder.sides.bottom?.css,
                borderLeft: pageBorder.sides.left?.css,
              })}
            >
              {#each ['top', 'right', 'bottom', 'left'] as const as name}
                {@const art = pageBorder.sides[name]?.art}{#if art}<div
                    class="page-border-art"
                    style={previewStyle(pageBorderArtStripStyle(name, art))}
                  ></div>{:else}{/if}
              {/each}
            </div>{/if}{#each [...(!slice.parityBlank && watermarkDirty && watermarkPicture ? [watermarkPicture] : []), ...(parts.headerImages ?? []).filter((img) => img.floating && !hfImageHangsOnPara(img) && !(watermarkDirty && (img.wordArt || img.watermark)))] as img}
            {@const pos = hfFloatPagePos(img, {
              pageW,
              pageH,
              marginLeft: mL,
              marginRight: mR,
              marginTop: mTop,
              marginBottom: mBottom,
              headerDist: pageBox.headerDist,
              sectMarginTop: twipsToPx(s.marginTop),
              sectMarginBottom: twipsToPx(s.marginBottom),
            })}<PreviewFloatImage {img} {pos}></PreviewFloatImage>
          {/each}{#each (parts.footerImages ?? []).filter((img) => img.floating && !hfImageHangsOnPara(img)) as img}
            {@const pos = hfFloatPagePos(img, {
              pageW,
              pageH,
              marginLeft: mL,
              marginRight: mR,
              marginTop: mTop,
              marginBottom: mBottom,
              headerDist: pageBox.headerDist,
              sectMarginTop: twipsToPx(s.marginTop),
              sectMarginBottom: twipsToPx(s.marginBottom),
              paraOriginY: pageH - pageBox.footerDist - footerReservedPx,
            })}<PreviewFloatImage {img} {pos}></PreviewFloatImage>
          {/each}{#if parts.header || parts.headerImages?.some((img) => !img.floating)}<PreviewHeaderFooter
              kind="header"
              value={parts.header ?? { text: '' }}
              images={parts.headerImages?.filter((img) => !img.floating || hfImageHangsOnPara(img))}
              pageNo={pageNoText}
              fieldText={(instr: string) => fields.hfField(instr, i)}
              pageTotal={slices.length}
              boxGeom={hfStripGeom(s)}
            ></PreviewHeaderFooter>{/if}{#if slice.repeatHeader && !slice.regions}<div
              class="pv-clip pv-repeated-rows"
              style={previewStyle({
                height: (lineEnd ? contentH : headerH) + seamLift,
                marginBottom: lineEnd ? -contentH : undefined,
                marginTop: -seamLift,
              })}
            >
              <div
                class="pv-offset"
                style={previewStyle({
                  marginTop: -(slice.repeatHeader.top - seamLift),
                  width: wrapWOf(slice.section),
                })}
              >
                <div class="doc-page pv-content" class:pv-repeat={!!lineEnd}>
                  {@html trustedHtml(
                    cloneKids
                      ? prunedCloneHtml(
                          cloneKids,
                          slice.repeatHeader.top,
                          slice.repeatHeader.top + slice.repeatHeader.height,
                        )
                      : html,
                  )}
                </div>
              </div>
            </div>{/if}{#if slice.regions}<div class="pv-regions">
              {#each slice.regions as region, ri}
                {@const rSec = secs[Math.min(region.section, secs.length - 1)]}
                {@const rg = rSec
                  ? sectionColGeom(rSec, contentH)
                  : { cols: 1, colWidthPx: canvasContentW, gapPx: 0 }}
                {@const extent =
                  ri + 1 < slice.regions!.length
                    ? slice.regions![ri + 1].top - region.top
                    : undefined}
                {@const multi = rg.cols > 1}
                {@const rtl = multi && rSec != null && sectionBidi(rSec)}
                {@const geo = rg as Partial<{ widths: number[]; gaps: number[] }> & typeof rg}
                {@const widthOf = (ci: number) =>
                  multi ? (geo.widths?.[ci] ?? rg.colWidthPx) : undefined}
                {@const gapAfter = (ci: number) =>
                  multi && ci < region.columns.length - 1 ? (geo.gaps?.[ci] ?? rg.gapPx) : 0}
                <div
                  class={multi ? 'pv-region' : 'pv-region pv-region-wide'}
                  style={previewStyle({
                    ...(extent !== undefined ? { height: extent } : {}),
                    // RTL section (w:bidi): columns fill right-to-left
                    ...(lineEnd
                      ? { flexDirection: 'column' as const }
                      : rtl
                        ? { flexDirection: 'row-reverse' as const }
                        : {}),
                  })}
                >
                  {#each region.columns as col, ci}
                    {@const lastWindow =
                      i === slices.length - 1 &&
                      ri === slice.regions!.length - 1 &&
                      ci === region.columns.length - 1 &&
                      vOffset <= 0.5}
                    <div
                      class="pv-col"
                      style={previewStyle({
                        width: lineEnd ? fill : widthOf(ci),
                        ...(lineEnd
                          ? { marginBottom: gapAfter(ci) }
                          : rtl
                            ? { marginLeft: gapAfter(ci) }
                            : { marginRight: gapAfter(ci) }),
                      })}
                    >
                      {#if col.repeatHeader}<div
                          class="pv-clip pv-repeated-rows"
                          style={previewStyle({
                            height: lineEnd ? rg.colWidthPx : col.repeatHeader.height,
                            marginBottom: lineEnd ? -rg.colWidthPx : undefined,
                          })}
                        >
                          <div
                            class="pv-offset"
                            style={previewStyle({
                              marginTop: -col.repeatHeader.top,
                              width: wrapWOf(region.section),
                            })}
                          >
                            <div class="doc-page pv-content" class:pv-repeat={!!lineEnd}>
                              {@html trustedHtml(
                                cloneKids
                                  ? prunedCloneHtml(
                                      cloneKids,
                                      col.repeatHeader.top,
                                      col.repeatHeader.top + col.repeatHeader.height,
                                    )
                                  : html,
                              )}
                            </div>
                          </div>
                        </div>{/if}
                      <div
                        class="pv-clip"
                        style={previewStyle({
                          height: lineEnd
                            ? rg.colWidthPx
                            : bodyWindowHeight(col, region.height, {
                                full: lastWindow,
                                hasNotes: notes.length > 0,
                                seamExtend: 0,
                              }),
                        })}
                      >
                        <div
                          class="pv-offset"
                          style={previewStyle({
                            marginTop: -col.start,
                            width: wrapWOf(region.section),
                          })}
                        >
                          <div class="doc-page pv-content">
                            {@html trustedHtml(
                              cloneKids
                                ? prunedCloneHtml(
                                    cloneKids,
                                    col.start,
                                    lastWindow ? col.start + region.height : col.end,
                                  )
                                : html,
                            )}
                          </div>
                        </div>
                      </div>
                      {@render tablePieces(
                        col.tables,
                        // it may reach over the column's edges
                        multi
                          ? {
                              top: 0,
                              left: -pageW,
                              right: -pageW,
                              paddingLeft: pageW,
                              paddingRight: pageW,
                            }
                          : { top: 0, left: 0, right: 0 },
                        wrapWOf(region.section),
                      )}
                    </div>
                  {/each}
                </div>
              {/each}
            </div>{:else}<div
              class="pv-clip"
              style={previewStyle({
                // last page opens to full capacity: slice bounds can drift a few
                // lines short of the clone's real height (page-crossing tables),
                // silently dropping the document tail from export/print;
                // past the real content bottom the window is empty anyway
                height:
                  openTop +
                  bodyLift +
                  (lineEnd
                    ? contentH
                    : bodyWindowHeight(slice, contentH, {
                        full: i === slices.length - 1 && vOffset <= 0.5,
                        hasNotes: notes.length > 0,
                        seamExtend: seam.extend,
                      })) +
                  openBottom,
                ...(openBottom ? { marginBottom: -openBottom } : {}),
                ...(vOffset > 0.5 || openTop > 0 || bodyLift
                  ? { marginTop: (vOffset > 0.5 ? vOffset : 0) - openTop - bodyLift }
                  : {}),
                ...(openTop > 0 ? { paddingTop: openTop } : {}),
              })}
            >
              <div
                class="pv-offset"
                style={previewStyle({
                  marginTop: -(slice.start - bodyLift),
                  width: wrapWOf(slice.section),
                })}
              >
                <div class="doc-page pv-content">
                  {@html trustedHtml(
                    cloneKids
                      ? prunedCloneHtml(
                          cloneKids,
                          slice.start,
                          // last page opens its clip to full capacity; the window must cover it
                          i === slices.length - 1 ? slice.start + contentH : slice.end,
                        )
                      : html,
                  )}
                </div>
              </div>
            </div>{/if}{@render tablePieces(
            slice.tables,
            { top: mTop + vOffset, left: mL, right: mR },
            wrapWOf(slice.section),
          )}{#each noteAreas as { items, ...place }}<div
              class="pv-footnotes"
              class:doc-vert-notes={!!flow}
              class:doc-notes-go-on={!!items[0].fromPx}
              style={previewStyle({ ...noteFlowStyle(flow), ...place })}
            >
              {#each items as n}{@render noteEntry(n, 'footnote', n.height, false)}
              {/each}
            </div>{/each}{#if endnotesTop !== null}
            {#each endnoteColumns(endnoteItems ?? [], endnotesTop, slice, secs) as { rows, top, left, width, band }}<div
                class={`pv-endnotes${rows[0].withSeparator ? ' with-separator' : ''}${rows[0].item.flow ? ' doc-vert-notes' : ''}`}
                style={previewStyle(
                  rows[0].item.flow
                    ? {
                        ...noteFlowStyle(rows[0].item.flow),
                        ...verticalNotesBox(
                          rows[0].item.flow,
                          { left: mL, top: mTop, fill },
                          top + noteArea.endnoteShift,
                          rows.reduce((sum, row) => sum + row.height, 0),
                          band,
                        ),
                      }
                    : {
                        left: mL + left,
                        width: width ?? pageW - mL - mR,
                        top: mTop + (slice.regions ? 0 : vOffset) + top + noteArea.endnoteShift,
                      },
                )}
              >
                {#each rows as { item: n, height, withSeparator }}{@render noteEntry(
                    n,
                    'endnote',
                    height,
                    withSeparator,
                  )}
                {/each}
              </div>{/each}
          {/if}{#if parts.footer || parts.footerImages?.some((img) => !img.floating)}<PreviewHeaderFooter
              kind="footer"
              value={parts.footer ?? { text: '' }}
              images={parts.footerImages?.filter((img) => !img.floating || hfImageHangsOnPara(img))}
              pageNo={pageNoText}
              fieldText={(instr: string) => fields.hfField(instr, i)}
              pageTotal={slices.length}
              boxGeom={hfStripGeom(s)}
            ></PreviewHeaderFooter>{/if}
          <div class="pv-pageno">{i + 1}</div>
        </div>
        {#if markupOn}
          {@const { contentRight, bubbleLeft, bubbleW, sliceEnd, placed } = (() => {
            const contentRight = pageW - mR
            const bubbleLeft = contentRight + BUBBLE_ENTRY
            const bubbleW = pageW + MARKUP_EXTRA_W - BUBBLE_RIGHT_PAD - bubbleLeft
            const sliceEnd =
              i === slices.length - 1 && vOffset <= 0.5
                ? Math.max(slice.end, slice.start + contentH - headerH)
                : slice.end
            const inPageTopOf = (sp: { top: number }): number | null => {
              if (!slice.regions) {
                if (sp.top < slice.start - 0.5 || sp.top >= sliceEnd - 0.5) return null
                return mTop + vOffset + headerH + (sp.top - slice.start)
              }
              const base = slice.regions[0]?.top ?? slice.start
              for (const region of slice.regions) {
                for (const col of region.columns) {
                  // the document's last column window opens to the region's full
                  // capacity (see the pv-clip tail allowance): match its anchors too
                  const colEnd =
                    i === slices.length - 1 &&
                    region === slice.regions.at(-1) &&
                    col === region.columns.at(-1) &&
                    vOffset <= 0.5
                      ? Math.max(
                          col.end,
                          col.start + region.height - (col.repeatHeader?.height ?? 0),
                        )
                      : col.end
                  if (sp.top >= col.start - 0.5 && sp.top < colEnd - 0.5)
                    return (
                      mTop +
                      (region.top - base) +
                      (col.repeatHeader?.height ?? 0) +
                      (sp.top - col.start)
                    )
                }
              }
              return null
            }
            type Item = Omit<BalloonItem, 'seq'> & {
              kind: 'comment' | 'del' | 'fmt'
              label: string
              text: string
              endY: number
              /** merge key: comments stay in document order even where anchors invert (next column) */
              orderTop: number
            }
            const items: Item[] = []
            let orderFloor = -Infinity
            for (const sp of commentSpots) {
              const anchorTop = inPageTopOf(sp)
              if (anchorTop === null) continue
              const root = commentById.get(sp.id)
              const replies = (comments ?? []).filter((r) => r.parentId === sp.id)
              const text = [root?.text ?? '', ...replies.map((r) => `${r.author}: ${r.text}`)]
                .filter(Boolean)
                .join('\n')
              // Word labels by initials + running number: "Commented [KICC1]"
              const label = `${t('appPvCommented')} [${root?.initials ?? ''}${sp.no}]: `
              orderFloor = Math.max(orderFloor, anchorTop)
              items.push({
                key: `c${sp.id}`,
                kind: 'comment',
                label,
                text,
                anchorTop,
                orderTop: orderFloor,
                endX: sp.endX,
                endY: sp.endY,
                // the label prefix wraps with the text, so it counts toward the height
                height: estimateBubbleHeight(label + text, bubbleW - 16),
                sticky: true,
              })
            }
            const revItems: Item[] = []
            for (const sp of revSpots) {
              const anchorTop = inPageTopOf(sp)
              if (anchorTop === null) continue
              const label = `${t(sp.kind === 'del' ? 'editorRevDeleted' : 'editorRevFormatted')}: `
              const text =
                sp.text.length > REV_TEXT_MAX ? `${sp.text.slice(0, REV_TEXT_MAX)}…` : sp.text
              revItems.push({
                key: sp.key,
                kind: sp.kind,
                label,
                text,
                anchorTop,
                orderTop: anchorTop,
                endX: sp.endX,
                endY: sp.endY,
                height: estimateBubbleHeight(label + text, bubbleW - 12, REV_METRICS),
                compactHeight: REV_LINE_H + REV_PAD_H,
                sticky: false,
              })
            }
            const placed = stackBalloons(
              mergeBalloonLists(items, revItems),
              mTop,
              mTop + contentH,
              (it) => (it.kind === 'comment' ? BUBBLE_STACK_GAP : REV_STACK_GAP),
            )
            return {
              contentRight,
              bubbleLeft,
              bubbleW,
              sliceEnd,
              placed,
            }
          })()}
          <div
            class="pv-markup"
            style={previewStyle({
              width: pageW + MARKUP_EXTRA_W,
              height: pageH,
              ...markupTransform,
            })}
          >
            <div
              class="pv-markup-band"
              style={previewStyle({
                left: contentRight + MARKUP_BAND_GUTTER,
                width: pageW + MARKUP_EXTRA_W - contentRight - MARKUP_BAND_GUTTER * 2,
              })}
            ></div>
            {#if placed.length > 0}<svg
                class="pv-comment-leaders"
                width={pageW + MARKUP_EXTRA_W}
                height={pageH}
                >{#each placed as p}
                  {@const endsHere =
                    !slice.regions && p.endY >= slice.start - 0.5 && p.endY < sliceEnd + 0.5}
                  {@const ex = endsHere ? mL + p.endX : contentRight}
                  {@const ey = endsHere
                    ? mTop + vOffset + headerH + (p.endY - slice.start)
                    : p.anchorTop + BUBBLE_LINE_H - 4}<path
                    class={p.kind === 'comment' ? undefined : 'pv-leader-rev'}
                    d={`M ${ex} ${ey} L ${contentRight + BUBBLE_ENTRY / 2} ${ey} L ${bubbleLeft} ${p.top + 10}`}
                  ></path>
                {/each}</svg
              >{/if}{#each placed as p}
              <div
                class={p.kind === 'comment'
                  ? 'pv-comment-bubble'
                  : `pv-comment-bubble pv-rev-bubble${p.compact ? ' pv-rev-bubble-compact' : ''}`}
                style={previewStyle({ left: bubbleLeft, top: p.top, width: bubbleW })}
              >
                <span class="pv-comment-label">{p.label}</span>{p.text}
              </div>
            {/each}
          </div>
        {/if}
      </div>
    {/each}
  </div>
</div>
