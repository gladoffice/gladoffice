<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { untrack } from 'svelte'
  import { Check, ChevronDown, ChevronRight, Palette, Star } from 'lucide'
  import { editor } from '../../store/editorStore.svelte'
  import { locale, t } from '../../i18n'
  import { resolveKind } from '../../export/html/kind'
  import { STYLE_ITEMS, type StyleItem } from '../../types'
  import type { StylePreviewService } from '../../stylepicker/previews'
  import { StyleLists } from '../../stylepicker/storage.svelte'
  import StyleLightbox from '../../stylepicker/StyleLightbox.svelte'
  import StylePictures from '../../stylepicker/StylePictures.svelte'
  import StylePreview from '../../stylepicker/StylePreview.svelte'
  import type { StyleBrowse, StyleChoice } from '../../stylepicker/types'
  import type StylePickerView from '../../stylepicker/StylePicker.svelte'
  import { getEditorConfig } from '../config'
  import { toast } from '../overlays.svelte'
  import Icon from '../ui/Icon.svelte'
  import { restoreDesign } from './templates'

  /**
   * The Style panel (docs/spec/editors.md, Style panel and picker): the document's visual
   * style and its eleven items. Change style opens the picker (As designed there goes
   * back to the source template); Fine-tune lists an item's options, previewed on the
   * current page; Add to favorites keeps the style with its tuned items.
   */
  const ITEM_LABELS: Record<StyleItem, string> = {
    colour: 'Color',
    fonts: 'Font pairing',
    lines: 'Lines and borders',
    shapes: 'Shapes and frames',
    layout: 'Layout',
    motion: 'Motion',
    texture: 'Texture',
    ornaments: 'Ornaments',
    icons: 'Icon style',
    charts: 'Chart style',
    photos: 'Photo treatment',
  }

  const service = $derived(editor.stylePicker)
  const record = $derived(editor.doc.style)
  const lists = new StyleLists()
  const library = getEditorConfig().templates

  let browse = $state.raw<StyleBrowse | null>(null)
  $effect(() => {
    const picker = service
    const lang = locale.current
    if (!picker) return
    let alive = true
    picker.browse(lang).then(
      (data) => alive && (browse = data),
      () => undefined,
    )
    return () => {
      alive = false
    }
  })
  const card = $derived(
    record && browse ? browse.listStyles().find((c) => c.id === record.id) : undefined,
  )

  // the style's own options: an item that differs is tuned
  let defaults = $state.raw<{ id: string; items: Record<StyleItem, string> } | null>(null)
  $effect(() => {
    const id = record?.id
    const styles = editor.styleService
    if (!id || !styles || defaults?.id === id) return
    let alive = true
    styles.resolve(id).then(
      (resolved) => alive && (defaults = { id, items: resolved.items }),
      () => undefined,
    )
    return () => {
      alive = false
    }
  })
  const tuned = $derived(
    record && defaults?.id === record.id
      ? STYLE_ITEMS.filter((item) => record.items[item] !== defaults!.items[item])
      : [],
  )
  const tunedItems = $derived(
    record ? Object.fromEntries(tuned.map((item) => [item, record.items[item]])) : {},
  )

  let open = $state<StyleItem | null>(null)
  let busy = $state(false)

  const optionName = (item: StyleItem, id: string) =>
    browse?.optionName(item, id) ?? id.replace(/[-_:]+/g, ' ')

  // previews of the options on the current page, from the host's worker
  let previews: StylePreviewService | undefined
  const previewService = () => (previews ??= editor.stylePicker?.previews?.())
  $effect(() => () => previews?.dispose())

  async function run(apply: () => Promise<boolean>) {
    if (busy) return
    busy = true
    try {
      await apply()
    } catch {
      toast(t('The style could not be applied.'))
    } finally {
      busy = false
    }
  }

  function tune(item: StyleItem, option: string) {
    if (!record || record.items[item] === option) return
    void run(() => editor.applyStyle(record.id, { ...record.items, [item]: option }))
  }

  // ── the picker, loaded when it is first opened
  let Picker = $state.raw<typeof StylePickerView | null>(null)
  let pickerOpen = $state(false)
  async function openPicker() {
    try {
      Picker ??= (await import('../../stylepicker/StylePicker.svelte')).default
      pickerOpen = true
    } catch {
      toast(t('The styles could not be loaded.'))
    }
  }
  function choose(choice: StyleChoice | undefined) {
    pickerOpen = false
    if (choice) void run(() => editor.applyStyle(choice.id, choice.items))
    else if (record) void asDesigned()
  }

  /** As designed: the source template again, keeping the content (templates.ts) */
  async function asDesigned() {
    if (busy) return
    busy = true
    try {
      await restoreDesign(library)
    } catch {
      toast(t('Could not load template'))
    } finally {
      busy = false
    }
  }
  /** why As designed is not offered: the document does not know its template */
  const designedUnavailable = $derived(
    editor.doc.template && library
      ? undefined
      : t(
          'This document was not made from a template, so there is no original design to go back to.',
        ),
  )

  /** the current style with its tuned items, among the favourites */
  const favourite = $derived(!!record && lists.isFavourite(record.id, tunedItems))
  const toggleFavourite = () => {
    if (record)
      lists.toggleFavourite(
        record.id,
        untrack(() => tunedItems),
      )
  }

  /** the lightbox over the current style's pictures */
  let zoomAt = $state<number | null>(null)
</script>

<div class="flex flex-col gap-3 px-3 pb-4" data-style-panel>
  {#if record}
    <section class="group rounded-xl border border-ink-100 p-2" data-current-style={record.id}>
      {#if card && service}
        <StylePictures
          pictures={card.pictures}
          url={(name) => service.pictureUrl(name, { thumb: true })}
          onZoom={(index) => (zoomAt = index)}
        />
      {/if}
      <p class="mt-2 truncate px-0.5 text-sm font-bold text-ink-900">
        {card?.name ?? record.id}
      </p>
    </section>
  {:else}
    <section class="rounded-xl border border-dashed border-ink-200 p-3" data-current-style="">
      <p class="text-sm font-bold text-ink-900">{t('As designed')}</p>
      <p class="mt-1 text-xs text-ink-500">
        {t(
          'This document keeps its own colors and fonts. Choose a style to restyle it all at once.',
        )}
      </p>
    </section>
  {/if}

  <div class="flex flex-wrap gap-2">
    <button
      type="button"
      class="flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-brand-600 px-3 py-2 text-xs font-semibold text-on-brand hover:bg-brand-700 disabled:opacity-50"
      onclick={openPicker}
      disabled={busy || !!editor.masterView}
      data-change-style
    >
      <Icon icon={Palette} size={14} />
      {record ? t('Change style') : t('Choose a style')}
    </button>
    {#if record}
      <button
        type="button"
        class="flex items-center justify-center gap-1.5 rounded-lg border border-ink-200 px-3 py-2 text-xs font-semibold text-ink-700 hover:bg-ink-50 disabled:opacity-50"
        onclick={toggleFavourite}
        disabled={defaults?.id !== record.id}
        aria-pressed={favourite}
        data-favourite-style
      >
        <Icon
          icon={Star}
          size={14}
          class={favourite ? 'fill-current text-brand-600' : 'text-ink-500'}
        />
        {favourite ? t('Remove from favorites') : t('Add to favorites')}
      </button>
    {/if}
  </div>
  {#if editor.pictureLibrary}
    <!-- the template's pictures follow the style unless turned off (editors.md, Pictures for a style) -->
    <label class="-mt-1 flex cursor-pointer items-center gap-2 text-xs text-ink-700">
      <input
        type="checkbox"
        class="accent-brand-600"
        checked={editor.stylePicturesOn}
        onchange={(event) => editor.setStylePicturesOn(event.currentTarget.checked)}
        data-style-pictures-toggle
      />
      {t('Also change pictures')}
    </label>
  {/if}

  {#if record}
    <section>
      <p class="mb-1 text-[11px] font-bold uppercase tracking-wider text-ink-400">
        {t('Fine-tune')}
      </p>
      <ul class="flex flex-col" data-style-items>
        {#each STYLE_ITEMS as item (item)}
          {@const expanded = open === item}
          <li class="border-b border-ink-100 last:border-b-0" data-style-item={item}>
            <button
              type="button"
              class="flex w-full items-center gap-2 py-2 text-left"
              aria-expanded={expanded}
              onclick={() => (open = expanded ? null : item)}
            >
              <Icon
                icon={expanded ? ChevronDown : ChevronRight}
                size={13}
                class="shrink-0 text-ink-400"
              />
              <span class="min-w-0 flex-1">
                <span class="block text-xs font-semibold text-ink-800">{t(ITEM_LABELS[item])}</span>
                <span class="block truncate text-[11px] text-ink-500" data-option
                  >{optionName(item, record.items[item])}</span
                >
              </span>
              {#if tuned.includes(item)}
                <span
                  class="h-2 w-2 shrink-0 rounded-full bg-brand-500"
                  title={t('Tuned')}
                  data-tuned
                ></span>
              {/if}
            </button>
            {#if expanded && browse}
              {@const options = browse.optionsFor(item, { id: record.id, items: tunedItems })}
              {@const live = editor.stylePicker?.previews ? previewService() : undefined}
              <div class="grid grid-cols-2 gap-2 pb-3" data-style-options>
                {#each options as option (option)}
                  {@const chosen = record.items[item] === option}
                  <button
                    type="button"
                    class="flex flex-col gap-1 rounded-lg border p-1 text-left hover:border-brand-300 disabled:opacity-60 {chosen
                      ? 'border-brand-500 ring-1 ring-brand-500'
                      : 'border-ink-100'}"
                    aria-pressed={chosen}
                    disabled={busy || !!editor.masterView}
                    onclick={() => tune(item, option)}
                    data-style-option={option}
                  >
                    {#if live && !editor.masterView}
                      <div class="overflow-hidden rounded border border-ink-100">
                        <StylePreview
                          doc={editor.doc}
                          page={editor.pageIndex}
                          style={{ id: record.id, items: { ...record.items, [item]: option } }}
                          previews={live}
                          width={124}
                        />
                      </div>
                    {/if}
                    <span class="flex items-center gap-1 px-0.5">
                      <span class="min-w-0 flex-1 truncate text-[11px] font-medium text-ink-700"
                        >{optionName(item, option)}</span
                      >
                      {#if chosen}<Icon
                          icon={Check}
                          size={12}
                          class="shrink-0 text-brand-600"
                        />{/if}
                    </span>
                  </button>
                {/each}
              </div>
            {/if}
          </li>
        {/each}
      </ul>
    </section>
  {/if}
</div>

{#if pickerOpen && Picker && service}
  <Picker
    {service}
    locale={locale.current}
    docKind={resolveKind(editor.doc)}
    current={record ? { id: record.id, items: tunedItems } : undefined}
    preview={{ doc: editor.doc, page: editor.pageIndex }}
    {lists}
    {designedUnavailable}
    onPick={choose}
    onClose={() => (pickerOpen = false)}
  />
{/if}

{#if zoomAt !== null && card && service}
  <StyleLightbox
    name={card.name}
    pictures={card.pictures}
    start={zoomAt}
    url={(name) => service.pictureUrl(name)}
    onClose={() => (zoomAt = null)}
  />
{/if}
