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
  <div class="flex flex-col gap-3" data-zoom-dialog>
    <div class="grid max-h-80 grid-cols-1 gap-2 sm:grid-cols-3 overflow-y-auto p-1">
      {#each items as item (item.id)}
        <button
          type="button"
          aria-pressed={picked.includes(item.id)}
          data-zoom-pick={item.id}
          onclick={() => toggle(item.id)}
          class="flex flex-col items-center gap-1 rounded-lg border p-1.5 text-xs {picked.includes(
            item.id,
          )
            ? 'border-brand-400 bg-brand-50 text-brand-700'
            : 'border-ink-200 text-ink-700 hover:bg-ink-50'}"
        >
          <PageThumbnail
            page={item.page}
            width={doc.width}
            height={pageHeight(doc, item.page)}
            targetWidth={148}
          />
          <span class="w-full truncate">{item.label}</span>
        </button>
      {/each}
    </div>
    <div class="flex justify-end gap-2">
      <button
        type="button"
        class="rounded-lg border border-ink-200 px-3 py-1.5 text-xs font-semibold text-ink-700 hover:bg-ink-50"
        onclick={close}>{t('Cancel')}</button
      >
      <button
        type="button"
        data-zoom-insert
        disabled={!picked.length || busy}
        class="rounded-lg bg-brand-600 px-4 py-1.5 text-xs font-semibold text-on-brand hover:bg-brand-700 disabled:opacity-40"
        onclick={() => void insert()}>{t('Insert')}</button
      >
    </div>
  </div>
</Modal>
