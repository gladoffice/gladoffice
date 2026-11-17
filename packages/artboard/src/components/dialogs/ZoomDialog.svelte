<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { editor } from '../../store/editorStore.svelte'
  import { shownName, t } from '../../i18n'
  import { sectionRanges } from '../../sections/sections'
  import { pageHeight } from '../../utils/pages'
  import PageThumbnail from '../canvas/PageThumbnail.svelte'
  import Modal from '../ui/Modal.svelte'
  import { ui } from '../uiState.svelte'
  import { insertSectionZooms, insertSlideZooms } from './zoom'

  /** Insert › Zoom › Slide Zoom or Section Zoom: pick the slides or sections to zoom to. */
  const open = $derived(ui.dialog === 'zoom-slide' || ui.dialog === 'zoom-section')
  const sections = $derived(ui.dialog === 'zoom-section')
  let picked = $state<string[]>([])
  let busy = $state(false)
  const close = () => {
    picked = []
    ui.dialog = null
  }
  const doc = $derived(editor.doc)
  const items = $derived(
    sections
      ? sectionRanges(doc)
          .filter((r) => r.pages.length)
          .map((r) => ({
            id: r.section.id,
            label: shownName(r.section.name),
            page: doc.pages[r.pages[0]!]!,
          }))
      : doc.pages.map((p, i) => ({ id: p.id, label: t('Slide {n}', { n: i + 1 }), page: p })),
  )
  const toggle = (id: string) =>
    (picked = picked.includes(id) ? picked.filter((x) => x !== id) : [...picked, id])

  async function insert() {
    busy = true
    try {
      // in the deck's order
      const ids = items.map((i) => i.id).filter((id) => picked.includes(id))
      if (sections) await insertSectionZooms(ids)
      else await insertSlideZooms(ids)
    } finally {
      busy = false
      close()
    }
  }
</script>

<Modal
  {open}
  onClose={close}
  title={sections ? t('Insert Section Zoom') : t('Insert Slide Zoom')}
  width={560}
>
  <div class="zoom-dialog" data-zoom-dialog>
    <div class="zoom-grid">
      {#each items as item (item.id)}
        <button
          type="button"
          aria-pressed={picked.includes(item.id)}
          data-zoom-pick={item.id}
          data-command="dialog.zoom.pick"
          onclick={() => toggle(item.id)}
          class="zoom-pick"
          class:on={picked.includes(item.id)}
        >
          <PageThumbnail
            page={item.page}
            width={doc.width}
            height={pageHeight(doc, item.page)}
            targetWidth={148}
          />
          <span class="zoom-label">{item.label}</span>
        </button>
      {/each}
    </div>
    <div class="actions">
      <button type="button" class="cancel" onclick={close} data-command="dialog.zoom.Cancel"
        >{t('Cancel')}</button
      >
      <button
        type="button"
        data-zoom-insert
        data-command="dialog.zoom.Insert"
        disabled={!picked.length || busy}
        class="zoom-insert"
        onclick={() => void insert()}>{t('Insert')}</button
      >
    </div>
  </div>
</Modal>

<style>
  .zoom-dialog {
    display: flex;
    flex-direction: column;
    gap: 0.75rem;
  }

  .zoom-grid {
    display: grid;
    max-height: 20rem;
    grid-template-columns: repeat(1, minmax(0, 1fr));
    gap: 0.5rem;
    overflow-y: auto;
    padding: 0.25rem;
  }

  @media (width >= 40rem) {
    .zoom-grid {
      grid-template-columns: repeat(3, minmax(0, 1fr));
    }
  }

  .zoom-pick {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 0.25rem;
    border-radius: 0.5rem;
    border-style: solid;
    border-width: 1px;
    padding: 0.375rem;
    font-size: 0.75rem;
    line-height: calc(1 / 0.75);
    border-color: var(--color-ink-200);
    color: var(--color-ink-700);
  }

  .on {
    border-color: var(--color-brand-400);
    background-color: var(--color-brand-50);
    color: var(--color-brand-700);
  }

  @media (hover: hover) {
    .zoom-pick:not(.on):hover {
      background-color: var(--color-ink-50);
    }
  }

  .zoom-label {
    width: 100%;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .actions {
    display: flex;
    justify-content: flex-end;
    gap: 0.5rem;
  }

  .cancel {
    border-radius: 0.5rem;
    border-style: solid;
    border-width: 1px;
    border-color: var(--color-ink-200);
    padding-inline: 0.75rem;
    padding-block: 0.375rem;
    font-size: 0.75rem;
    line-height: calc(1 / 0.75);
    font-weight: 600;
    color: var(--color-ink-700);
  }

  @media (hover: hover) {
    .cancel:hover {
      background-color: var(--color-ink-50);
    }
  }

  .zoom-insert {
    border-radius: 0.5rem;
    background-color: var(--color-brand-600);
    padding-inline: 1rem;
    padding-block: 0.375rem;
    font-size: 0.75rem;
    line-height: calc(1 / 0.75);
    font-weight: 600;
    color: var(--color-on-brand);
  }

  @media (hover: hover) {
    .zoom-insert:hover {
      background-color: var(--color-brand-700);
    }
  }
</style>
