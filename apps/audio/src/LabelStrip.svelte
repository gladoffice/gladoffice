<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { tick } from 'svelte'
  import type { Label } from '@gladoffice/audio-core'
  import { isComposing } from '@gladoffice/ui/composing'
  import { keepFocus } from '@gladoffice/ui/keep-focus'
  import type { AudioController } from './controller.svelte'

  /**
   * The labels under the ruler (docs/spec/audio.md, More effects › Labels): a point is a
   * flag, a range a band. A click selects its place, a drag moves it, a double click or
   * Enter renames it, Delete removes it. Loaded once the document has a label.
   */
  let { controller, width }: { controller: AudioController; width: number } = $props()

  const c = $derived(controller)
  const labels = $derived(c.labels)
  /** the label being dragged and how far, in frames */
  let drag = $state<{ id: string; x: number; frames: number; moved: boolean } | null>(null)
  let typed: boolean
  let field = $state<HTMLInputElement>()

  const x = (frame: number) => (frame - c.scroll) / c.zoom
  const shift = (label: Label) => (drag?.id === label.id ? drag.frames : 0)
  // every label while the width is not known yet
  const visible = (label: Label) =>
    x(label.end + shift(label)) >= -40 && x(label.at) <= (width || Infinity)

  // the new or renamed label's field takes the keyboard, its text selected
  $effect(() => {
    if (c.editingLabel && field) {
      typed = false
      field.focus()
      field.select()
    }
  })

  function down(event: PointerEvent, label: Label) {
    if (event.button !== 0 || c.editingLabel === label.id) return
    ;(event.currentTarget as HTMLElement).setPointerCapture?.(event.pointerId)
    drag = { id: label.id, x: event.clientX, frames: 0, moved: false }
  }

  function move(event: PointerEvent, label: Label) {
    if (drag?.id !== label.id) return
    const dx = event.clientX - drag.x
    const room = Math.max(0, c.doc.length - (label.end - label.at))
    const at = Math.max(0, Math.min(room, label.at + Math.round(dx * c.zoom)))
    drag = { ...drag, frames: at - label.at, moved: drag.moved || Math.abs(dx) > 3 }
  }

  function up(label: Label) {
    if (drag?.id !== label.id) return
    const { moved, frames } = drag
    drag = null
    if (moved && frames) c.setLabel(label.id, { at: label.at + frames })
    else c.selectLabel(label.id)
  }

  function keydown(event: KeyboardEvent, label: Label) {
    if (event.key === 'Enter' || event.key === 'F2') {
      event.preventDefault()
      c.editingLabel = label.id
    } else if (event.key === 'Delete' || event.key === 'Backspace') {
      event.preventDefault()
      event.stopPropagation()
      // the strip goes with its last label
      if (labels.length === 1)
        (event.currentTarget as HTMLElement).closest<HTMLElement>('.au-editor')?.focus()
      c.removeLabel(label.id)
    }
  }

  async function done(label: Label, keep: boolean) {
    const text = field!.value
    c.editingLabel = null
    if (keep && typed) c.setLabel(label.id, { text })
    await tick()
    document.querySelector<HTMLElement>(`.au-label[data-label="${label.id}"]`)?.focus()
  }
</script>

<div class="au-labels-row">
  <div class="au-labels-name">{c.t('labels')}</div>
  <div
    class="au-labels"
    role="group"
    aria-label={c.t('labels')}
    {@attach (list) => keepFocus(list, list.closest<HTMLElement>('.au-editor') ?? undefined)}
  >
    {#each labels as label (label.id)}
      {#if visible(label) || c.editingLabel === label.id}
        {@const left = x(label.at + shift(label))}
        {@const span = (label.end - label.at) / c.zoom}
        {#if c.editingLabel === label.id}
          <input
            class="au-label-field"
            style:left="{Math.max(0, left)}px"
            value={label.text}
            aria-label={c.t('labelText')}
            bind:this={field}
            oninput={() => (typed = true)}
            onkeydown={(event) => {
              event.stopPropagation()
              if (isComposing(event)) return
              if (event.key === 'Enter') void done(label, true)
              else if (event.key === 'Escape') void done(label, false)
            }}
            onblur={() => c.editingLabel === label.id && void done(label, true)}
          />
        {:else}
          <button
            type="button"
            class="au-label"
            class:au-label-range={span > 0}
            data-label={label.id}
            style:left="{left}px"
            style:width={span > 0 ? `${Math.max(2, span)}px` : undefined}
            title={label.text}
            onpointerdown={(event) => down(event, label)}
            onpointermove={(event) => move(event, label)}
            onpointerup={() => up(label)}
            onpointercancel={() => (drag = null)}
            ondblclick={() => (c.editingLabel = label.id)}
            onkeydown={(event) => keydown(event, label)}><span>{label.text}</span></button
          >
        {/if}
      {/if}
    {/each}
  </div>
</div>

<style>
  .au-labels-row {
    display: flex;
    flex: none;
  }
  .au-labels-name {
    width: 200px;
    flex: none;
    border-right: 1px solid var(--border);
    border-bottom: 1px solid var(--border);
    display: flex;
    align-items: center;
    padding-inline: 8px;
    font-size: var(--text-xs);
    color: var(--text-secondary);
    background: var(--surface-subtle);
  }
  .au-labels {
    position: relative;
    flex: 1;
    min-width: 0;
    height: 28px;
    overflow: hidden;
    border-bottom: 1px solid var(--border);
  }
  .au-label {
    position: absolute;
    top: 2px;
    height: 24px;
    max-width: 240px;
    min-width: 2px;
    padding: 0 6px;
    border: none;
    border-inline-start: 2px solid var(--accent);
    background: none;
    color: var(--text);
    font: inherit;
    font-size: var(--text-xs);
    text-align: start;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    cursor: pointer;
    touch-action: none;
  }
  .au-label-range {
    max-width: none;
    border-inline-end: 2px solid var(--accent);
    background: var(--active-bg);
  }
  .au-label:hover {
    background: var(--bg-hover);
  }
  .au-label:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: -2px;
  }
  .au-label span {
    pointer-events: none;
  }
  .au-label-field {
    position: absolute;
    top: 2px;
    width: 160px;
    height: 24px;
    font-size: var(--text-xs);
  }
  /* a phone: no header column, as for the ruler */
  @media (max-width: 600px) {
    .au-labels-name {
      display: none;
    }
  }
  @media (pointer: coarse) {
    .au-labels {
      height: 44px;
    }
    .au-label,
    .au-label-field {
      height: 40px;
    }
  }
</style>
