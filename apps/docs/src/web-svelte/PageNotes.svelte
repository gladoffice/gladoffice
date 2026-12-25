<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Modified by GladOffice. -->
<script lang="ts">
  import { tick } from 'svelte'
  import { noteMarkText } from '@gladoffice/docs-core/note-format'
  import { shownNoteText } from '@gladoffice/docs-core/editor/left-out'
  import { translate } from '@gladoffice/docs-core/i18n/locale'
  import type { PageNotesProps } from '../renderer/header-footer-ui'
  import { appendPageNote, noteFlowStyle } from '../renderer/note-dom'
  let {
    lang,
    kind,
    notes,
    skipIds,
    top = null,
    area = null,
    numberOf,
    onEdit,
    onDelete,
    canEdit = true,
  }: PageNotesProps = $props()
  let root = $state<HTMLDivElement>()
  // the last page's footnotes at its bottom margin line, each entry in its resolved style
  const anchored = $derived(kind === 'footnote' && area ? area : null)
  const itemOf = $derived(new Map(anchored?.items.map((item) => [item.id, item]) ?? []))
  // a note that began on an earlier page may end here
  const shown = $derived(
    notes.filter(
      (note) => kind !== 'footnote' || !skipIds?.has(note.id) || itemOf.get(note.id)?.fromPx,
    ),
  )
  const flow = $derived(anchored?.items[0]?.flow)
  const upright = $derived(noteFlowStyle(flow))
  const editTip = $derived(
    translate(lang, kind === 'footnote' ? 'appEditFootnote' : 'appEditEndnote'),
  )
  const deleteTip = $derived(
    translate(lang, kind === 'footnote' ? 'appDeleteFootnote' : 'appDeleteEndnote'),
  )
  $effect.pre(() => {
    // Moving a keyed row can blur its control in browsers without moveBefore.
    void shown
    const active = root?.ownerDocument.activeElement
    if (active instanceof HTMLButtonElement && root?.contains(active)) {
      void tick().then(() => {
        if (
          active.isConnected &&
          !active.disabled &&
          active.ownerDocument.activeElement === active.ownerDocument.body
        )
          active.focus({ preventScroll: true })
      })
    }
  })
  function act(id: string, remove: boolean) {
    if (canEdit && shown.some((note) => note.id === id)) (remove ? onDelete : onEdit)(id)
  }
</script>

{#if shown.length}
  <div
    bind:this={root}
    class="page-notes"
    class:page-endnotes={kind === 'endnote'}
    class:page-endnotes-anchored={kind === 'endnote' && top != null}
    class:page-footnotes-anchored={!!anchored}
    class:doc-vert-notes={!!flow}
    class:doc-notes-go-on={!!anchored?.items[0]?.fromPx}
    style:top={kind === 'endnote' && top != null
      ? `${top}px`
      : anchored
        ? `${anchored.top}px`
        : undefined}
    style:left={anchored ? `${anchored.left}px` : undefined}
    style:width={anchored ? `${anchored.width}px` : undefined}
    style:height={anchored?.height ? `${anchored.height}px` : undefined}
    style:writing-mode={upright.writingMode}
    style:text-orientation={upright.textOrientation}
  >
    {#each shown as note (note.id)}
      {@const item = itemOf.get(note.id)}
      <div
        class="page-note"
        style:min-height={item && !flow ? `${item.height}px` : undefined}
        style:min-block-size={item && flow ? `${item.height}px` : undefined}
        style:font-size={item?.fontSizePt ? `${item.fontSizePt}pt` : undefined}
        style:line-height={item?.lineHeightPx ? `${item.lineHeightPx}px` : undefined}
        style:font-family={item?.fontFamily}
      >
        {#if item}<span
            class="page-note-text"
            {@attach (el) => {
              appendPageNote(el, item, 'footnote')
              return () => el.replaceChildren()
            }}
          ></span>{:else}{#if !note.noRefMark}<sup
              >{noteMarkText(
                kind,
                numberOf?.(note, notes.indexOf(note)) ?? notes.indexOf(note) + 1,
              )}</sup
            >{/if}
          <span class="page-note-text">{shownNoteText(note)}</span>{/if}
        <span class="page-note-tools"
          ><button
            class="page-note-btn"
            data-tip={editTip}
            aria-label={editTip}
            disabled={!canEdit}
            onclick={() => act(note.id, false)}>✎</button
          >
          <button
            class="page-note-btn"
            data-tip={deleteTip}
            aria-label={deleteTip}
            disabled={!canEdit}
            onclick={() => act(note.id, true)}>×</button
          ></span
        >
      </div>
    {/each}
  </div>
{/if}
