<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- The current cue's fields under the table (docs/spec/subtitles.md, 9). -->
<script lang="ts">
  import { tidy, type Cue } from '@gladoffice/subtitles-core/document'
  import { isComposing } from '@gladoffice/ui/composing'
  import UnitField from '@gladoffice/ui/svelte/UnitField.svelte'
  import type { SubtitleController } from './controller.svelte'
  import TimeField from './TimeField.svelte'

  let {
    controller: c,
    cue,
    onLeave,
  }: {
    controller: SubtitleController
    cue: Cue
    /** Escape in the text: back to the table */
    onLeave: () => void
  } = $props()

  let field: HTMLTextAreaElement
  /**
   * The text as typed. The document's copy has no blank line where the format allows none, so
   * the line being started would vanish under the caret if the field showed that one.
   */
  let typed = $state<{ id: number; text: string }>()
  const shown = $derived(
    typed && typed.id === cue.id && tidy(c.doc.format, typed.text) === cue.text
      ? typed.text
      : cue.text,
  )

  export function edit() {
    field.focus()
    field.select()
  }

  /** a selection's event comes later, when the field may be gone */
  const caret = () => {
    if (field) c.caret = field.selectionStart
  }

  function keydown(event: KeyboardEvent) {
    if (isComposing(event)) return
    if (event.key === 'Escape') onLeave()
    else if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
      c.move(1)
      // the field shows the next cue's text once the page is updated
      setTimeout(() => field?.select())
    } else return
    event.preventDefault()
    event.stopPropagation()
  }
</script>

<div class="su-fields" role="group" aria-label={c.t('edit')}>
  <div class="su-times">
    <label
      >{c.t('start')}<TimeField
        value={cue.start}
        label={c.t('start')}
        command="cue.start"
        target={cue.id}
        onCommit={(start) => c.setTimes(cue.id, { start })}
      /></label
    >
    <label
      >{c.t('end')}<TimeField
        value={cue.end}
        label={c.t('end')}
        command="cue.end"
        target={cue.id}
        onCommit={(end) => c.setTimes(cue.id, { end })}
      /></label
    >
    <label
      >{c.t('length')}<UnitField
        value={(cue.end - cue.start) / 1000}
        unit="s"
        target={cue.id}
        min={0}
        step={0.1}
        decimals={3}
        label={c.t('length')}
        attrs={{ 'data-command': 'cue.length' }}
        onCommit={(s) => {
          if (s !== null) c.setTimes(cue.id, { end: cue.start + Math.round(s * 1000) })
        }}
      /></label
    >
  </div>
  <textarea
    bind:this={field}
    class="su-textarea"
    dir="auto"
    rows="3"
    aria-label={c.t('text')}
    data-command="cue.text"
    value={shown}
    oninput={() => {
      typed = { id: cue.id, text: field.value }
      c.setText(cue.id, field.value)
      caret()
    }}
    onselect={caret}
    onkeyup={caret}
    onpointerup={caret}
    onkeydown={keydown}
    onblur={() => (typed = undefined)}></textarea>
</div>

<style>
  .su-fields {
    flex: none;
    display: flex;
    gap: 16px;
    padding: 12px;
    border-top: 1px solid var(--border);
    background: var(--chrome-bg);
  }
  .su-times {
    flex: none;
    display: grid;
    gap: 6px;
    align-content: start;
  }
  .su-times label {
    display: grid;
    grid-template-columns: minmax(6ch, auto) auto;
    gap: 8px;
    align-items: center;
    font-size: var(--text-sm);
    color: var(--text-secondary);
  }
  .su-textarea {
    flex: 1;
    min-width: 0;
    resize: vertical;
    font-size: var(--text-lg);
    line-height: 1.4;
  }
  @media (max-width: 600px) {
    .su-fields {
      flex-direction: column;
      gap: 8px;
    }
    .su-times {
      grid-template-columns: repeat(3, minmax(0, auto));
    }
    .su-times label {
      grid-template-columns: auto;
      gap: 2px;
    }
  }
</style>
