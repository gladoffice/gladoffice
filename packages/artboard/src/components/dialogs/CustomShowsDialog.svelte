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
</script>

<Modal {open} onClose={close} title={t('Custom Shows')} width={editing ? 600 : 420}>
  {#if editing}
    {@const show = editing}
    <div class="define-show" data-define-show>
      <label class="name-field">
        {t('Slide show name')}
        <input bind:value={show.name} data-show-name class="show-name" />
      </label>
      <div class="columns">
        <div>
          <div class="list-title">{t('Slides in presentation')}</div>
          <div class="slide-list" data-show-source>
            {#each pages as p (p.id)}
              <label class="item">
                <input
                  type="checkbox"
                  checked={picked.includes(p.id)}
                  onchange={(e) =>
                    (picked = e.currentTarget.checked
                      ? [...picked, p.id]
                      : picked.filter((id) => id !== p.id))}
                />
                <span class="item-label">{titleOf(p.id)}</span>
              </label>
            {/each}
          </div>
        </div>
        <div class="move-buttons">
          <button
            type="button"
            class="action"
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
            class="action"
            disabled={inShow === null}
            onclick={() => {
              if (inShow === null) return
              show.pages = show.pages.filter((_, i) => i !== inShow)
              inShow = null
            }}>{t('Remove')}</button
          >
          <button type="button" class="action" disabled={!inShow} onclick={() => move(-1)}
            >{t('Move up')}</button
          >
          <button
            type="button"
            class="action"
            disabled={inShow === null || inShow >= show.pages.length - 1}
            onclick={() => move(1)}>{t('Move down')}</button
          >
        </div>
        <div>
          <div class="list-title">{t('Slides in custom show')}</div>
          <div class="slide-list" data-show-slides>
            {#each show.pages as id, i (`${id}:${i}`)}
              <button
                type="button"
                aria-pressed={inShow === i}
                class="item"
                class:current={inShow === i}
                onclick={() => (inShow = i)}><span class="item-label">{titleOf(id)}</span></button
              >
            {/each}
          </div>
        </div>
      </div>
      <div class="actions">
        <button type="button" class="action" onclick={() => (editing = null)}>{t('Cancel')}</button>
        <button type="button" data-show-ok class="show-ok" onclick={commit}>{t('OK')}</button>
      </div>
    </div>
  {:else}
    <div class="custom-shows" data-custom-shows>
      <div class="slide-list show-list" role="listbox" aria-label={t('Custom Shows')}>
        {#each shows as s (s.id)}
          <button
            type="button"
            role="option"
            aria-selected={chosen?.id === s.id}
            data-custom-show={s.name}
            class="item"
            class:current={chosen?.id === s.id}
            onclick={() => (current = s.id)}
            ondblclick={() => play(s)}>{s.name}</button
          >
        {:else}
          <p class="empty">{t('No custom shows yet.')}</p>
        {/each}
      </div>
      <div class="show-actions">
        <button type="button" class="action" data-show-new onclick={() => define()}
          >{t('New…')}</button
        >
        <button
          type="button"
          class="action"
          disabled={!chosen}
          onclick={() => chosen && define(chosen)}>{t('Edit…')}</button
        >
        <button
          type="button"
          class="action"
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
          class="action"
          disabled={!chosen}
          onclick={() => chosen && save(shows.filter((s) => s.id !== chosen.id))}
          >{t('Remove')}</button
        >
        <button
          type="button"
          class="action show-play"
          data-show-play
          disabled={!chosen?.pages.length}
          onclick={() => chosen && play(chosen)}>{t('Show')}</button
        >
      </div>
    </div>
  {/if}
</Modal>

<style>
  .define-show {
    display: flex;
    flex-direction: column;
    gap: 0.75rem;
  }

  .name-field {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    font-size: 0.875rem;
    line-height: calc(1.25 / 0.875);
    color: var(--color-ink-700);
  }

  .show-name {
    height: 2rem;
    flex: 1;
    border-radius: 0.5rem;
    border-style: solid;
    border-width: 1px;
    border-color: var(--color-ink-200);
    background-color: var(--color-surface);
    padding-inline: 0.5rem;
  }

  .columns {
    display: grid;
    grid-template-columns: 1fr auto 1fr;
    align-items: center;
    gap: 0.5rem;
  }

  .list-title {
    margin-bottom: 0.25rem;
    font-size: 0.75rem;
    line-height: calc(1 / 0.75);
    font-weight: 600;
    color: var(--color-ink-500);
  }

  .item-label {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .move-buttons {
    display: flex;
    flex-direction: column;
    gap: 0.375rem;
  }

  .actions {
    display: flex;
    justify-content: flex-end;
    gap: 0.5rem;
  }

  .show-ok {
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
    .show-ok:hover {
      background-color: var(--color-brand-700);
    }
  }

  .custom-shows {
    display: flex;
    gap: 0.75rem;
  }

  .show-list {
    flex: 1;
  }

  .empty {
    padding: 0.5rem;
    color: var(--color-ink-400);
  }

  .show-actions {
    display: flex;
    width: 6rem;
    flex-direction: column;
    gap: 0.375rem;
  }

  .show-play {
    margin-top: 0.5rem;
  }

  .slide-list {
    height: 12rem;
    overflow-y: auto;
    border-radius: 0.5rem;
    border-style: solid;
    border-width: 1px;
    border-color: var(--color-ink-200);
    padding: 0.25rem;
    font-size: 0.75rem;
    line-height: calc(1 / 0.75);
  }

  .item {
    display: flex;
    width: 100%;
    align-items: center;
    gap: 0.5rem;
    border-radius: 0.375rem;
    padding-inline: 0.5rem;
    padding-block: 0.25rem;
    text-align: left;
  }

  .current {
    background-color: var(--color-brand-50);
    color: var(--color-brand-700);
  }

  @media (hover: hover) {
    .item:not(.current):hover {
      background-color: var(--color-ink-50);
    }
  }

  .action {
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
    .action:hover {
      background-color: var(--color-ink-50);
    }
  }
</style>
