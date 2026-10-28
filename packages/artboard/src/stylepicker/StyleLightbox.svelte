<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { ChevronLeft, ChevronRight, X } from 'lucide'
  import Icon from '../components/ui/Icon.svelte'
  import { t } from '../i18n'

  /**
   * A style's pictures full size (docs/spec/editors.md, Style picker): one at a
   * time, drawn whole at 3:2, previous and next across them, the style's name as the
   * title and, in the picker, Choose this style. Escape, Close or a click outside closes it.
   */
  let {
    name,
    pictures,
    start = 0,
    url,
    onChoose,
    onCopy,
    copying = false,
    onClose,
    description,
  }: {
    /** the style's short description (stylepick.md 7.2), when its language has one */
    description?: string
    /** the style's name, the title */
    name: string
    /** `<id>--still`, `<id>--scene`, `<id>--person` */
    pictures: string[]
    /** the picture shown first */
    start?: number
    /** a picture's full-size URL */
    url: (name: string) => string
    /** Choose this style (none: no button) */
    onChoose?: () => void
    onCopy?: () => void
    copying?: boolean
    onClose: () => void
  } = $props()

  const headingId = $props.id()
  const descriptionId = `${headingId}-description`
  // the picture shown: `start` at first, then where previous and next take it
  let index = $derived(Math.min(Math.max(0, start), Math.max(0, pictures.length - 1)))
  const count = $derived(pictures.length)
  const step = (by: number) => {
    if (count) index = (index + by + count) % count
  }

  let dialog = $state<HTMLDivElement>()
  // keys: arrows step, Escape closes, Tab stays inside
  $effect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation()
        e.preventDefault()
        onClose()
      } else if ((e.key === 'ArrowLeft' || e.key === 'ArrowRight') && count > 1) {
        e.stopPropagation()
        e.preventDefault()
        step(e.key === 'ArrowLeft' ? -1 : 1)
      } else if (e.key === 'Tab' && dialog) {
        const items = [...dialog.querySelectorAll<HTMLElement>('button:not([disabled])')]
        if (!items.length) return
        const first = items[0]!
        const last = items[items.length - 1]!
        const active = document.activeElement
        if (e.shiftKey && (active === first || !dialog.contains(active))) {
          e.preventDefault()
          last.focus()
        } else if (!e.shiftKey && (active === last || !dialog.contains(active))) {
          e.preventDefault()
          first.focus()
        }
      }
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  })
  // focus moves in, and back to the magnifier that opened it
  $effect(() => {
    if (!dialog) return
    const opener = document.activeElement as HTMLElement | null
    dialog.focus({ preventScroll: true })
    return () => {
      if (opener?.isConnected) opener.focus({ preventScroll: true })
    }
  })
</script>

<div
  role="presentation"
  class="fixed inset-0 z-[100] flex items-center justify-center bg-scrim/70 p-2 sm:p-6"
  onpointerdown={(e) => {
    if (e.target === e.currentTarget) onClose()
  }}
>
  <div
    bind:this={dialog}
    role="dialog"
    aria-modal="true"
    aria-labelledby={headingId}
    aria-describedby={description ? descriptionId : undefined}
    tabindex="-1"
    data-style-lightbox
    class="artboard-pop flex max-h-full w-full max-w-[1224px] flex-col gap-2 rounded-2xl bg-surface p-3 text-ink-900 shadow-2xl outline-none"
  >
    <div class="flex min-w-0 items-center gap-2">
      <h2 id={headingId} class="min-w-0 flex-1 truncate text-sm font-bold text-ink-900">
        {name}
      </h2>
      {#if count > 1}
        <span class="shrink-0 text-xs text-ink-500" data-lightbox-count
          >{t('Picture {n} of {count}', { n: index + 1, count })}</span
        >
      {/if}
      <button
        type="button"
        onclick={onClose}
        class="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-ink-500 hover:bg-ink-100 hover:text-ink-800"
        aria-label={t('Close')}
        title={t('Close')}
      >
        <Icon icon={X} size={16} />
      </button>
    </div>
    {#if description}
      <p
        id={descriptionId}
        class="-mt-1 line-clamp-4 max-w-[80ch] text-xs leading-relaxed text-ink-600"
        data-lightbox-description
      >
        {description}
      </p>
    {/if}

    <div class="relative flex min-h-0 justify-center">
      <!-- 1200 × 800 at most, the whole picture at 3:2, never cropped -->
      <div
        class="overflow-hidden rounded-lg bg-ink-100"
        style:aspect-ratio="3 / 2"
        style:width="min(100%, 1200px, calc((100dvh - {(onChoose || onCopy ? 9.5 : 6.5) +
          (description ? 5 : 0)}rem) * 1.5))"
      >
        {#if pictures[index]}
          <img
            crossorigin="anonymous"
            src={url(pictures[index])}
            alt={count > 1
              ? `${name}: ${t('Picture {n} of {count}', { n: index + 1, count })}`
              : name}
            draggable="false"
            class="block h-full w-full"
            style:object-fit="contain"
          />
        {/if}
      </div>
      {#if count > 1}
        <button
          type="button"
          onclick={() => step(-1)}
          class="absolute top-1/2 left-2 flex h-10 w-10 -translate-y-1/2 items-center justify-center rounded-full bg-surface/90 text-ink-800 shadow-md hover:bg-surface"
          aria-label={t('Previous picture')}
          title={t('Previous picture')}
        >
          <Icon icon={ChevronLeft} size={20} />
        </button>
        <button
          type="button"
          onclick={() => step(1)}
          class="absolute top-1/2 right-2 flex h-10 w-10 -translate-y-1/2 items-center justify-center rounded-full bg-surface/90 text-ink-800 shadow-md hover:bg-surface"
          aria-label={t('Next picture')}
          title={t('Next picture')}
        >
          <Icon icon={ChevronRight} size={20} />
        </button>
      {/if}
    </div>

    {#if onChoose || onCopy}
      <div class="flex justify-end gap-2">
        {#if onCopy}
          <button
            type="button"
            onclick={onCopy}
            disabled={copying}
            class="rounded-lg border border-ink-200 px-4 py-2 text-xs font-semibold text-ink-700 hover:bg-ink-100 disabled:opacity-50"
            >{t('Copy prompt')}</button
          >
        {/if}
        {#if onChoose}
          <button
            type="button"
            onclick={onChoose}
            class="rounded-lg bg-brand-600 px-4 py-2 text-xs font-semibold text-on-brand hover:bg-brand-700"
            data-lightbox-choose
          >
            {t('Choose this style')}
          </button>
        {/if}
      </div>
    {/if}
  </div>
</div>
