<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { tick } from 'svelte'
  import { Captions, Ellipsis, Plus, X } from 'lucide'
  import { t } from '../../i18n'
  import { editor } from '../../store/editorStore.svelte'
  import type { CaptionCue } from '../../types'
  import { captionAt, CUE_MIN, type CueRefusal } from '../../video/captions'
  import { addCaption, removeAllCaptions, removeCaption, setCaption } from '../../video/ops'
  import { snapBar, snapTime } from '../../video/retime'
  import { getEditorConfig } from '../config'
  import { errorToast, showContextMenu, toast } from '../overlays.svelte'
  import Icon from '@gladoffice/ui/svelte/Icon.svelte'
  import { isComposing } from '@gladoffice/ui/composing'
  import { onPressOutside } from '@gladoffice/ui/popover-dismiss'
  import CaptionStyle from './CaptionStyle.svelte'
  import LaneLabel from './LaneLabel.svelte'
  import { importSubtitles, isSubtitleFile, subtitleFile } from './captions-io'
  import { drag } from './drag'
  import { timeline } from './state.svelte'

  /**
   * The Captions row (docs/spec/video.md, 10), above the audio rows: each cue a block with
   * its text; drag to move, an edge to trim, double-click or Enter to edit the text in
   * place, Delete removes, `+` adds a two-second cue at the playhead. Snapping and the
   * keyboard as for clips. The row's menu imports and exports subtitle files, transcribes the
   * video's speech (docs/spec/stt.md, 4), opens the
   * caption style and removes every caption. Every change is one undo step.
   */
  let {
    px,
    label,
    ends,
  }: {
    px: (ms: number) => number
    label: number
    /** times on the video's clock a cue snaps to (scene ends) */
    ends: number[]
  } = $props()

  const HEIGHT = 34
  const config = getEditorConfig()
  const cues = $derived(editor.doc.captions?.cues ?? [])

  /** the cue selected, and the one whose text is being edited */
  let selected = $state<string | null>(null)
  let editing = $state<string | null>(null)
  let draft = $state('')
  let styleOpen = $state(false)
  /** where the style popover opens: above the timeline panel, in the window */
  let styleAt = $state({ left: 0, bottom: 0 })
  let styleBox = $state<HTMLElement>()
  let picker = $state<HTMLInputElement>()
  /** Transcribe speech…'s dialog, loaded on first use (docs/spec/stt.md, 4) */
  let transcribe = $state.raw<Pick<
    typeof import('./TranscribeDialog.svelte'),
    'default' | 'transcribeInBackground'
  > | null>(null)
  async function openTranscribe() {
    const dialog = await import('./TranscribeDialog.svelte').catch((error: unknown) =>
      errorToast(t('The speech could not be transcribed.'), error),
    )
    if (!dialog || dialog.joinTranscription()) return
    // each named here: check:dead-code does not see a name the markup takes from the module
    const { default: Dialog, transcribeInBackground } = dialog
    transcribe = { default: Dialog, transcribeInBackground }
  }

  // a cue deleted or undone away is not selected
  $effect(() => {
    if (selected && !cues.some((c) => c.id === selected)) selected = null
    if (editing && !cues.some((c) => c.id === editing)) editing = null
  })

  const msOf = (dx: number) => (dx * 1000) / timeline.zoom
  /** every cue edge but those of `except`, the scene ends and the playhead */
  const snapping = (except: string) => ({
    on: timeline.snap,
    targets: [
      ...ends,
      timeline.playhead,
      ...cues.filter((c) => c.id !== except).flatMap((c) => [c.start, c.end]),
      ...timeline.beatSnaps(),
    ],
    tolerance: msOf(6),
  })

  const REFUSALS: Record<CueRefusal, string> = {
    'too-many': 'A video holds at most 2000 captions.',
    'past-end': 'A caption cannot start past the 30-minute end.',
    'no-room': 'There is no room for a caption at the playhead.',
  }

  async function add() {
    const made = addCaption(timeline.playhead)
    if ('refusal' in made) {
      // a refusal, not an error: no "Copy error details"
      toast(t(REFUSALS[made.refusal]))
      return
    }
    selected = made.id
    await startEdit(made.id)
  }

  async function startEdit(id: string) {
    const cue = cues.find((c) => c.id === id)
    if (!cue) return
    selected = id
    draft = cue.text
    editing = id
    await tick()
    const box = document.querySelector<HTMLTextAreaElement>(`[data-cue-editor="${id}"]`)
    box?.focus()
    box?.select()
  }
  /** the edit kept; a cue left without text goes. `show` (Enter): the playhead goes into the
   *  cue's last tenth of a second, so the preview shows it and the next `+` follows it */
  function commit(show = false) {
    const id = editing
    if (!id) return
    editing = null
    const cue = cues.find((c) => c.id === id)
    if (!cue) return
    const kept = !!draft.trim()
    if (!kept) removeCaption(id)
    else if (draft !== cue.text) setCaption(id, { text: draft })
    void tick().then(() => {
      document.querySelector<HTMLElement>(`[data-cue="${id}"]`)?.focus({ preventScroll: true })
      // after the edit, which returns the canvas to editing (Timeline)
      const now = kept && show ? cues.find((c) => c.id === id) : undefined
      if (now) timeline.seek(Math.max(now.start, now.end - 100))
    })
  }

  function onCueDown(e: PointerEvent, cue: CaptionCue) {
    if (e.button !== 0 || editing === cue.id) return
    const { start, end } = cue
    const length = end - start
    drag(e, {
      move: (dx) => {
        selected = cue.id
        const at = Math.max(0, snapBar(start + msOf(dx), length, snapping(cue.id)))
        setCaption(cue.id, { start: at, end: at + length })
        return at
      },
      end: (moved) => {
        if (!moved) selected = cue.id
      },
    })
  }

  function onTrimDown(e: PointerEvent, cue: CaptionCue, side: 'start' | 'end') {
    e.stopPropagation()
    if (e.button !== 0) return
    const { start, end } = cue
    drag(e, {
      move: (dx) => {
        selected = cue.id
        if (side === 'end') {
          const to = snapTime(end + msOf(dx), snapping(cue.id))
          setCaption(cue.id, { end: to })
          return to
        }
        const from = Math.min(end - CUE_MIN, snapTime(start + msOf(dx), snapping(cue.id)))
        setCaption(cue.id, { start: from })
        return from
      },
    })
  }

  function onCueKey(e: KeyboardEvent, cue: CaptionCue) {
    if (editing === cue.id) return
    if (e.key === 'Delete' || e.key === 'Backspace') {
      e.preventDefault()
      e.stopPropagation()
      selected = null
      removeCaption(cue.id)
      return
    }
    if (e.key === 'Enter' || e.key === 'F2') {
      e.preventDefault()
      e.stopPropagation()
      void startEdit(cue.id)
      return
    }
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return
    e.preventDefault()
    e.stopPropagation()
    selected = cue.id
    const by = (e.shiftKey ? 1000 : 100) * (e.key === 'ArrowLeft' ? -1 : 1)
    if (e.altKey) setCaption(cue.id, { end: Math.max(cue.start + CUE_MIN, cue.end + by) })
    else {
      const start = Math.max(0, cue.start + by)
      setCaption(cue.id, { start, end: start + cue.end - cue.start })
    }
  }

  function onEditKey(e: KeyboardEvent) {
    e.stopPropagation()
    if (isComposing(e)) return
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault()
      commit(true)
    } else if (e.key === 'Escape') {
      e.preventDefault()
      const id = editing
      editing = null
      // a new cue left empty goes
      const cue = cues.find((c) => c.id === id)
      if (cue && !cue.text.trim()) removeCaption(cue.id)
    }
  }

  /** the caption style on the preview stage: a cue showing at the playhead, else the first */
  async function showStyle() {
    await tick()
    const doc = editor.doc
    const at = captionAt(doc, timeline.playhead)
      ? timeline.playhead
      : doc.captions?.cues.find((c) => c.text.trim())?.start
    if (at !== undefined) timeline.seek(at)
  }

  async function save(format: 'srt' | 'vtt') {
    const { blob, name } = subtitleFile(format)
    await config.saveExport(blob, name)
  }

  /** the style popover lives in the editor's root, as the audio lanes' menu does: inside the
   *  sticky name column it would sit under the canvas, which covers its top half */
  function toRoot(node: HTMLElement) {
    ;(node.closest<HTMLElement>('.artboard-root') ?? document.body).appendChild(node)
    return () => node.remove()
  }

  function openMenu(e: MouseEvent) {
    const box = (e.currentTarget as HTMLElement).getBoundingClientRect()
    const none = !cues.length
    // above the timeline panel, so that its transport (Play, the clock) stays in view
    const panel = (e.currentTarget as HTMLElement).closest('[data-video-timeline]')
    const top = panel?.getBoundingClientRect().top ?? box.top
    styleAt = { left: Math.max(8, box.left - 40), bottom: window.innerHeight - top + 4 }
    showContextMenu(box.left, box.bottom + 4, [
      { label: t('Import subtitles…'), onClick: () => picker?.click() },
      {
        label: t('Transcribe speech…'),
        onClick: () => void openTranscribe(),
      },
      { label: t('Export subtitles (.srt)'), onClick: () => void save('srt'), disabled: none },
      { label: t('Export subtitles (.vtt)'), onClick: () => void save('vtt'), disabled: none },
      'divider',
      {
        label: t('Caption style…'),
        onClick: () => {
          styleOpen = true
          void showStyle()
        },
      },
      'divider',
      {
        label: t('Remove all captions'),
        danger: true,
        disabled: none && !editor.doc.captions,
        onClick: () => {
          selected = null
          removeAllCaptions()
        },
      },
    ])
  }

  // the style popover closes on a press outside it or Esc
  $effect(() => {
    if (!styleOpen) return
    // the font picker's own popover is inside it
    return onPressOutside(
      () => styleBox,
      () => (styleOpen = false),
      {
        escape: true,
        selector: '.artboard-pop',
      },
    )
  })

  function onDrop(e: DragEvent) {
    const file = [...(e.dataTransfer?.files ?? [])].find(isSubtitleFile)
    if (!file) return
    e.preventDefault()
    e.stopPropagation()
    void importSubtitles(file)
  }

  const seconds = (ms: number) => Math.round(ms / 100) / 10
</script>

<!-- svelte-ignore a11y_no_static_element_interactions -->
<div
  class="caption-row"
  style:height="{HEIGHT}px"
  data-caption-row
  ondragover={(e) => {
    if (e.dataTransfer?.types.includes('Files')) e.preventDefault()
  }}
  ondrop={onDrop}
>
  <LaneLabel icon={Captions} name={t('Captions')} width={label}>
    <button
      type="button"
      class="lane-btn"
      title={t('Add a caption at the playhead')}
      aria-label={t('Add a caption at the playhead')}
      data-add-caption
      data-command="timeline.add-caption"
      onclick={add}
    >
      <Icon icon={Plus} size={13} />
    </button>
    <button
      type="button"
      class="lane-btn"
      title={t('Captions menu')}
      aria-label={t('Captions menu')}
      aria-haspopup="menu"
      data-caption-menu
      data-command="timeline.captions-menu"
      onclick={openMenu}
    >
      <Icon icon={Ellipsis} size={13} />
    </button>
    <input
      bind:this={picker}
      type="file"
      accept=".srt,.vtt,text/vtt,application/x-subrip"
      class="caption-import"
      data-caption-import
      onchange={(e) => {
        const file = e.currentTarget.files?.[0]
        e.currentTarget.value = ''
        if (file) void importSubtitles(file)
      }}
    />
    {#if transcribe}
      {@const { default: TranscribeDialog, transcribeInBackground } = transcribe}
      <TranscribeDialog
        onDone={(request) => {
          // read before the dialog goes: the import it comes from is gone with it
          const start = transcribeInBackground
          transcribe = null
          if (request) void start(request, config)
        }}
      />
    {/if}
    {#if styleOpen}
      <div
        bind:this={styleBox}
        {@attach toRoot}
        class="pop"
        style:left="{styleAt.left}px"
        style:bottom="{styleAt.bottom}px"
        role="dialog"
        aria-label={t('Caption style')}
      >
        <div class="pop-head">
          <span class="pop-title">{t('Caption style')}</span>
          <button
            type="button"
            class="lane-btn"
            title={t('Close')}
            aria-label={t('Close')}
            onclick={() => (styleOpen = false)}
          >
            <Icon icon={X} size={13} />
          </button>
        </div>
        <CaptionStyle onChange={showStyle} />
      </div>
    {/if}
  </LaneLabel>
  <div class="lane-track">
    {#each cues as cue (cue.id)}
      {@const on = selected === cue.id}
      <!-- a cue from the video's end on never shows: drawn muted -->
      {@const past = timeline.length > 0 && cue.start >= timeline.length}
      <div
        class="cue"
        class:on
        class:past
        data-cue-past={past || undefined}
        style:left="{px(cue.start)}px"
        style:width="{Math.max(6, px(cue.end - cue.start))}px"
        role="button"
        tabindex="0"
        aria-pressed={on}
        aria-label={t('Caption from {start} s to {end} s: {text}', {
          start: seconds(cue.start),
          end: seconds(cue.end),
          text: cue.text,
        })}
        data-cue={cue.id}
        data-cue-start={cue.start}
        data-cue-end={cue.end}
        onpointerdown={(e) => onCueDown(e, cue)}
        ondblclick={() => void startEdit(cue.id)}
        onkeydown={(e) => onCueKey(e, cue)}
      >
        {#if editing === cue.id}
          <textarea
            class="cue-editor"
            rows="1"
            aria-label={t('Caption text')}
            data-cue-editor={cue.id}
            bind:value={draft}
            onkeydown={onEditKey}
            onblur={() => commit()}
            onpointerdown={(e) => e.stopPropagation()}></textarea>
        {:else}
          <span class="cue-text">{cue.text.replace(/\n/g, ' ')}</span>
          <div
            class="edge start"
            aria-hidden="true"
            data-cue-trim="start"
            onpointerdown={(e) => onTrimDown(e, cue, 'start')}
          ></div>
          <div
            class="edge end"
            aria-hidden="true"
            data-cue-trim="end"
            onpointerdown={(e) => onTrimDown(e, cue, 'end')}
          ></div>
        {/if}
      </div>
    {/each}
  </div>
</div>

<style>
  .caption-row {
    display: flex;
  }

  .lane-btn {
    display: flex;
    height: 1.5rem;
    width: 1.5rem;
    align-items: center;
    justify-content: center;
    border-radius: 0.25rem;
    color: var(--color-ink-500);
  }

  @media (hover: hover) {
    .lane-btn:hover {
      color: var(--color-ink-800);
      background-color: var(--color-ink-50);
    }
  }

  .caption-import {
    display: none;
  }

  .pop {
    position: fixed;
    z-index: 60;
    border-radius: 0.5rem;
    border-style: solid;
    border-width: 1px;
    border-color: var(--color-ink-200);
    background-color: var(--color-surface);
    padding: 0.75rem;
    box-shadow:
      0 10px 15px -3px var(--ab-black-10),
      0 4px 6px -4px var(--ab-black-10);
  }

  .pop-head {
    margin-bottom: 0.5rem;
    display: flex;
    align-items: center;
    justify-content: space-between;
  }

  .pop-title {
    font-size: 0.75rem;
    line-height: calc(1 / 0.75);
    font-weight: 600;
    color: var(--color-ink-700);
  }

  .lane-track {
    position: relative;
    flex: 1;
    border-bottom-style: solid;
    border-bottom-width: 1px;
    border-color: var(--color-ink-100);
  }

  .cue {
    position: absolute;
    top: 0.25rem;
    bottom: 0.25rem;
    overflow: hidden;
    border-radius: 0.25rem;
    cursor: pointer;
    touch-action: none;
    background: color-mix(in srgb, var(--color-brand-500) 10%, var(--color-surface));
    border: 1px solid color-mix(in srgb, var(--color-brand-500) 35%, transparent);
  }

  .cue-editor {
    position: absolute;
    inset: 0;
    resize: none;
    background-color: var(--color-surface);
    padding-inline: 0.375rem;
    padding-block: 0.125rem;
    font-size: 11px;
    line-height: 1.25;
    color: var(--color-ink-900);
  }

  .cue-text {
    pointer-events: none;
    position: absolute;
    inset-inline: 0.375rem;
    top: 50%;
    translate: 0 -50%;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-size: 11px;
    color: var(--color-ink-700);
  }

  .start {
    left: 0;
  }

  .end {
    right: 0;
  }

  .cue.on {
    border-color: var(--color-brand-500);
    box-shadow: 0 0 0 1px var(--color-brand-500);
  }
  .cue.past {
    opacity: 0.5;
    border-style: dashed;
  }
  .cue:focus-visible {
    outline: 2px solid var(--color-brand-500);
    outline-offset: 1px;
  }
  .edge {
    position: absolute;
    top: 0;
    bottom: 0;
    cursor: ew-resize;
    touch-action: none;
    width: 10px;
  }
  .edge:hover {
    background: color-mix(in srgb, var(--color-brand-500) 45%, transparent);
  }
  .pop button {
    cursor: pointer;
  }
  textarea {
    cursor: text;
  }
</style>
