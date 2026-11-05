<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { Check, Circle, Highlighter, MapPin, Send, Square, Trash, X } from 'lucide'
  import { tick } from 'svelte'
  import { t } from '../i18n'
  import { locale } from '../i18n/locale.svelte'
  import { editor } from '../store/editorStore.svelte'
  import { getEditorConfig } from '../components/config'
  import { errorToast, toast } from '../components/overlays.svelte'
  import Icon from '../components/ui/Icon.svelte'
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

  const TOOLS: { id: AnnotateTool; label: () => string; icon: typeof Square }[] = [
    { id: 'pen', label: () => t('Marker'), icon: Highlighter },
    { id: 'rect', label: () => t('Rectangle'), icon: Square },
    { id: 'ellipse', label: () => t('Ellipse'), icon: Circle },
    { id: 'pin', label: () => t('Pin'), icon: MapPin },
  ]
  const COLORS: { id: MarkColor; label: () => string }[] = [
    { id: 'red', label: () => t('Red') },
    { id: 'blue', label: () => t('Blue') },
    { id: 'green', label: () => t('Green') },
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
      errorToast(t('The annotated picture could not be made. Try again.'), error)
    } finally {
      sending = false
    }
  }

  const BTN =
    'flex h-8 items-center gap-1.5 rounded-lg px-2 text-xs font-semibold text-ink-700 transition-colors hover:bg-ink-100 disabled:opacity-50'
</script>

<div
  bind:this={root}
  class="z-20 flex shrink-0 flex-col gap-2 border-ink-100 bg-surface p-2 text-xs text-ink-700 {side
    ? 'w-72 border-s'
    : 'max-h-[45%] border-t'}"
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
  <div class="flex flex-wrap items-center gap-1">
    <span class="px-1.5 font-semibold text-ink-800" role="status">
      {t('Annotating · Esc to finish')}
    </span>
    <span class="mx-1 h-5 w-px bg-ink-100" aria-hidden="true"></span>
    {#each TOOLS as tool (tool.id)}
      <button
        type="button"
        class="{BTN} {annotate.tool === tool.id ? 'bg-brand-50 text-brand-700' : ''}"
        aria-pressed={annotate.tool === tool.id}
        title={tool.label()}
        data-annotate-tool={tool.id}
        onclick={(e) => pick(tool.id, e)}
      >
        <Icon icon={tool.icon} size={14} />
        <span class="hidden sm:inline">{tool.label()}</span>
      </button>
    {/each}
    <span class="mx-1 h-5 w-px bg-ink-100" aria-hidden="true"></span>
    <div class="flex items-center gap-1" role="radiogroup" aria-label={t('Markup colour')}>
      {#each COLORS as color (color.id)}
        <button
          type="button"
          role="radio"
          aria-checked={annotate.color === color.id}
          aria-label={color.label()}
          title={color.label()}
          data-annotate-color={color.id}
          class="h-6 w-6 rounded-full border-2 transition-transform {annotate.color === color.id
            ? 'scale-110 border-ink-800'
            : 'border-surface'}"
          style:background={MARK_COLORS[color.id]}
          onclick={() => (annotate.color = color.id)}
        ></button>
      {/each}
    </div>
    <div class="ms-auto flex items-center gap-1">
      <button
        type="button"
        class={BTN}
        disabled={!annotate.set && !annotate.sent}
        data-annotate-clear
        onclick={() => annotate.clear()}
      >
        <Icon icon={Trash} size={14} />
        {t('Clear')}
      </button>
      <button type="button" class={BTN} data-annotate-done onclick={() => annotate.close()}>
        <Icon icon={Check} size={14} />
        {t('Done')}
      </button>
    </div>
  </div>
  {#if set?.pins.length}
    <ol
      class="flex min-h-0 flex-col gap-1 overflow-y-auto {side ? 'flex-1' : 'max-h-24'}"
      data-annotate-pins
    >
      {#each set.pins as pin, i (i)}
        <li class="flex items-center gap-1.5">
          <span
            class="flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[11px] font-bold text-on-brand"
            style:background={MARK_COLORS[pin.color]}
            aria-hidden="true">{i + 1}</span
          >
          <input
            class="h-7 min-w-0 flex-1 rounded-md border border-ink-200 bg-surface px-2 text-xs text-ink-900 outline-none focus:border-brand-400"
            placeholder={t('Note for pin {n}', { n: i + 1 })}
            aria-label={t('Note for pin {n}', { n: i + 1 })}
            maxlength={MAX_NOTE}
            data-pin-note={i + 1}
            bind:value={pin.note}
          />
          <button
            type="button"
            class="flex h-7 w-7 items-center justify-center rounded-md text-ink-500 hover:bg-ink-100"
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
    <p class="text-ink-500" role="note" data-annotate-no-pictures>
      {t(
        'The model in your AI settings cannot read pictures: it gets your marks and notes as text only.',
      )}
    </p>
  {/if}
  <div class="mt-auto flex items-end gap-2 {side ? 'flex-col items-stretch' : ''}">
    <textarea
      rows="1"
      class="min-h-8 min-w-0 flex-1 resize-y rounded-lg border border-ink-200 bg-surface px-2 py-1.5 text-xs text-ink-900 outline-none focus:border-brand-400"
      placeholder={t('Comment for the AI (optional)')}
      aria-label={t('Comment for the AI')}
      maxlength={MAX_COMMENT}
      data-annotate-comment
      value={set?.comment ?? ''}
      oninput={(e) => annotate.setComment(editor.page.id, e.currentTarget.value, view?.width)}
    ></textarea>
    <button
      type="button"
      class="flex h-8 shrink-0 items-center gap-1.5 rounded-lg bg-brand-600 px-3 text-xs font-semibold text-on-brand transition-colors hover:bg-brand-700 disabled:opacity-50"
      disabled={!ready}
      data-annotate-send
      onclick={send}
    >
      <Icon icon={Send} size={13} />
      {target ? t('Send to {name}', { name: target }) : t('Send to AI')}
    </button>
  </div>
</div>
