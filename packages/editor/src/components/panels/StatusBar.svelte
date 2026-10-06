<script lang="ts">
  import { GalleryHorizontal, Globe, Keyboard, Minus, Plus } from 'lucide'
  import { editor } from '../../store/editorStore.svelte'
  import { LOCALES, locale, setLocale, t, type Locale } from '../../i18n'
  import { pageHeight } from '../../utils/pages'
  import Icon from '../ui/Icon.svelte'
  import IconBtn from '../ui/IconBtn.svelte'
  import { ui } from '../uiState.svelte'

  /** Slim footer: page indicator + locale switcher + zoom controls. */
</script>

<div
  class="flex h-9 shrink-0 items-center gap-2 border-t border-ink-100 bg-white px-3 text-xs text-ink-500"
>
  <button
    type="button"
    onclick={() => ui.togglePages()}
    aria-pressed={!ui.pagesCollapsed}
    title={ui.pagesCollapsed ? t('Show pages') : t('Hide pages')}
    class="flex items-center gap-1.5 rounded-md px-1.5 py-1 font-medium transition-colors hover:bg-ink-100 {ui.pagesCollapsed
      ? 'text-ink-500'
      : 'text-brand-600'}"
  >
    <Icon icon={GalleryHorizontal} size={14} />
    {t('Page')} {editor.pageIndex + 1} / {editor.doc.pages.length}
  </button>
  <span class="hidden text-ink-300 sm:inline">·</span>
  <span class="hidden sm:inline">
    {editor.doc.width} × {pageHeight(editor.doc, editor.page)} px
  </span>

  <div class="ml-auto hidden items-center gap-1 sm:flex">
    <IconBtn
      label={t('Keyboard shortcuts (?)')}
      onclick={() => (ui.dialog = 'shortcuts')}
      class="h-7 w-7"
    >
      <Icon icon={Keyboard} size={14} />
    </IconBtn>
    <Icon icon={Globe} size={13} class="shrink-0 text-ink-400" />
    <select
      value={locale.current}
      onchange={(e) => setLocale(e.currentTarget.value as Locale)}
      title={t('Language')}
      aria-label={t('Language')}
      class="cursor-pointer rounded-md border border-transparent bg-transparent px-1 py-0.5 text-xs text-ink-600 outline-none transition-colors hover:border-ink-200 hover:bg-ink-50"
    >
      {#each LOCALES as l (l.id)}
        <option value={l.id}>{l.label}</option>
      {/each}
    </select>
  </div>

  <div class="ml-auto flex items-center gap-1 sm:ml-0">
    <IconBtn label={t('Zoom out')} onclick={() => editor.zoomBy(1 / 1.2)} class="h-7 w-7">
      <Icon icon={Minus} size={14} />
    </IconBtn>
    <button
      type="button"
      title={t('Reset zoom to 100%')}
      onclick={() => editor.zoomBy(1 / editor.zoom)}
      class="w-14 rounded-md py-1 text-center font-semibold text-ink-700 transition-colors hover:bg-ink-100"
    >
      {Math.round(editor.zoom * 100)}%
    </button>
    <IconBtn label={t('Zoom in')} onclick={() => editor.zoomBy(1.2)} class="h-7 w-7">
      <Icon icon={Plus} size={14} />
    </IconBtn>
    <button
      type="button"
      title={t('Fit page to screen')}
      onclick={() => editor.fit()}
      class="rounded-md px-2 py-1 font-medium text-ink-700 transition-colors hover:bg-ink-100"
    >
      {t('Fit')}
    </button>
  </div>
</div>
