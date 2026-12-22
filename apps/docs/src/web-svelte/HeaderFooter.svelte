<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Modified by GladOffice. -->
<script lang="ts" module>
  import type { HfEditorHandle } from '@gladoffice/docs-core/editor/hf-editor'
  // Edge strips in the same editor close their predecessor before announcing
  // the next handle, so an old onExit cannot clear the new ribbon target.
  const sessions = new WeakMap<Node, HfEditorHandle>()
</script>

<script lang="ts">
  import { onDestroy, untrack } from 'svelte'
  import { makeGapHfEl, hfUsesLegacyHash } from '@gladoffice/docs-core/editor/hf-dom'
  import { mountHfEditor } from '@gladoffice/docs-core/editor/hf-editor'
  import { hfParasOf, PAGE_TOKEN } from '@gladoffice/docs-core/editor/hf-text'
  import { translate } from '@gladoffice/docs-core/i18n/locale'
  import { spellcheckEnabled } from '../renderer/spellcheck-pref'
  import { previewStyle } from '../renderer/preview-style'
  import type { HeaderFooterProps } from '../renderer/header-footer-ui'
  import { isComposing } from '@gladoffice/ui/composing'
  let {
    lang,
    kind,
    value,
    images,
    readOnly = false,
    onCommit,
    linked,
    sectionLabel,
    editRequest,
    onEditingChange,
    pageNo = 1,
    pageTotal = 1,
    style,
    boxGeom,
    ownerKey,
    fieldText,
    original = false,
  }: HeaderFooterProps = $props()
  let editing = $state(false)
  let root: HTMLDivElement
  let session: HfEditorHandle | null = null
  let disposed = false
  let observedOwner = untrack(() => ownerKey)
  let observedKind = untrack(() => kind)
  let lastRequest: number | null | undefined
  const rendered = $derived(
    makeGapHfEl({ kind, value, images, pageNo, pageTotal, geom: boxGeom, fieldText, original }),
  )
  const hasBoxes = $derived(boxGeom != null && hfParasOf(value, images).some((para) => para.box))
  const tip = $derived(
    readOnly
      ? undefined
      : translate(lang, kind === 'header' ? 'appDblclickEditHeader' : 'appDblclickEditFooter') +
          (value.pageNumber
            ? hfUsesLegacyHash(value)
              ? translate(lang, 'appHfPageNumHint')
              : translate(lang, 'appHfPageNumHint').replace('#', PAGE_TOKEN)
            : ''),
  )
  const rootStyle = $derived(
    `${rendered.style.cssText};${previewStyle((style ?? {}) as Record<string, string | number | undefined>)}`,
  )
  $effect(() => {
    const owner = ownerKey,
      nextKind = kind,
      denied = readOnly,
      request = editRequest
    untrack(() => {
      if (denied || !Object.is(owner, observedOwner) || nextKind !== observedKind) {
        session?.discard()
        editing = false
      }
      observedOwner = owner
      observedKind = nextKind
      if (request !== lastRequest) {
        lastRequest = request
        if (request != null && !denied) editing = true
      }
    })
  })
  onDestroy(() => {
    disposed = true
    session?.discard()
  })
  function renderContent(host: HTMLDivElement, strip: HTMLElement) {
    const update = (next: HTMLElement) =>
      host.replaceChildren(...Array.from(next.childNodes, (node) => node.cloneNode(true)))
    update(strip)
    return { update, destroy: () => host.replaceChildren() }
  }
  function editSurface(host: HTMLDivElement) {
    const owner = ownerKey,
      startedKind = kind,
      notify = onEditingChange
    const scope = root.closest('.app') ?? root.getRootNode()
    sessions.get(scope)?.exit()
    let closed = false,
      lastCommit: string | undefined
    const handle = mountHfEditor(host, {
      value,
      pageNo: String(pageNo),
      pageTotal: String(pageTotal),
      spellcheck: spellcheckEnabled(),
      onCommit(next) {
        if (closed || disposed || readOnly || !Object.is(owner, ownerKey) || startedKind !== kind)
          return
        // The core save event commits before exit, which also reports changes.
        const signature = JSON.stringify(next)
        if (signature !== lastCommit) {
          lastCommit = signature
          onCommit(next)
        }
      },
      onExit() {
        if (closed) return
        closed = true
        if (sessions.get(scope) === handle) sessions.delete(scope)
        if (session === handle) {
          session = null
          editing = false
        }
        notify?.(false, null)
      },
    })
    session = handle
    sessions.set(scope, handle)
    notify?.(true, handle)
    return { destroy: () => handle.discard() }
  }
  function begin() {
    if (!readOnly && !editing && !disposed) editing = true
  }
  function captureKey(event: KeyboardEvent) {
    if (event.key === 'Escape' && isComposing(event)) event.stopPropagation()
  }
</script>

<!-- The ribbon provides the keyboard equivalent of double-clicking a strip. -->
<!-- svelte-ignore a11y_no_static_element_interactions -->
<div
  bind:this={root}
  class="page-hf page-hf-{kind}"
  class:page-hf-editing={editing}
  class:page-hf-has-boxes={hasBoxes}
  class:page-hf-has-behind-boxes={rendered.classList.contains('page-hf-has-behind-boxes')}
  style={rootStyle}
  data-tip={tip}
  ondblclick={begin}
  onkeydowncapture={captureKey}
>
  {#if editing}
    {#if images?.some((image) => !image.floating)}
      <div
        class="page-hf-images"
        contenteditable="false"
        style:justify-content={images.find((image) => !image.floating)?.align === 'right'
          ? 'flex-end'
          : images.find((image) => !image.floating)?.align === 'center'
            ? 'center'
            : undefined}
      >
        {#each images.filter((image) => !image.floating) as image}
          <img
            src={image.dataUrl}
            alt=""
            draggable="false"
            style:width={image.widthPx ? `${image.widthPx}px` : undefined}
            style:height={image.heightPx ? `${image.heightPx}px` : undefined}
          />
        {/each}
      </div>
    {/if}
    <div class="page-hf-edit-surface" use:editSurface></div>
    {#if sectionLabel || linked}
      <div class="page-hf-tags" contenteditable="false" spellcheck="false">
        {#if sectionLabel}<span class="page-hf-tag">{sectionLabel}</span>{/if}
        {#if linked}<span class="page-hf-tag">{translate(lang, 'appHfSameAsPrevious')}</span>{/if}
      </div>
    {/if}
  {:else}
    <div data-hf-content="" style="display: contents" use:renderContent={rendered}></div>
  {/if}
</div>
