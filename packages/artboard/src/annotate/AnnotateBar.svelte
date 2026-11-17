<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { Check, Circle, Highlighter, MapPin, Send, Square, Trash, X } from 'lucide'
  import { tick } from 'svelte'
  import { t } from '../i18n'
  import { locale } from '../i18n/locale.svelte'
  import { editor } from '../store/editorStore.svelte'
  import { getEditorConfig } from '../components/config'
  import { errorToast, toast } from '../components/overlays.svelte'
  import Icon from '@gladoffice/ui/svelte/Icon.svelte'
  import { preview } from '../components/responsive/preview.svelte'
  import { pageHeight } from '../utils/pages'
  import { aabbOf } from '../utils/geometry'
  import { pagePlacement } from '../utils/transform'
  import { annotate, type AnnotateTool } from './state.svelte'
  import {
    fittedAnnotation,
    DEFAULT_INSTRUCTION,
    MARK_COLORS,
    MAX_COMMENT,
    MAX_NOTE,
    type AnnotationView,
    type MarkColor,
  } from './payload'

  /**
   * Annotate for AI (docs/spec/editors.md): the bar beside the canvas while annotating:
   * tools, colours, the comment, one note per pin, Clear, Done and Send.
   */
  /** beside the canvas (a column at its end); else a band below it (phones) */
  let { side = true }: { side?: boolean } = $props()
  const config = getEditorConfig()
  let root = $state<HTMLElement>()
  let sending = $state(false)

  const TOOLS: { id: AnnotateTool; label: () => string; icon: typeof Square; command: string }[] = [
    { id: 'pen', label: () => t('Marker'), icon: Highlighter, command: 'annotate.Marker' },
    { id: 'rect', label: () => t('Rectangle'), icon: Square, command: 'annotate.Rectangle' },
    { id: 'ellipse', label: () => t('Ellipse'), icon: Circle, command: 'annotate.Ellipse' },
    { id: 'pin', label: () => t('Pin'), icon: MapPin, command: 'annotate.Pin' },
  ]
  const COLORS: { id: MarkColor; label: () => string; command: string }[] = [
    { id: 'red', label: () => t('Red'), command: 'annotate.Red' },
    { id: 'blue', label: () => t('Blue'), command: 'annotate.Blue' },
    { id: 'green', label: () => t('Green'), command: 'annotate.Green' },
  ]

  /** in-app first; else the outside AIs by name */
  const target = $derived(
    annotate.app
      ? null
      : new Intl.ListFormat(locale.current, { type: 'unit' }).format(annotate.outside),
  )
  /** a website's or app's preview: the page as the canvas draws it at that width */
  const view = $derived.by((): AnnotationView | undefined =>
    preview.active && preview.layout
      ? {
          page: preview.layout.page,
          width: preview.width,
          height: preview.layout.height,
          breakpoint: preview.bp,
        }
      : undefined,
  )
  const set = $derived(annotate.faded ? null : annotate.setOn(editor.page.id, view?.width))
  const ready = $derived(annotate.ready && !!set && !sending)

  // Slide Master view edits the masters, not the slides an AI is sent: annotating ends
  $effect(() => {
    if (editor.masterView) annotate.close()
  })

  // a new pin's note takes the focus
  $effect(() => {
    const index = annotate.focusPin
    if (index === null) return
    void tick().then(() => {
      root?.querySelector<HTMLInputElement>(`[data-pin-note="${index + 1}"]`)?.focus()
      annotate.focusPin = null
    })
  })

  /** Pin from the keyboard: at the centre of the selection, or of the page, as drawn. */
  const keyboardPin = () => {
    const page = view?.page ?? editor.page
    const boxes = editor.selection
      .map((id) => pagePlacement(page, id))
      .filter((place) => !!place)
      .map((place) => aabbOf(place))
    const box = boxes.length
      ? boxes.reduce(
          (r, b) => ({
            x0: Math.min(r.x0, b.x),
            y0: Math.min(r.y0, b.y),
            x1: Math.max(r.x1, b.x + b.width),
            y1: Math.max(r.y1, b.y + b.height),
          }),
          { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity },
        )
      : {
          x0: 0,
          y0: 0,
          x1: view?.width ?? editor.doc.width,
          y1: view?.height ?? pageHeight(editor.doc, editor.page),
        }
    annotate.addPin(
      editor.page.id,
      { x: (box.x0 + box.x1) / 2, y: (box.y0 + box.y1) / 2 },
      view?.width,
    )
  }

  const pick = (tool: AnnotateTool, e: MouseEvent) => {
    annotate.tool = tool
    // detail 0: Enter or Space, not a click
    if (tool === 'pin' && e.detail === 0) keyboardPin()
  }

  const send = async () => {
    const current = annotate.set
    if (!current || !annotate.ready || sending) return
    const doc = editor.documentNow
    const pageIndex = doc.pages.findIndex((p) => p.id === current.pageId)
    if (pageIndex < 0) return
    // drawn at another preview width than the canvas shows now: not this view's marks
    if (current.width !== view?.width) return
    const shown = view
    const fitted = fittedAnnotation(doc, pageIndex, current, shown)
    if (!fitted) {
      toast(t('Too many marks to send. Remove some and try again.'))
      return
    }
    const { payload, text } = fitted
    sending = true
    try {
      const { annotationImages } = await import('./draw')
      const { annotated, clean } = await annotationImages(doc, pageIndex, current, shown)
      const images = [annotated, clean]
      const counts = t('Annotations on page {page}: marks {marks}, pins {pins}', {
        marks: payload.marks.length,
        pins: payload.pins.length,
        page: pageIndex + 1,
      })
      if (annotate.app && config.sendAnnotation) {
        config.sendAnnotation({
          instruction: payload.comment || DEFAULT_INSTRUCTION,
          text,
          display: payload.comment ? `${payload.comment}\n(${counts})` : counts,
          images,
        })
      } else if (target) toast(t('Sent. Ask {name} to check your annotations.', { name: target }))
      annotate.markSent({ pageIndex, text, images })
    } catch (error) {
      errorToast(t('The annotated image could not be made. Try again.'), error)
    } finally {
      sending = false
    }
  }
</script>

<div
  bind:this={root}
  class="annotate-bar"
  class:side
  role="toolbar"
  tabindex="-1"
  aria-label={t('Annotate for AI')}
  data-annotate-bar
  onkeydown={(e) => {
    if (e.key !== 'Escape') return
    e.preventDefault()
    e.stopPropagation()
    annotate.close()
  }}
>
  <div class="bar-row">
    <span class="status" role="status">
      {t('Annotating · Esc to finish')}
    </span>
    <span class="divider" aria-hidden="true"></span>
    {#each TOOLS as tool (tool.id)}
      <button
        type="button"
        class="bar-btn"
        class:on={annotate.tool === tool.id}
        aria-pressed={annotate.tool === tool.id}
        title={tool.label()}
        data-annotate-tool={tool.id}
        data-command={tool.command}
        onclick={(e) => pick(tool.id, e)}
      >
        <Icon icon={tool.icon} size={14} />
        <span class="tool-label">{tool.label()}</span>
      </button>
    {/each}
    <span class="divider" aria-hidden="true"></span>
    <div class="colours" role="radiogroup" aria-label={t('Markup colour')}>
      {#each COLORS as color (color.id)}
        <button
          type="button"
          role="radio"
          aria-checked={annotate.color === color.id}
          aria-label={color.label()}
          title={color.label()}
          data-annotate-color={color.id}
          data-command={color.command}
          class="colour"
          class:on={annotate.color === color.id}
          style:background={MARK_COLORS[color.id]}
          onclick={() => (annotate.color = color.id)}
        ></button>
      {/each}
    </div>
    <div class="bar-actions">
      <button
        type="button"
        class="bar-btn"
        disabled={!annotate.set && !annotate.sent}
        data-annotate-clear
        data-command="annotate.Clear"
        onclick={() => annotate.clear()}
      >
        <Icon icon={Trash} size={14} />
        {t('Clear')}
      </button>
      <button
        type="button"
        class="bar-btn"
        data-annotate-done
        data-command="annotate.Done"
        onclick={() => annotate.close()}
      >
        <Icon icon={Check} size={14} />
        {t('Done')}
      </button>
    </div>
  </div>
  {#if set?.pins.length}
    <ol class="annotate-pins" class:side data-annotate-pins>
      {#each set.pins as pin, i (i)}
        <li class="pin">
          <span class="pin-number" style:background={MARK_COLORS[pin.color]} aria-hidden="true"
            >{i + 1}</span
          >
          <input
            class="pin-note"
            placeholder={t('Note for pin {n}', { n: i + 1 })}
            aria-label={t('Note for pin {n}', { n: i + 1 })}
            maxlength={MAX_NOTE}
            data-pin-note={i + 1}
            bind:value={pin.note}
          />
          <button
            type="button"
            class="pin-remove"
            aria-label={t('Remove pin {n}', { n: i + 1 })}
            title={t('Remove pin {n}', { n: i + 1 })}
            onclick={() => annotate.removePin(i)}
          >
            <Icon icon={X} size={13} />
          </button>
        </li>
      {/each}
    </ol>
  {/if}
  {#if annotate.app && !annotate.pictures}
    <p class="annotate-no-pictures" role="note" data-annotate-no-pictures>
      {t(
        'The model in your AI settings cannot read images: it gets your marks and notes as text only.',
      )}
    </p>
  {/if}
  <div class="compose" class:side>
    <textarea
      rows="1"
      class="annotate-comment"
      placeholder={t('Comment for the AI (optional)')}
      aria-label={t('Comment for the AI')}
      maxlength={MAX_COMMENT}
      data-annotate-comment
      value={set?.comment ?? ''}
      oninput={(e) => annotate.setComment(editor.page.id, e.currentTarget.value, view?.width)}
    ></textarea>
    <button
      type="button"
      class="annotate-send"
      disabled={!ready}
      data-annotate-send
      data-command="annotate.Send"
      onclick={send}
    >
      <Icon icon={Send} size={13} />
      {target ? t('Send to {name}', { name: target }) : t('Send to AI')}
    </button>
  </div>
</div>

<style>
  .annotate-bar {
    z-index: 20;
    display: flex;
    flex-shrink: 0;
    flex-direction: column;
    gap: 0.5rem;
    border-color: var(--color-ink-100);
    background-color: var(--color-surface);
    padding: 0.5rem;
    font-size: 0.75rem;
    line-height: calc(1 / 0.75);
    color: var(--color-ink-700);
  }

  /* below the canvas, or beside it (wide windows) */
  .annotate-bar:not(.side) {
    max-height: 45%;
    border-top-style: solid;
    border-top-width: 1px;
  }

  .annotate-bar.side {
    width: 18rem;
    border-inline-start-style: solid;
    border-inline-start-width: 1px;
  }

  .bar-row {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.25rem;
  }

  .status {
    padding-inline: 0.375rem;
    font-weight: 600;
    color: var(--color-ink-800);
  }

  .divider {
    margin-inline: 0.25rem;
    height: 1.25rem;
    width: 1px;
    background-color: var(--color-ink-100);
  }

  /* the chosen tool is tinted; its text stays ink and hover keeps the plain hover */
  .bar-btn {
    display: flex;
    height: 2rem;
    align-items: center;
    gap: 0.375rem;
    border-radius: 0.5rem;
    padding-inline: 0.5rem;
    font-size: 0.75rem;
    line-height: calc(1 / 0.75);
    font-weight: 600;
    color: var(--color-ink-700);
    transition-property:
      color, background-color, border-color, outline-color, text-decoration-color, fill, stroke;
    transition-timing-function: cubic-bezier(0.4, 0, 0.2, 1);
    transition-duration: 150ms;
  }

  .bar-btn.on {
    background-color: var(--color-brand-50);
  }

  @media (hover: hover) {
    .bar-btn:hover {
      background-color: var(--color-ink-100);
    }
  }

  .tool-label {
    display: none;
  }

  @media (width >= 40rem) {
    .tool-label {
      display: inline;
    }
  }

  .colours {
    display: flex;
    align-items: center;
    gap: 0.25rem;
  }

  .colour {
    height: 1.5rem;
    width: 1.5rem;
    border-radius: calc(infinity * 1px);
    border-style: solid;
    border-width: 2px;
    border-color: var(--color-surface);
    transition-property: transform, translate, scale, rotate;
    transition-timing-function: cubic-bezier(0.4, 0, 0.2, 1);
    transition-duration: 150ms;
  }

  .colour.on {
    scale: 110% 110%;
    border-color: var(--color-ink-800);
  }

  .bar-actions {
    margin-inline-start: auto;
    display: flex;
    align-items: center;
    gap: 0.25rem;
  }

  .annotate-pins {
    display: flex;
    min-height: 0;
    flex-direction: column;
    gap: 0.25rem;
    overflow-y: auto;
  }

  .annotate-pins:not(.side) {
    max-height: 6rem;
  }

  .annotate-pins.side {
    flex: 1;
  }

  .pin {
    display: flex;
    align-items: center;
    gap: 0.375rem;
  }

  .pin-number {
    display: flex;
    height: 1.25rem;
    width: 1.25rem;
    flex-shrink: 0;
    align-items: center;
    justify-content: center;
    border-radius: calc(infinity * 1px);
    font-size: 11px;
    font-weight: 700;
    color: var(--color-on-brand);
  }

  .pin-note {
    height: 1.75rem;
    min-width: 0;
    flex: 1;
    border-radius: 0.375rem;
    border-style: solid;
    border-width: 1px;
    border-color: var(--color-ink-200);
    background-color: var(--color-surface);
    padding-inline: 0.5rem;
    font-size: 0.75rem;
    line-height: calc(1 / 0.75);
    color: var(--color-ink-900);
    outline-style: none;
  }

  .pin-note:focus {
    border-color: var(--color-brand-400);
  }

  .pin-remove {
    display: flex;
    height: 1.75rem;
    width: 1.75rem;
    align-items: center;
    justify-content: center;
    border-radius: 0.375rem;
    color: var(--color-ink-500);
  }

  @media (hover: hover) {
    .pin-remove:hover {
      background-color: var(--color-ink-100);
    }
  }

  .annotate-no-pictures {
    color: var(--color-ink-500);
  }

  .compose {
    margin-top: auto;
    display: flex;
    align-items: flex-end;
    gap: 0.5rem;
  }

  .compose.side {
    flex-direction: column;
    align-items: stretch;
  }

  .annotate-comment {
    min-height: 2rem;
    min-width: 0;
    flex: 1;
    resize: vertical;
    border-radius: 0.5rem;
    border-style: solid;
    border-width: 1px;
    border-color: var(--color-ink-200);
    background-color: var(--color-surface);
    padding-inline: 0.5rem;
    padding-block: 0.375rem;
    font-size: 0.75rem;
    line-height: calc(1 / 0.75);
    color: var(--color-ink-900);
    outline-style: none;
  }

  .annotate-comment:focus {
    border-color: var(--color-brand-400);
  }

  .annotate-send {
    display: flex;
    height: 2rem;
    flex-shrink: 0;
    align-items: center;
    gap: 0.375rem;
    border-radius: 0.5rem;
    background-color: var(--color-brand-600);
    padding-inline: 0.75rem;
    font-size: 0.75rem;
    line-height: calc(1 / 0.75);
    font-weight: 600;
    color: var(--color-on-brand);
    transition-property:
      color, background-color, border-color, outline-color, text-decoration-color, fill, stroke;
    transition-timing-function: cubic-bezier(0.4, 0, 0.2, 1);
    transition-duration: 150ms;
  }

  @media (hover: hover) {
    .annotate-send:hover {
      background-color: var(--color-brand-700);
    }
  }
</style>
