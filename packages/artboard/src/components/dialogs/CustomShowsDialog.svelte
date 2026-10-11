<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { editor } from '../../store/editorStore.svelte'
  import { t } from '../../i18n'
  import type { CustomShow } from '../../types'
  import { uid } from '../../utils/id'
  import Modal from '../ui/Modal.svelte'
  import { ui } from '../uiState.svelte'

  /**
   * Slide Show › Custom Slide Show (docs/spec/editors.md, Custom slide shows): PowerPoint's
   * Custom Shows list (New, Edit, Copy, Remove, Show) and its Define Custom Show view.
   */
  const open = $derived(ui.dialog === 'custom-shows')
  const close = () => {
    editing = null
    ui.dialog = null
  }

  const shows = $derived(editor.doc.customShows ?? [])
  let current = $state<string | null>(null)
  const chosen = $derived(shows.find((s) => s.id === current) ?? shows[0])

  /** the show being defined: its name, its slides, what is picked on either side */
  let editing = $state<CustomShow | null>(null)
  let picked = $state<string[]>([])
  let inShow = $state<number | null>(null)

  const pages = $derived(editor.doc.pages)
  const titleOf = (id: string) => {
    const i = pages.findIndex((p) => p.id === id)
    const text = pages[i]?.elements.find((e) => e.type === 'text')
    const name = text?.type === 'text' ? text.text.split('\n')[0]!.trim() : ''
    return `${i + 1}. ${name || t('Slide {n}', { n: i + 1 })}`
  }

  const save = (next: CustomShow[]) =>
    editor.mapDocument((d) => {
      if (next.length) d.customShows = JSON.parse(JSON.stringify(next)) as CustomShow[]
      else delete d.customShows
    })

  function define(show?: CustomShow) {
    editing = show
      ? { ...show, pages: [...show.pages] }
      : { id: uid(), name: t('Custom Show {n}', { n: shows.length + 1 }), pages: [] }
    picked = []
    inShow = null
  }
  function commit() {
    if (!editing) return
    const show = { ...editing, name: editing.name.trim() || t('Custom Show') }
    const at = shows.findIndex((s) => s.id === show.id)
    save(at >= 0 ? shows.map((s, i) => (i === at ? show : s)) : [...shows, show])
    current = show.id
    editing = null
  }
  function move(dir: -1 | 1) {
    if (!editing || inShow === null) return
    const j = inShow + dir
    if (j < 0 || j >= editing.pages.length) return
    const list = [...editing.pages]
    ;[list[inShow], list[j]] = [list[j]!, list[inShow]!]
    editing.pages = list
    inShow = j
  }
  function play(show: CustomShow) {
    close()
    ui.customShow = show.id
    ui.presenting = true
  }

  const BTN =
    'rounded-lg border border-ink-200 px-3 py-1.5 text-xs font-semibold text-ink-700 hover:bg-ink-50 disabled:opacity-40'
  const LIST = 'h-48 overflow-y-auto rounded-lg border border-ink-200 p-1 text-xs'
  const ROW = 'flex w-full items-center gap-2 rounded-md px-2 py-1 text-left'
</script>

<Modal {open} onClose={close} title={t('Custom Shows')} width={editing ? 600 : 420}>
  {#if editing}
    {@const show = editing}
    <div class="flex flex-col gap-3" data-define-show>
      <label class="flex items-center gap-2 text-sm text-ink-700">
        {t('Slide show name')}
        <input
          bind:value={show.name}
          data-show-name
          class="h-8 flex-1 rounded-lg border border-ink-200 bg-surface px-2"
        />
      </label>
      <div class="grid grid-cols-[1fr_auto_1fr] items-center gap-2">
        <div>
          <div class="mb-1 text-xs font-semibold text-ink-500">{t('Slides in presentation')}</div>
          <div class={LIST} data-show-source>
            {#each pages as p (p.id)}
              <label class="{ROW} hover:bg-ink-50">
                <input
                  type="checkbox"
                  checked={picked.includes(p.id)}
                  onchange={(e) =>
                    (picked = e.currentTarget.checked
                      ? [...picked, p.id]
                      : picked.filter((id) => id !== p.id))}
                />
                <span class="truncate">{titleOf(p.id)}</span>
              </label>
            {/each}
          </div>
        </div>
        <div class="flex flex-col gap-1.5">
          <button
            type="button"
            class={BTN}
            data-show-add
            disabled={!picked.length}
            onclick={() => {
              // in the deck's order, after what the show has
              show.pages = [
                ...show.pages,
                ...pages.map((p) => p.id).filter((id) => picked.includes(id)),
              ]
              picked = []
            }}>{t('Add')}</button
          >
          <button
            type="button"
            class={BTN}
            disabled={inShow === null}
            onclick={() => {
              if (inShow === null) return
              show.pages = show.pages.filter((_, i) => i !== inShow)
              inShow = null
            }}>{t('Remove')}</button
          >
          <button type="button" class={BTN} disabled={!inShow} onclick={() => move(-1)}
            >{t('Move up')}</button
          >
          <button
            type="button"
            class={BTN}
            disabled={inShow === null || inShow >= show.pages.length - 1}
            onclick={() => move(1)}>{t('Move down')}</button
          >
        </div>
        <div>
          <div class="mb-1 text-xs font-semibold text-ink-500">{t('Slides in custom show')}</div>
          <div class={LIST} data-show-slides>
            {#each show.pages as id, i (`${id}:${i}`)}
              <button
                type="button"
                aria-pressed={inShow === i}
                class="{ROW} {inShow === i ? 'bg-brand-50 text-brand-700' : 'hover:bg-ink-50'}"
                onclick={() => (inShow = i)}><span class="truncate">{titleOf(id)}</span></button
              >
            {/each}
          </div>
        </div>
      </div>
      <div class="flex justify-end gap-2">
        <button type="button" class={BTN} onclick={() => (editing = null)}>{t('Cancel')}</button>
        <button
          type="button"
          data-show-ok
          class="rounded-lg bg-brand-600 px-4 py-1.5 text-xs font-semibold text-on-brand hover:bg-brand-700"
          onclick={commit}>{t('OK')}</button
        >
      </div>
    </div>
  {:else}
    <div class="flex gap-3" data-custom-shows>
      <div class="{LIST} flex-1" role="listbox" aria-label={t('Custom Shows')}>
        {#each shows as s (s.id)}
          <button
            type="button"
            role="option"
            aria-selected={chosen?.id === s.id}
            data-custom-show={s.name}
            class="{ROW} {chosen?.id === s.id ? 'bg-brand-50 text-brand-700' : 'hover:bg-ink-50'}"
            onclick={() => (current = s.id)}
            ondblclick={() => play(s)}>{s.name}</button
          >
        {:else}
          <p class="p-2 text-ink-400">{t('No custom shows yet.')}</p>
        {/each}
      </div>
      <div class="flex w-24 flex-col gap-1.5">
        <button type="button" class={BTN} data-show-new onclick={() => define()}>{t('New…')}</button
        >
        <button
          type="button"
          class={BTN}
          disabled={!chosen}
          onclick={() => chosen && define(chosen)}>{t('Edit…')}</button
        >
        <button
          type="button"
          class={BTN}
          disabled={!chosen}
          onclick={() =>
            chosen &&
            save([
              ...shows,
              {
                ...chosen,
                id: uid(),
                name: t('Copy of {name}', { name: chosen.name }),
                pages: [...chosen.pages],
              },
            ])}>{t('Copy')}</button
        >
        <button
          type="button"
          class={BTN}
          disabled={!chosen}
          onclick={() => chosen && save(shows.filter((s) => s.id !== chosen.id))}
          >{t('Remove')}</button
        >
        <button
          type="button"
          class="{BTN} mt-2"
          data-show-play
          disabled={!chosen?.pages.length}
          onclick={() => chosen && play(chosen)}>{t('Show')}</button
        >
      </div>
    </div>
  {/if}
</Modal>
