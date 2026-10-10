<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Modified by GladOffice: replace React note areas with keyed Svelte lists and live permission guards. -->
<script lang="ts">
  import { tick } from 'svelte'
  import { noteMarkText } from '@gladoffice/docs-core/note-format'
  import { translate } from '@gladoffice/docs-core/i18n/locale'
  import type { PageNotesProps } from '../renderer/header-footer-ui'
  let {
    lang,
    kind,
    notes,
    skipIds,
    top = null,
    numberOf,
    onEdit,
    onDelete,
    canEdit = true,
  }: PageNotesProps = $props()
  let root = $state<HTMLDivElement>()
  const shown = $derived(notes.filter((note) => kind !== 'footnote' || !skipIds?.has(note.id)))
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
    style:top={kind === 'endnote' && top != null ? `${top}px` : undefined}
  >
    {#each shown as note (note.id)}
      <div class="page-note">
        {#if !note.noRefMark}<sup
            >{noteMarkText(
              kind,
              numberOf?.(note, notes.indexOf(note)) ?? notes.indexOf(note) + 1,
            )}</sup
          >{/if}
        <span class="page-note-text">{note.text}</span>
        <button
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
        >
      </div>
    {/each}
  </div>
{/if}
