<script lang="ts">
  import { ArrowLeft, Command, Download, Play, Redo2, Undo2 } from 'lucide'
  import { editor } from '../../store/editorStore.svelte'
  import { t } from '../../i18n'
  import { getEditorConfig } from '../config'
  import { toast } from '../overlays.svelte'
  import Icon from '../ui/Icon.svelte'
  import IconBtn from '../ui/IconBtn.svelte'
  import ToolbarDivider from '../ui/ToolbarDivider.svelte'
  import { ui } from '../uiState.svelte'

  /**
   * Top chrome bar: navigation, brand, document name, history, save state and
   * the resize/export entry points.
   */
  const config = getEditorConfig()

  /** the name being typed; null shows the document's */
  let draft = $state<string | null>(null)
  const shown = $derived(draft ?? editor.doc.name)

  const commitName = () => {
    const next = draft?.trim()
    if (next && next !== editor.doc.name) editor.renameDoc(next)
    draft = null
  }

  const manualSave = () => {
    void config.onSave?.(editor.doc)
    editor.markSaved()
    toast(t('Saved'))
  }
</script>

<header
  class="flex h-12 shrink-0 items-center gap-1.5 border-b border-ink-100 bg-white px-2 sm:px-3"
>
  {#if config.onBack}
    <IconBtn label={t('Back to home')} onclick={() => config.onBack?.()}>
      <Icon icon={ArrowLeft} size={16} />
    </IconBtn>
  {/if}

  <!-- brand mark -->
  <div class="hidden shrink-0 select-none items-center gap-2 pr-1 sm:flex" title="Artboard">
    <!-- the Artboard mark (same drawing as the site favicon) -->
    <svg width="18" height="18" viewBox="0 0 64 64" aria-hidden="true" class="shrink-0">
      <defs>
        <linearGradient id="oab-mark-bg" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stop-color="#2a2366" />
          <stop offset="1" stop-color="#0f0c29" />
        </linearGradient>
        <linearGradient id="oab-mark-ink" x1="0" y1="1" x2="1" y2="0">
          <stop offset="0" stop-color="#6d6bff" />
          <stop offset=".5" stop-color="#ff4fa3" />
          <stop offset="1" stop-color="#ffc24b" />
        </linearGradient>
      </defs>
      <rect width="64" height="64" rx="15" fill="url(#oab-mark-bg)" />
      <path
        d="M13 23V13h10M41 13h10v10M51 41v10H41M23 51H13V41"
        fill="none"
        stroke="#fff"
        stroke-width="5"
        stroke-linecap="round"
        stroke-linejoin="round"
      />
      <path
        d="M17 44c9 0 10-11 16-14s13-1 15-11"
        fill="none"
        stroke="url(#oab-mark-ink)"
        stroke-width="9"
        stroke-linecap="round"
      />
    </svg>
    <span class="hidden text-sm font-bold tracking-tight text-ink-900 lg:inline">Artboard</span>
  </div>

  <span class="hidden sm:contents"><ToolbarDivider /></span>

  <!-- document name — borderless inline rename -->
  <input
    value={shown}
    title={t('Rename design')}
    aria-label={t('Design name')}
    spellcheck="false"
    oninput={(e) => (draft = e.currentTarget.value)}
    onblur={commitName}
    onkeydown={(e) => {
      if (e.key === 'Escape') draft = null
      if (e.key === 'Enter' || e.key === 'Escape') e.currentTarget.blur()
    }}
    class="h-8 min-w-0 max-w-56 shrink rounded-lg border border-transparent bg-transparent px-2 text-sm font-medium text-ink-900 outline-none transition-colors hover:border-ink-200 focus:border-brand-400"
    style:width="{Math.min(28, Math.max(8, shown.length + 2))}ch"
  />

  <IconBtn
    label={t('Undo (Ctrl+Z)')}
    disabled={!editor.past.length}
    onclick={() => editor.undo()}
  >
    <Icon icon={Undo2} size={16} />
  </IconBtn>
  <IconBtn
    label={t('Redo (Ctrl+Shift+Z)')}
    disabled={!editor.future.length}
    onclick={() => editor.redo()}
  >
    <Icon icon={Redo2} size={16} />
  </IconBtn>

  <!-- right cluster -->
  <div class="ml-auto flex shrink-0 items-center gap-2">
    <button
      type="button"
      onclick={() => (ui.dialog = 'commands')}
      title={t('Search all commands (Ctrl+K)')}
      class="hidden h-8 items-center gap-1.5 rounded-lg px-2 text-xs text-ink-400 transition-colors hover:bg-ink-50 hover:text-ink-700 md:flex"
    >
      <Icon icon={Command} size={14} />
      <span class="hidden xl:inline">{t('Commands')}</span>
      <kbd
        class="hidden rounded border border-ink-200 px-1 text-[10px] font-semibold text-ink-400 xl:inline"
      >
        Ctrl K
      </kbd>
    </button>

    <button
      type="button"
      onclick={manualSave}
      title={editor.dirty
        ? t('You have unsaved changes — click to save now')
        : t('All changes saved — click to save again')}
      class="flex h-8 items-center gap-1.5 rounded-lg px-2 text-xs text-ink-400 transition-colors hover:bg-ink-50 hover:text-ink-600"
    >
      <span
        class="h-1.5 w-1.5 shrink-0 rounded-full {editor.dirty ? 'bg-amber-500' : 'bg-emerald-500'}"
      ></span>
      <span class="hidden sm:inline">{editor.dirty ? t('Unsaved changes') : t('Saved')}</span>
    </button>

    <button
      type="button"
      title={t('Resize design')}
      onclick={() => (ui.dialog = 'resize')}
      class="hidden h-8 shrink-0 rounded-lg border border-ink-200 px-3 text-xs font-semibold text-ink-700 transition-colors hover:bg-ink-50 sm:block"
    >
      {t('Resize')}
    </button>

    <button
      type="button"
      title={t('Present full screen (Ctrl+Alt+P)')}
      aria-label={t('Present')}
      onclick={() => (ui.presenting = true)}
      class="flex h-8 shrink-0 items-center gap-1.5 rounded-lg border border-ink-200 px-2.5 text-xs font-semibold text-ink-700 transition-colors hover:bg-ink-50"
    >
      <Icon icon={Play} size={13} />
      <span class="hidden lg:inline">{t('Present')}</span>
    </button>

    <button
      type="button"
      title={t('Export design')}
      aria-label={t('Export')}
      onclick={() => (ui.dialog = 'export')}
      class="flex h-8 shrink-0 items-center gap-1.5 rounded-lg bg-brand-600 px-3 text-xs font-semibold text-white transition-colors hover:bg-brand-700"
    >
      <Icon icon={Download} size={14} />
      <span class="hidden sm:inline">{t('Export')}</span>
    </button>
  </div>
</header>
